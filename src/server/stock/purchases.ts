import { count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { audit } from "../audit";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { assertSystemCurrency } from "../system-currency";
import { SHOP_URL_MAX } from "@/lib/normalize";
import { optDate, optHttpUrl, optNum, optText } from "./input";
import { fillUnknownCosts } from "./fill-costs";
import { pruneEmptyPrints } from "./prints";
import { setSpoolLocation, spoolTargetOf } from "./spool-location";
import { nextSpoolCode } from "./spools";

// ---- vásárlás ---------------------------------------------------------------------------

export const purchaseItemInput = z.object({
  profileId: z.number().int().positive(),
  variant: optText(200),
  quantity: z.preprocess((v) => (typeof v === "string" ? Number(v) : v), z.number().int().min(1).max(200)),
  unitPrice: optNum(0, 1e9),
  shippingShare: optNum(0, 1e9),
  discountShare: optNum(0, 1e9),
});

export const purchaseInput = z.object({
  purchasedAt: optDate,
  seller: optText(200),
  // `.default(null)`: a caller that does not pass the key gets null (the key is optional in the input type; the other optional
  // text fields of the purchase are required there, and this one stays optional so the existing callers keep compiling)
  sellerUrl: optHttpUrl(SHOP_URL_MAX, "purchase.form.sellerUrl").default(null),
  orderReference: optText(200),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, appMsg("validation.currencyCode"))
    .default("HUF"),
  shippingTotal: optNum(0, 1e9),
  discountTotal: optNum(0, 1e9),
  orderTotal: optNum(0, 1e9),
  sourceKind: z.enum(["manual", "purchase_email", "web"]).default("manual"),
  sourceReference: optText(500),
  notes: optText(4000),
  receivedAt: optDate,
  location: optText(200),
  /** a storage place of the tree for the new spools; when given it wins over `location` */
  locationId: z.number().int().positive().nullable().default(null),
  items: z.array(purchaseItemInput).min(1, appMsg("validation.itemRequired")).max(100),
});
export type PurchaseInput = z.input<typeof purchaseInput>;

export interface PurchaseCreated {
  purchaseId: number;
  purchaseItemIds: number[];
  spoolIds: number[];
  spoolCodes: string[];
}

/**
 * `count` new sealed spools for one purchase item (the shared creator of createPurchase and of the purchase update, so the two
 * can never produce different spools). The caller reindexes the profile.
 */
export function insertSpoolsForItem(
  tx: DBX,
  item: { itemId: number; profileId: number; netWeightG: number | null },
  count: number,
  opts: { receivedAt: string | null; location: string | null; locationId?: number | null; isDemo: boolean },
): { ids: number[]; codes: string[] } {
  const out: { ids: number[]; codes: string[] } = { ids: [], codes: [] };
  for (let i = 0; i < count; i++) {
    const code = nextSpoolCode(tx);
    const spool = tx
      .insert(schema.spools)
      .values({
        code,
        profileId: item.profileId,
        purchaseItemId: item.itemId,
        status: "sealed",
        initialWeightG: item.netWeightG,
        remainingG: null,
        remainingOrigin: null,
        receivedAt: opts.receivedAt,
        isDemo: opts.isDemo,
      })
      .returning({ id: schema.spools.id })
      .get();
    setSpoolLocation(tx, spool.id, spoolTargetOf(opts.locationId, opts.location), { reindex: false });
    out.ids.push(spool.id);
    out.codes.push(code);
  }
  return out;
}

/** Vásárlás rögzítése: tranzakció + tételek + tételenként `quantity` darab fizikai tekercs. */
export function createPurchase(
  input: PurchaseInput,
  opts: { importId?: number | null; isDemo?: boolean } = {},
  db: DBX = getDb(),
): PurchaseCreated {
  const v = purchaseInput.parse(input);
  const S = schema;
  const run = (tx: DBX): PurchaseCreated => {
    assertSystemCurrency(v.currency, tx);
    const purchase = tx
      .insert(S.purchases)
      .values({
        purchasedAt: v.purchasedAt,
        seller: v.seller,
        sellerUrl: v.sellerUrl,
        orderReference: v.orderReference,
        currency: v.currency,
        shippingTotal: v.shippingTotal,
        discountTotal: v.discountTotal,
        orderTotal: v.orderTotal,
        sourceKind: v.sourceKind,
        sourceReference: v.sourceReference,
        notes: v.notes,
        importId: opts.importId ?? null,
        isDemo: opts.isDemo ?? false,
      })
      .returning({ id: S.purchases.id })
      .get();
    const out: PurchaseCreated = { purchaseId: purchase.id, purchaseItemIds: [], spoolIds: [], spoolCodes: [] };
    for (const it of v.items) {
      const profile = tx.select().from(S.materialProfiles).where(eq(S.materialProfiles.id, it.profileId)).get();
      if (!profile) throw new AppError("stock.error.unknownProfile", { id: it.profileId });
      const item = tx
        .insert(S.purchaseItems)
        .values({
          purchaseId: purchase.id,
          profileId: it.profileId,
          variant: it.variant,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          shippingShare: it.shippingShare,
          discountShare: it.discountShare,
        })
        .returning({ id: S.purchaseItems.id })
        .get();
      out.purchaseItemIds.push(item.id);
      const made = insertSpoolsForItem(tx, { itemId: item.id, profileId: it.profileId, netWeightG: profile.netWeightG }, it.quantity, {
        receivedAt: v.receivedAt,
        location: v.location,
        locationId: v.locationId,
        isDemo: opts.isDemo ?? false,
      });
      out.spoolIds.push(...made.ids);
      out.spoolCodes.push(...made.codes);
      reindexProfile(it.profileId, tx);
    }
    audit(
      "purchase",
      purchase.id,
      "create",
      (() => {
        const st = storedT(tx);
        return st("audit.purchase.create", { seller: v.seller ?? st("audit.purchase.unknownSeller"), count: out.spoolIds.length });
      })(),
      tx,
    );
    // the new spools have a price now: prints recorded on them before it was known take it
    fillUnknownCosts(tx, out.spoolIds);
    return out;
  };
  // ha már tranzakcióban vagyunk (import), abban futunk tovább
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}

export function deletePurchase(id: number, db: DBX = getDb()) {
  const S = schema;
  const run = (tx: DBX) => {
    // a purchase that is not there is an error, not a silent success: nothing is deleted and no row is written to the log
    // (the interface and the agent channels both get it, like the spool, the profile and the other deleters)
    if (!tx.select({ id: S.purchases.id }).from(S.purchases).where(eq(S.purchases.id, id)).get())
      throw new AppError("stock.error.unknownPurchase", { id });
    const items = tx.select().from(S.purchaseItems).where(eq(S.purchaseItems.purchaseId, id)).all();
    if (items.length)
      tx.delete(S.spools)
        .where(
          inArray(
            S.spools.purchaseItemId,
            items.map((i) => i.id),
          ),
        )
        .run();
    tx.delete(S.purchases).where(eq(S.purchases.id, id)).run();
    // the spools above took their events with them; a print left without events goes too
    pruneEmptyPrints(tx);
    for (const pid of new Set(items.map((i) => i.profileId))) reindexProfile(pid, tx);
    audit("purchase", id, "delete", storedT(tx)("audit.purchase.delete"), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

export function listPurchases(limit = 100, db: DBX = getDb()) {
  return purchasesWindow({ limit, offset: 0 }, db);
}

export function listPurchasesPage(window: { limit: number; offset: number }, db: DBX = getDb()) {
  return purchasesWindow(window, db);
}

export function countPurchases(db: DBX = getDb()): number {
  return db.select({ n: count() }).from(schema.purchases).get()?.n ?? 0;
}

function purchasesWindow({ limit, offset }: { limit: number; offset: number }, db: DBX) {
  const S = schema;
  const purchases = db
    .select()
    .from(S.purchases)
    .orderBy(desc(S.purchases.purchasedAt), desc(S.purchases.id))
    .limit(limit)
    .offset(offset)
    .all();
  const items = purchases.length
    ? db
        .select()
        .from(S.purchaseItems)
        .where(
          inArray(
            S.purchaseItems.purchaseId,
            purchases.map((p) => p.id),
          ),
        )
        .all()
    : [];
  return purchases.map((p) => ({ ...p, items: items.filter((i) => i.purchaseId === p.id) }));
}
