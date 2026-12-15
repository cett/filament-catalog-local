import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, createPurchase } from "@/server/stock";
import { listPrints, printCost } from "@/server/prints";
import { profile } from "./helpers";

// The material cost of a print (issue #73, slice 4; stored from issue #39): the sum of its spool events' costs, each written at the
// price then in force (tests/print-cost-frozen.test.ts covers the freeze). A print is unknown
// when any part of it is unknown (a spool not bought in the system, no initial weight, no unit price, mixed currencies), and an
// unknown print has no partial sum.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
});

/** One purchase of one line: returns the spool ids the purchase made. Shipping and discount are zero, so the spool price is the unit price. */
function bought(currency: string, unitPrice: number | null): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `COST-${skuNo}` }));
  const r = createPurchase({
    purchasedAt: "2026-08-01",
    seller: null,
    orderReference: null,
    currency,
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

/** A spool with no purchase behind it. */
function unbought(): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `COST-${skuNo}` }));
  return addSpool(profileId, { ...noSpool }).id;
}

function initialWeight(spoolId: number): number {
  return db().select({ w: schema.spools.initialWeightG }).from(schema.spools).where(eq(schema.spools.id, spoolId)).get()?.w ?? 0;
}

/** A print on one spool, named, with the grams used; returns the print id. */
function printOn(spoolId: number, name: string, usedG: number): number {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never);
  return db().select({ id: schema.prints.id }).from(schema.prints).where(eq(schema.prints.name, name)).get()?.id ?? 0;
}

/** Adds one more spool to an existing print (the multi-spool case): the same name, the print it joins. */
function addOn(spoolId: number, printId: number, usedG: number, name: string) {
  addSpoolEvent(
    spoolId,
    { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never,
    db(),
    printId,
  );
}

describe("print material cost", () => {
  it("a print on one bought spool costs its used share of that spool's price", () => {
    const s = bought("HUF", 6000);
    const p = printOn(s, "one", 100);
    const cost = printCost(p);
    expect(cost).not.toBeNull();
    expect(cost!.currency).toBe("HUF");
    expect(cost!.amount).toBeCloseTo((6000 * 100) / initialWeight(s), 6);
  });

  it("the list row carries the same cost as the print", () => {
    const s = bought("HUF", 6000);
    const p = printOn(s, "listed", 250);
    const row = listPrints(db()).find((r) => r.id === p);
    expect(row?.cost).toEqual(printCost(p));
  });

  it("several bought spools add up, each at its own price", () => {
    const a = bought("HUF", 6000);
    const b = bought("HUF", 4000);
    const p = printOn(a, "two spools", 100);
    addOn(b, p, 50, "two spools");
    const expected = (6000 * 100) / initialWeight(a) + (4000 * 50) / initialWeight(b);
    expect(printCost(p)?.amount).toBeCloseTo(expected, 6);
  });

  it("a spool bought outside the system makes the whole print unknown, with no partial sum", () => {
    const bought1 = bought("HUF", 6000);
    const loose = unbought();
    const p = printOn(bought1, "partial", 100);
    addOn(loose, p, 100, "partial");
    expect(printCost(p)).toBeNull();
    expect(listPrints(db()).find((r) => r.id === p)?.cost).toBeNull();
  });

  it("an unknown unit price makes the print unknown", () => {
    const s = bought("HUF", null);
    expect(printCost(printOn(s, "no price", 100))).toBeNull();
  });

  it("a spool without its initial weight makes the print unknown", () => {
    const s = bought("HUF", 6000);
    db().update(schema.spools).set({ initialWeightG: null }).where(eq(schema.spools.id, s)).run();
    expect(printCost(printOn(s, "no weight", 100))).toBeNull();
  });

  it("spools in different currencies make the print unknown", () => {
    // a purchase must be in the system currency, so the other currency is set on the row afterwards (a changed system currency)
    const huf = bought("HUF", 6000);
    const other = bought("HUF", 15);
    const otherPurchase = db()
      .select({ id: schema.purchaseItems.purchaseId })
      .from(schema.purchaseItems)
      .innerJoin(schema.spools, eq(schema.spools.purchaseItemId, schema.purchaseItems.id))
      .where(eq(schema.spools.id, other))
      .get();
    db().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.id, otherPurchase!.id)).run();
    const p = printOn(huf, "mixed", 100);
    addOn(other, p, 100, "mixed");
    expect(printCost(p)).toBeNull();
  });

  it("a print with no spool event has no cost", () => {
    const s = bought("HUF", 6000);
    printOn(s, "anchor", 100);
    expect(printCost(999999)).toBeNull();
  });
});
