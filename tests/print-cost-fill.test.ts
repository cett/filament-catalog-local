import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, applyPurchaseUpdate, createPurchase, planPurchaseUpdate, updateSpool } from "@/server/stock";
import { printCost } from "@/server/prints";
import { profile } from "./helpers";

// A print recorded before its spool had a price has an unknown cost (NULL). When the spool gets a price (a purchase edit gives its
// line one) or an initial weight (updateSpool), the same transaction fills the NULL cost with the price then in force. A stored
// cost is never overwritten: that is the freeze test's rule, checked again here by a second fill.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
});

/** One purchase of one line at `unitPrice` (null: no price yet). Returns the purchase id and its spool id. */
function bought(unitPrice: number | null): { purchaseId: number; spoolId: number; profileId: number } {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `FILL-${skuNo}` }));
  const r = createPurchase({
    purchasedAt: "2026-08-01",
    seller: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
  });
  return { purchaseId: r.purchaseId, spoolId: r.spoolIds[0], profileId };
}

function printOn(spoolId: number, name: string, usedG: number): number {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never);
  return db().select({ id: schema.prints.id }).from(schema.prints).where(eq(schema.prints.name, name)).get()?.id ?? 0;
}

function storedCost(spoolId: number) {
  return db()
    .select({ amount: schema.spoolEvents.costAmount, currency: schema.spoolEvents.costCurrency })
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, spoolId))
    .get();
}

/** The purchase as it is stored, with one line's unit price replaced: the input the purchase edit form sends. */
function purchaseInput(purchaseId: number, unitPrice: number | null) {
  const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, purchaseId)).get()!;
  const items = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).all();
  return {
    purchasedAt: p.purchasedAt,
    seller: p.seller,
    orderReference: p.orderReference,
    currency: p.currency,
    shippingTotal: p.shippingTotal,
    discountTotal: p.discountTotal,
    orderTotal: p.orderTotal,
    sourceKind: p.sourceKind as "manual",
    sourceReference: p.sourceReference,
    notes: p.notes,
    receivedAt: p.receivedAt,
    location: p.location,
    items: items.map((i) => ({
      id: i.id,
      profileId: i.profileId,
      variant: i.variant,
      quantity: i.quantity,
      unitPrice: i.id === items[0].id ? unitPrice : i.unitPrice,
      shippingShare: i.shippingShare,
      discountShare: i.discountShare,
    })),
  };
}

describe("a print recorded before its price is known takes the price later", () => {
  it("a purchase edit that gives the line its price fills the print's unknown cost", () => {
    const { purchaseId, spoolId } = bought(null);
    const p = printOn(spoolId, "early", 50);
    expect(storedCost(spoolId)).toEqual({ amount: null, currency: null });
    expect(printCost(p)).toBeNull();

    const input = purchaseInput(purchaseId, 6000);
    const plan = planPurchaseUpdate(purchaseId, input as never);
    applyPurchaseUpdate(purchaseId, input as never, plan.fingerprint);

    expect(storedCost(spoolId)?.currency).toBe("HUF");
    expect(storedCost(spoolId)?.amount).toBeCloseTo((6000 * 50) / 1000, 6);
    expect(printCost(p)?.amount).toBeCloseTo(300, 6);
  });

  it("a later price edit does not overwrite a cost that is already stored", () => {
    const { purchaseId, spoolId } = bought(6000);
    printOn(spoolId, "known", 50);
    const before = storedCost(spoolId);

    const input = purchaseInput(purchaseId, 9000);
    const plan = planPurchaseUpdate(purchaseId, input as never);
    applyPurchaseUpdate(purchaseId, input as never, plan.fingerprint);

    expect(storedCost(spoolId)).toEqual(before);
  });

  it("an initial weight that arrives later fills the print's unknown cost", () => {
    const { spoolId } = bought(6000);
    db().update(schema.spools).set({ initialWeightG: null }).where(eq(schema.spools.id, spoolId)).run();
    const p = printOn(spoolId, "weightless", 50);
    expect(storedCost(spoolId)).toEqual({ amount: null, currency: null });

    const s = db().select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get()!;
    updateSpool(spoolId, { ...s, initialWeightG: 1000, remainingG: null, remainingOrigin: null } as never);

    expect(storedCost(spoolId)?.amount).toBeCloseTo((6000 * 50) / 1000, 6);
    expect(printCost(p)?.amount).toBeCloseTo(300, 6);
  });
});
