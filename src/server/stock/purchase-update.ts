import { createHash } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { audit } from "../audit";
import { assertLocationExists } from "../locations";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { assertSystemCurrency } from "../system-currency";
import { spoolCost } from "./cost";
import { fillUnknownCosts, spoolIdsOfPurchase } from "./fill-costs";
import { insertSpoolsForItem, purchaseInput, purchaseItemInput } from "./purchases";
import { deleteSpool } from "./spools";

// ---- purchase update: a pure plan, shown to the user, then the very same plan applied -----------------------------------
//
// `planPurchaseUpdate` reads and never writes. `applyPurchaseUpdate` recomputes the plan inside its transaction with the same
// function, refuses to run if the situation changed since the user saw the summary (fingerprint), and then carries out exactly
// the lists of that plan. So what the summary promises is what happens.

const itemId = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().int().positive().nullable());

export const purchaseUpdateItemInput = purchaseItemInput.extend({ id: itemId });

/** The purchase header and items. `id: null` = a new item; a stored item that is not listed is removed. */
export const purchaseUpdateInput = purchaseInput.omit({ items: true }).extend({
  items: z.array(purchaseUpdateItemInput).min(1, appMsg("validation.itemRequired")).max(100),
});
export type PurchaseUpdateInput = z.input<typeof purchaseUpdateInput>;

type SpoolFacts = Pick<schema.Spool, "status" | "remainingG" | "openedAt" | "lastMeasuredAt" | "notes" | "storageMethod" | "moistureState">;
const filled = (v: string | number | null): boolean => v !== null && v !== "";

/**
 * A spool is untouched while it is exactly as the purchase made it: sealed, no remaining value, never opened or measured, no
 * event, and no own note, storage method or moisture state. Anything else is touched (in use, or carrying the user's data):
 * it is never deleted and never moved to another product by a purchase update.
 */
export function spoolIsTouched(spool: SpoolFacts, eventCount: number): boolean {
  return (
    spool.status !== "sealed" ||
    filled(spool.remainingG) ||
    filled(spool.openedAt) ||
    filled(spool.lastMeasuredAt) ||
    eventCount > 0 ||
    filled(spool.notes) ||
    filled(spool.storageMethod) ||
    filled(spool.moistureState)
  );
}

export interface ItemSnap {
  profileId: number;
  variant: string | null;
  quantity: number;
  unitPrice: number | null;
  shippingShare: number | null;
  discountShare: number | null;
}
export type BlockReason = "product" | "quantity" | "remove";
export interface PlanBlock {
  reason: BlockReason;
  itemId: number;
  /** the touched spools behind the block */
  spoolCodes: string[];
  /** for `quantity`: the lowest quantity that is allowed (the touched spools stay) */
  minQuantity?: number;
}
export interface CostSnap {
  perItem: { itemId: number | null; index: number | null; effective: number | null; quantity: number }[];
  /** the sum of effective * quantity; null if any item has no known price */
  total: number | null;
}
export interface PurchasePlan {
  header: { field: string; before: string | number | null; after: string | number | null }[];
  items: {
    kind: "changed" | "added" | "removed";
    itemId: number | null;
    index: number | null;
    before: ItemSnap | null;
    after: ItemSnap | null;
  }[];
  spoolsToCreate: { index: number; itemId: number | null; profileId: number; count: number }[];
  spoolsToDelete: { id: number; code: string; itemId: number }[];
  spoolsToMove: { id: number; code: string; fromProfileId: number; toProfileId: number; initialWeightG: number | null }[];
  blocked: PlanBlock[];
  costBefore: CostSnap;
  costAfter: CostSnap;
  warnings: { key: string; params?: Record<string, string | number> }[];
  fingerprint: string;
}

const HEADER_FIELDS = [
  "purchasedAt",
  "seller",
  "sellerUrl",
  "orderReference",
  "currency",
  "shippingTotal",
  "discountTotal",
  "orderTotal",
  "sourceKind",
  "sourceReference",
  "notes",
] as const;

/** The spools of the given purchase items, with the number of events of each (the facts `spoolIsTouched` needs). */
function loadSpoolStates(itemRowIds: number[], db: DBX): { spools: schema.Spool[]; eventCount: Map<number, number> } {
  const S = schema;
  const spools = itemRowIds.length
    ? db.select().from(S.spools).where(inArray(S.spools.purchaseItemId, itemRowIds)).orderBy(asc(S.spools.id)).all()
    : [];
  const eventCount = new Map<number, number>();
  if (spools.length)
    for (const r of db
      .select({ spoolId: S.spoolEvents.spoolId, n: sql<number>`count(*)` })
      .from(S.spoolEvents)
      .where(
        inArray(
          S.spoolEvents.spoolId,
          spools.map((s) => s.id),
        ),
      )
      .groupBy(S.spoolEvents.spoolId)
      .all())
      eventCount.set(r.spoolId, r.n);
  return { spools, eventCount };
}

export interface PurchaseEditItem {
  row: schema.PurchaseItem;
  /** codes of the spools that are in use or carry own data: they block a product change and a removal */
  touchedCodes: string[];
  /** the lowest quantity the item can be reduced to (the touched spools stay) */
  minQuantity: number;
}
export interface PurchaseEditView {
  purchase: schema.Purchase;
  items: PurchaseEditItem[];
}

/** What the edit page needs: the purchase, its items and, per item, why a product change / removal / reduction is closed. */
export function loadPurchaseEdit(id: number, db: DBX = getDb()): PurchaseEditView | null {
  const S = schema;
  const purchase = db.select().from(S.purchases).where(eq(S.purchases.id, id)).get();
  if (!purchase) return null;
  const stored = db.select().from(S.purchaseItems).where(eq(S.purchaseItems.purchaseId, id)).orderBy(asc(S.purchaseItems.id)).all();
  const { spools, eventCount } = loadSpoolStates(
    stored.map((i) => i.id),
    db,
  );
  const items = stored.map((row) => {
    const mine = spools.filter((s) => s.purchaseItemId === row.id);
    const touchedCodes = mine.filter((s) => spoolIsTouched(s, eventCount.get(s.id) ?? 0)).map((s) => s.code);
    // the quantity is judged against the stored quantity, exactly like the plan does
    return { row, touchedCodes, minQuantity: Math.max(1, row.quantity - (mine.length - touchedCodes.length)) };
  });
  return { purchase, items };
}

const snapOf = (i: ItemSnap): ItemSnap => ({
  profileId: i.profileId,
  variant: i.variant,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  shippingShare: i.shippingShare,
  discountShare: i.discountShare,
});
const sameSnap = (a: ItemSnap, b: ItemSnap) => JSON.stringify(snapOf(a)) === JSON.stringify(snapOf(b));

function costOf(
  rows: { itemId: number | null; index: number | null; snap: ItemSnap }[],
  head: { currency: string; shippingTotal: number | null; discountTotal: number | null },
): CostSnap {
  const all = rows.map((r, n) => ({ id: r.itemId ?? -(n + 1), ...r.snap }));
  const perItem = rows.map((r, n) => ({
    itemId: r.itemId,
    index: r.index,
    effective: spoolCost(all[n], head, all).effective,
    quantity: r.snap.quantity,
  }));
  const total = perItem.every((p) => p.effective !== null) ? perItem.reduce((a, p) => a + (p.effective as number) * p.quantity, 0) : null;
  return { perItem, total };
}

export function planPurchaseUpdate(id: number, raw: PurchaseUpdateInput, db: DBX = getDb()): PurchasePlan {
  const S = schema;
  const v = purchaseUpdateInput.parse(raw);
  // the update writes the system currency: a stored row in another currency is shown as a warning of the plan (the label changes,
  // the amounts are not converted), but the new values must be in the system currency
  assertSystemCurrency(v.currency, db);
  // an unknown place is refused also when the plan creates no spool and so would never look at it
  if (v.locationId !== null) assertLocationExists(v.locationId, db);
  const purchase = db.select().from(S.purchases).where(eq(S.purchases.id, id)).get();
  if (!purchase) throw new AppError("stock.error.unknownPurchase", { id });
  const stored = db.select().from(S.purchaseItems).where(eq(S.purchaseItems.purchaseId, id)).orderBy(asc(S.purchaseItems.id)).all();
  const storedById = new Map(stored.map((i) => [i.id, i]));
  const seen = new Set<number>();
  for (const it of v.items) {
    if (it.id === null) continue;
    if (!storedById.has(it.id) || seen.has(it.id)) throw new AppError("stock.error.unknownItem", { id: it.id });
    seen.add(it.id);
  }
  const { spools, eventCount } = loadSpoolStates(
    stored.map((i) => i.id),
    db,
  );
  const touched = (s: schema.Spool) => spoolIsTouched(s, eventCount.get(s.id) ?? 0);
  const spoolsOf = (itemRowId: number) => spools.filter((s) => s.purchaseItemId === itemRowId);

  const profileIds = new Set([...stored.map((i) => i.profileId), ...v.items.map((i) => i.profileId)]);
  const profiles = new Map(
    db
      .select()
      .from(S.materialProfiles)
      .where(inArray(S.materialProfiles.id, [...profileIds]))
      .all()
      .map((p) => [p.id, p]),
  );
  for (const it of v.items) if (!profiles.has(it.profileId)) throw new AppError("stock.error.unknownProfile", { id: it.profileId });

  const plan: PurchasePlan = {
    header: [],
    items: [],
    spoolsToCreate: [],
    spoolsToDelete: [],
    spoolsToMove: [],
    blocked: [],
    costBefore: { perItem: [], total: null },
    costAfter: { perItem: [], total: null },
    warnings: [],
    fingerprint: "",
  };

  for (const f of HEADER_FIELDS) {
    const before = purchase[f] as string | number | null;
    const after = v[f] as string | number | null;
    if (before !== after) plan.header.push({ field: f, before, after });
  }

  // items in the input order (matched and new), then the removed ones
  v.items.forEach((it, index) => {
    const after: ItemSnap = {
      profileId: it.profileId,
      variant: it.variant,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      shippingShare: it.shippingShare,
      discountShare: it.discountShare,
    };
    if (it.id === null) {
      plan.items.push({ kind: "added", itemId: null, index, before: null, after });
      plan.spoolsToCreate.push({ index, itemId: null, profileId: it.profileId, count: it.quantity });
      return;
    }
    const row = storedById.get(it.id) as schema.PurchaseItem;
    const mine = spoolsOf(row.id);
    const untouched = mine.filter((s) => !touched(s));
    const touchedCodes = mine.filter(touched).map((s) => s.code);
    const before = snapOf(row);
    if (!sameSnap(before, after)) plan.items.push({ kind: "changed", itemId: row.id, index, before, after });

    // quantity: relative to the stored quantity of the item
    const delta = it.quantity - row.quantity;
    let doomed: schema.Spool[] = [];
    if (delta > 0) plan.spoolsToCreate.push({ index, itemId: row.id, profileId: it.profileId, count: delta });
    if (delta < 0) {
      // the most recently created untouched spools go first
      const newestFirst = [...untouched].sort((a, b) => b.id - a.id);
      if (newestFirst.length < -delta)
        plan.blocked.push({ reason: "quantity", itemId: row.id, spoolCodes: touchedCodes, minQuantity: row.quantity - newestFirst.length });
      else doomed = newestFirst.slice(0, -delta);
      for (const s of doomed) plan.spoolsToDelete.push({ id: s.id, code: s.code, itemId: row.id });
    }

    // product change: only if every spool of the item is untouched; the spools follow the new product
    if (it.profileId !== row.profileId) {
      if (touchedCodes.length) plan.blocked.push({ reason: "product", itemId: row.id, spoolCodes: touchedCodes });
      else {
        const oldNet = profiles.get(row.profileId)?.netWeightG ?? null;
        const newNet = profiles.get(it.profileId)?.netWeightG ?? null;
        const gone = new Set(doomed.map((s) => s.id));
        for (const s of mine) {
          if (gone.has(s.id)) continue;
          plan.spoolsToMove.push({
            id: s.id,
            code: s.code,
            fromProfileId: row.profileId,
            toProfileId: it.profileId,
            // the starting weight follows the product only if it was the old product's net weight
            initialWeightG: s.initialWeightG === oldNet ? newNet : s.initialWeightG,
          });
        }
      }
    }
  });
  for (const row of stored) {
    if (seen.has(row.id)) continue;
    const mine = spoolsOf(row.id);
    const touchedCodes = mine.filter(touched).map((s) => s.code);
    plan.items.push({ kind: "removed", itemId: row.id, index: null, before: snapOf(row), after: null });
    if (touchedCodes.length) plan.blocked.push({ reason: "remove", itemId: row.id, spoolCodes: touchedCodes });
    else for (const s of mine) plan.spoolsToDelete.push({ id: s.id, code: s.code, itemId: row.id });
  }

  // costs before and after (the live calculation of spoolCost, the same one the purchases page uses)
  plan.costBefore = costOf(
    stored.map((r) => ({ itemId: r.id, index: null, snap: snapOf(r) })),
    purchase,
  );
  plan.costAfter = costOf(
    v.items.map((it, index) => ({
      itemId: it.id,
      index,
      snap: {
        profileId: it.profileId,
        variant: it.variant,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        shippingShare: it.shippingShare,
        discountShare: it.discountShare,
      },
    })),
    v,
  );

  if (purchase.currency !== v.currency)
    plan.warnings.push({ key: "purchase.update.warn.currency", params: { from: purchase.currency, to: v.currency } });
  if (v.orderTotal !== null && v.items.every((i) => i.unitPrice !== null)) {
    const computed =
      v.items.reduce((a, i) => a + (i.unitPrice as number) * i.quantity, 0) + (v.shippingTotal ?? 0) - (v.discountTotal ?? 0);
    if (Math.abs(computed - v.orderTotal) > 0.005)
      plan.warnings.push({ key: "purchase.update.warn.total", params: { given: v.orderTotal, computed } });
  }

  // fingerprint: the state of every spool of the purchase and of the stored rows, plus the plan itself
  plan.fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        purchase,
        stored,
        spools: spools.map((s) => [
          s.id,
          s.code,
          s.profileId,
          s.purchaseItemId,
          s.status,
          s.remainingG,
          s.openedAt,
          s.lastMeasuredAt,
          s.notes,
          s.storageMethod,
          s.moistureState,
          eventCount.get(s.id) ?? 0,
        ]),
        plan: { ...plan, fingerprint: undefined },
      }),
    )
    .digest("hex");
  return plan;
}

/**
 * The edit's preview: nothing is written. The form carries the header and the items; the source of the purchase stays the stored
 * one (the form has no field for it). A plan with a block is refused (AppError): the edit cannot be carried out as it stands.
 * Returns the plan and the input it was made from (the input is what the apply step takes back).
 */
export function previewPurchaseUpdate(
  id: number,
  form: Omit<PurchaseUpdateInput, "sourceKind" | "sourceReference">,
  db: DBX = getDb(),
): { plan: PurchasePlan; input: PurchaseUpdateInput } {
  const stored = loadPurchaseEdit(id, db)?.purchase;
  if (!stored) throw new AppError("stock.error.unknownPurchase", { id });
  // the zod enum of the update input validates the stored kind at runtime
  const input: PurchaseUpdateInput = {
    ...form,
    sourceKind: stored.sourceKind as "manual" | "purchase_email" | "web",
    sourceReference: stored.sourceReference,
  };
  const plan = planPurchaseUpdate(id, input, db);
  if (plan.blocked.length) throw new AppError("stock.error.updateBlocked");
  return { plan, input };
}

/** The spool codes the "removal not confirmed" refusal names; the rest is counted. */
const REMOVAL_CODES_SHOWN = 10;

/**
 * Applies a plan in one transaction. Refuses (AppError) when the plan has a block, or when the fingerprint differs from the
 * one the user confirmed (a spool was opened meanwhile, another edit landed): nothing is written then.
 */
export function applyPurchaseUpdate(
  id: number,
  raw: PurchaseUpdateInput,
  expectedFingerprint: string,
  db: DBX = getDb(),
  confirmCurrency = false,
  removal?: { confirmed: boolean },
): PurchasePlan {
  const S = schema;
  const run = (tx: DBX): PurchasePlan => {
    const plan = planPurchaseUpdate(id, raw, tx);
    if (plan.blocked.length) throw new AppError("stock.error.updateBlocked");
    if (plan.fingerprint !== expectedFingerprint) throw new AppError("stock.error.planChanged");
    // The agent channel passes `removal`: a plan that deletes a spool needs the caller's explicit yes. It comes AFTER the fingerprint
    // (a stale plan must not ask for confirmation of a delete that is no longer the plan) and BEFORE every write. The form flow passes
    // nothing: its review page shows the spools to delete and the owner presses the button.
    if (removal && !removal.confirmed && plan.spoolsToDelete.length) {
      const codes = plan.spoolsToDelete.map((s) => s.code).sort();
      const shown = codes.slice(0, REMOVAL_CODES_SHOWN).join(", ");
      throw new AppError("stock.error.removalUnconfirmed", {
        count: codes.length,
        codes: codes.length > REMOVAL_CODES_SHOWN ? `${shown} and ${codes.length - REMOVAL_CODES_SHOWN} more` : shown,
      });
    }
    const v = purchaseUpdateInput.parse(raw);
    const purchase = tx.select().from(S.purchases).where(eq(S.purchases.id, id)).get() as schema.Purchase;
    // a row stored in another currency changes its label on save (the amounts are not converted): the user confirms it, or nothing is written
    if (purchase.currency !== v.currency && !confirmCurrency)
      throw new AppError("stock.error.currencyUnconfirmed", { from: purchase.currency, to: v.currency });
    const stored = tx.select().from(S.purchaseItems).where(eq(S.purchaseItems.purchaseId, id)).all();
    const touchedProfiles = new Set<number>();

    tx.update(S.purchases)
      .set({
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
        updatedAt: new Date().toISOString(),
      })
      .where(eq(S.purchases.id, id))
      .run();

    // the moves of the plan first; the deletions come AFTER the creations (below), so that a new spool never takes the code of a
    // spool that this very save deletes (the next code is the highest existing one plus one)
    for (const m of plan.spoolsToMove) {
      tx.update(S.spools)
        .set({ profileId: m.toProfileId, initialWeightG: m.initialWeightG, updatedAt: new Date().toISOString() })
        .where(eq(S.spools.id, m.id))
        .run();
      touchedProfiles.add(m.fromProfileId);
      touchedProfiles.add(m.toProfileId);
    }

    // items: changed, added (the new spools are created here), then the deletions and the removed items
    const keep = new Set(v.items.map((i) => i.id).filter((x): x is number => x !== null));
    const created: string[] = [];
    v.items.forEach((it, index) => {
      const values = {
        profileId: it.profileId,
        variant: it.variant,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        shippingShare: it.shippingShare,
        discountShare: it.discountShare,
      };
      let rowId = it.id;
      if (rowId === null)
        rowId = tx
          .insert(S.purchaseItems)
          .values({ purchaseId: id, ...values })
          .returning({ id: S.purchaseItems.id })
          .get().id;
      else tx.update(S.purchaseItems).set(values).where(eq(S.purchaseItems.id, rowId)).run();
      touchedProfiles.add(it.profileId);
      const make = plan.spoolsToCreate.find((c) => c.index === index);
      if (make) {
        const netWeightG = tx.select().from(S.materialProfiles).where(eq(S.materialProfiles.id, it.profileId)).get()?.netWeightG ?? null;
        const made = insertSpoolsForItem(tx, { itemId: rowId, profileId: it.profileId, netWeightG }, make.count, {
          receivedAt: v.receivedAt,
          location: v.location,
          locationId: v.locationId,
          isDemo: purchase.isDemo,
        });
        created.push(...made.codes);
      }
    });
    // deleteSpool reindexes its own profile; the spools go before the item rows they belong to
    for (const d of plan.spoolsToDelete) deleteSpool(d.id, tx);
    for (const row of stored)
      if (!keep.has(row.id)) {
        tx.delete(S.purchaseItems).where(eq(S.purchaseItems.id, row.id)).run();
        touchedProfiles.add(row.profileId);
      }
    for (const pid of touchedProfiles) reindexProfile(pid, tx);
    const st = storedT(tx);
    audit(
      "purchase",
      id,
      "update",
      st("audit.purchase.update", {
        seller: v.seller ?? st("audit.purchase.unknownSeller"),
        created: created.length,
        deleted: plan.spoolsToDelete.length,
        moved: plan.spoolsToMove.length,
      }),
      tx,
    );
    // the purchase's spools may have a price now (a line got one): prints recorded before take it
    fillUnknownCosts(tx, spoolIdsOfPurchase(tx, id));
    return plan;
  };
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}
