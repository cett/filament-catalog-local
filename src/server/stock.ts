import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { audit } from "./audit";
import { reindexProfile } from "./search";
import { storedT } from "./settings";
import { optDate, optNum, optText } from "./stock/input";
import { nextSpoolCode } from "./stock/spools";

export { addSpool, addSpoolEvent, deleteSpool, nextSpoolCode, spoolEventInput, spoolInput, updateSpool } from "./stock/spools";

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
  items: z.array(purchaseItemInput).min(1, appMsg("validation.itemRequired")).max(100),
});
export type PurchaseInput = z.input<typeof purchaseInput>;

export interface PurchaseCreated {
  purchaseId: number;
  purchaseItemIds: number[];
  spoolIds: number[];
  spoolCodes: string[];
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
    const purchase = tx
      .insert(S.purchases)
      .values({
        purchasedAt: v.purchasedAt,
        seller: v.seller,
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
      for (let i = 0; i < it.quantity; i++) {
        const code = nextSpoolCode(tx);
        const spool = tx
          .insert(S.spools)
          .values({
            code,
            profileId: it.profileId,
            purchaseItemId: item.id,
            status: "sealed",
            initialWeightG: profile.netWeightG,
            remainingG: null,
            remainingOrigin: null,
            receivedAt: v.receivedAt,
            location: v.location,
            isDemo: opts.isDemo ?? false,
          })
          .returning({ id: S.spools.id })
          .get();
        out.spoolIds.push(spool.id);
        out.spoolCodes.push(code);
      }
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
    return out;
  };
  // ha már tranzakcióban vagyunk (import), abban futunk tovább
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}

export function deletePurchase(id: number, db: DBX = getDb()) {
  const S = schema;
  const items = db.select().from(S.purchaseItems).where(eq(S.purchaseItems.purchaseId, id)).all();
  const run = (tx: DBX) => {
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
    for (const pid of new Set(items.map((i) => i.profileId))) reindexProfile(pid, tx);
    audit("purchase", id, "delete", storedT(tx)("audit.purchase.delete"), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

// ---- költségszámítás: ISMERT vs. SZÁMÍTOTT ----------------------------------------------

export interface SpoolCost {
  /** ismert, rögzített egységár (null = nem ismert) */
  unitPrice: number | null;
  shippingPerSpool: number | null;
  discountPerSpool: number | null;
  /** tényleges tekercsenkénti ár, ha számítható */
  effective: number | null;
  /** igaz, ha az effektív ár bármely összetevője számított (arányosított) érték */
  computed: boolean;
  currency: string;
}

export function spoolCost(
  item: Pick<schema.PurchaseItem, "id" | "quantity" | "unitPrice" | "shippingShare" | "discountShare">,
  purchase: Pick<schema.Purchase, "currency" | "shippingTotal" | "discountTotal">,
  allItems: Pick<schema.PurchaseItem, "quantity" | "unitPrice">[],
): SpoolCost {
  let computed = false;
  const totalQty = allItems.reduce((a, i) => a + i.quantity, 0);
  let ship = item.shippingShare;
  if (ship === null && purchase.shippingTotal !== null && totalQty > 0) {
    ship = purchase.shippingTotal / totalQty;
    computed = true;
  }
  let disc = item.discountShare;
  if (disc === null && purchase.discountTotal !== null && item.unitPrice !== null && allItems.every((i) => i.unitPrice !== null)) {
    const value = allItems.reduce((a, i) => a + (i.unitPrice as number) * i.quantity, 0);
    if (value > 0) {
      disc = (purchase.discountTotal * item.unitPrice) / value;
      computed = true;
    }
  }
  const effective = item.unitPrice === null ? null : item.unitPrice + (ship ?? 0) - (disc ?? 0);
  return {
    unitPrice: item.unitPrice,
    shippingPerSpool: ship,
    discountPerSpool: disc,
    effective,
    computed: effective !== null && computed,
    currency: purchase.currency,
  };
}

export function listPurchases(limit = 100, db: DBX = getDb()) {
  const S = schema;
  const purchases = db.select().from(S.purchases).orderBy(desc(S.purchases.purchasedAt), desc(S.purchases.id)).limit(limit).all();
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
