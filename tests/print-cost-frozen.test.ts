import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { printCost } from "@/server/prints";
import { profile } from "./helpers";

// The stored print cost (issue #39, slice 1): a print_use event keeps the material cost it had when it was written. A later edit
// of the purchase (its price, shipping, discount) or of the spool (its initial weight) does not change it. The purchase edit is
// simulated here by writing the same columns the edit writes; the stored value must not depend on them.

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

/** One purchase of one line at `unitPrice`, 1000 g spool; returns the spool id. */
function bought(unitPrice: number): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `FROZEN-${skuNo}` }));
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
  return r.spoolIds[0];
}

/** A print on one spool; returns the print id. */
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

describe("the stored print cost is frozen", () => {
  it("the cost is written with the event, at the price then in force", () => {
    const s = bought(6000);
    printOn(s, "first", 100);
    const row = storedCost(s);
    expect(row?.currency).toBe("HUF");
    expect(row?.amount).toBeCloseTo(600, 6);
  });

  it("a later purchase price edit does not change the print's cost", () => {
    const s = bought(6000);
    const p = printOn(s, "frozen", 100);
    const before = printCost(p);
    db().update(schema.purchaseItems).set({ unitPrice: 9000 }).run();
    expect(printCost(p)).toEqual(before);
    expect(printCost(p)?.amount).toBeCloseTo(600, 6);
  });

  it("a later shipping or discount edit does not change the print's cost", () => {
    const s = bought(6000);
    const p = printOn(s, "shipping", 100);
    db().update(schema.purchases).set({ shippingTotal: 3000, discountTotal: 500 }).run();
    db().update(schema.purchaseItems).set({ shippingShare: 1000, discountShare: 200 }).run();
    expect(printCost(p)?.amount).toBeCloseTo(600, 6);
  });

  it("a later initial weight edit does not change the print's cost", () => {
    const s = bought(6000);
    const p = printOn(s, "weight", 100);
    db().update(schema.spools).set({ initialWeightG: 500 }).where(eq(schema.spools.id, s)).run();
    expect(printCost(p)?.amount).toBeCloseTo(600, 6);
  });

  it("a print on a spool without a purchase is unknown, and stays unknown with no stored amount", () => {
    skuNo += 1;
    const profileId = createProfile(profile({ sku: `FROZEN-${skuNo}` }));
    const s = db()
      .insert(schema.spools)
      .values({ profileId, status: "sealed", initialWeightG: 1000, remainingG: null, code: `FIX-${skuNo}` } as never)
      .returning({ id: schema.spools.id })
      .get()!.id;
    const p = printOn(s, "unbought", 50);
    expect(storedCost(s)).toEqual({ amount: null, currency: null });
    expect(printCost(p)).toBeNull();
  });
});
