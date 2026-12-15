import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { applyPrintCostRecalc, planPrintCostRecalc } from "@/server/stock";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { profile } from "./helpers";

// The "recalculate from today's prices" action of one print (issue #39, slice 3). The stored cost of a print is frozen; this action
// re-prices its print_use lines on purpose. The key test: one print is recalculated, another print keeps its cost exactly.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
  db().delete(schema.auditEvents).run();
});

/** One purchase of one line at `unitPrice` (1000 g spool); returns the spool id and the purchase id. */
function bought(unitPrice: number | null): { spoolId: number; purchaseId: number } {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `RC-${skuNo}` }));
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
  return { spoolId: r.spoolIds[0], purchaseId: r.purchaseId };
}

function print(spoolId: number, name: string, usedG: number): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never);
}

/** Puts the print_use lines of one spool on an existing print, as a multi-spool print has them. */
const joinPrint = (spoolId: number, target: number): void => {
  db()
    .update(schema.spoolEvents)
    .set({ printId: target })
    .where(and(eq(schema.spoolEvents.spoolId, spoolId), eq(schema.spoolEvents.type, "print_use")))
    .run();
};

const printId = (name: string): number =>
  db()
    .select()
    .from(schema.prints)
    .all()
    .find((p) => p.name === name)!.id;

const reprice = (purchaseId: number, unitPrice: number): void => {
  db().update(schema.purchaseItems).set({ unitPrice }).where(eq(schema.purchaseItems.purchaseId, purchaseId)).run();
};

const auditRows = () => db().select().from(schema.auditEvents).all();

describe("the recalculation of one print at today's prices", () => {
  it("re-prices the recalculated print and leaves another print's stored cost exactly as it was", () => {
    const a = bought(6000);
    const b = bought(6000);
    print(a.spoolId, "recalc me", 100);
    print(b.spoolId, "keep me", 100);
    reprice(a.purchaseId, 9000);

    const plan = planPrintCostRecalc(printId("recalc me"));
    expect(plan.changes).toBe(1);
    applyPrintCostRecalc(printId("recalc me"), plan.fingerprint);

    const mine = planPrintCostRecalc(printId("recalc me"));
    expect(mine.before?.amount).toBeCloseTo(900, 6);
    const other = planPrintCostRecalc(printId("keep me"));
    expect(other.before?.amount).toBeCloseTo(600, 6);
    expect(other.changes).toBe(0);
  });

  it("a line whose price is unknown today keeps its stored cost; the other line changes", () => {
    const a = bought(6000);
    const b = bought(6000);
    print(a.spoolId, "mixed lines", 100);
    print(b.spoolId, "mixed lines", 100);
    joinPrint(b.spoolId, printId("mixed lines"));
    reprice(a.purchaseId, 9000);
    // the second line has no initial weight today, so its cost is unknown today and its stored value stays
    db().update(schema.spools).set({ initialWeightG: 0 }).where(eq(schema.spools.id, b.spoolId)).run();

    const plan = planPrintCostRecalc(printId("mixed lines"));
    const statuses = plan.lines.map((l) => l.status).sort();
    expect(statuses).toEqual(["changed", "kept-unknown"]);
    const kept = plan.lines.find((l) => l.status === "kept-unknown")!;
    expect(kept.after).toEqual(kept.before);
    applyPrintCostRecalc(printId("mixed lines"), plan.fingerprint);
    const stored = db()
      .select()
      .from(schema.spoolEvents)
      .all()
      .filter((e) => e.type === "print_use");
    const byspool = Object.fromEntries(stored.map((e) => [e.spoolId, e.costAmount]));
    expect(byspool[a.spoolId]).toBeCloseTo(900, 6);
    expect(byspool[b.spoolId]).toBeCloseTo(600, 6);
  });

  it("a stored line with no cost gets one at today's price", () => {
    const a = bought(null);
    print(a.spoolId, "unpriced then", 100);
    reprice(a.purchaseId, 6000);
    const plan = planPrintCostRecalc(printId("unpriced then"));
    expect(plan.lines.map((l) => l.status)).toEqual(["filled"]);
    applyPrintCostRecalc(printId("unpriced then"), plan.fingerprint);
    expect(planPrintCostRecalc(printId("unpriced then")).before?.amount).toBeCloseTo(600, 6);
  });

  it("refuses a recalculation that would make a known cost unknown (mixed currencies), and writes nothing", () => {
    const a = bought(6000);
    const b = bought(6000);
    print(a.spoolId, "mixed money", 100);
    print(b.spoolId, "mixed money", 100);
    joinPrint(b.spoolId, printId("mixed money"));
    db().update(schema.purchases).set({ currency: "GBP" }).where(eq(schema.purchases.id, b.purchaseId)).run();

    const plan = planPrintCostRecalc(printId("mixed money"));
    expect(plan.blocked).toBe(true);
    expect(() => applyPrintCostRecalc(printId("mixed money"), plan.fingerprint)).toThrow();
    const after = planPrintCostRecalc(printId("mixed money"));
    expect(after.before?.amount).toBeCloseTo(1200, 6);
    expect(auditRows().filter((r) => r.action === "recalc_cost")).toHaveLength(0);
  });

  it("a plan with no change writes nothing and no audit line", () => {
    const a = bought(6000);
    print(a.spoolId, "same", 100);
    const plan = planPrintCostRecalc(printId("same"));
    expect(plan.changes).toBe(0);
    applyPrintCostRecalc(printId("same"), plan.fingerprint);
    expect(auditRows().filter((r) => r.action === "recalc_cost")).toHaveLength(0);
  });

  it("the plan alone writes nothing: the costs stay until the approval", () => {
    const a = bought(6000);
    print(a.spoolId, "review only", 100);
    reprice(a.purchaseId, 9000);
    planPrintCostRecalc(printId("review only"));
    expect(planPrintCostRecalc(printId("review only")).before?.amount).toBeCloseTo(600, 6);
    expect(auditRows().filter((r) => r.action === "recalc_cost")).toHaveLength(0);
  });

  it("refuses an approval of a plan that changed since the review, and writes nothing", () => {
    const a = bought(6000);
    print(a.spoolId, "stale", 100);
    reprice(a.purchaseId, 9000);
    const reviewed = planPrintCostRecalc(printId("stale")).fingerprint;
    reprice(a.purchaseId, 12000);
    expect(() => applyPrintCostRecalc(printId("stale"), reviewed)).toThrow();
    expect(planPrintCostRecalc(printId("stale")).before?.amount).toBeCloseTo(600, 6);
  });

  it("a changed recalculation writes exactly one audit line for the print, with the old and the new total", () => {
    const a = bought(6000);
    print(a.spoolId, "audited", 100);
    reprice(a.purchaseId, 9000);
    const plan = planPrintCostRecalc(printId("audited"));
    applyPrintCostRecalc(printId("audited"), plan.fingerprint);
    const rows = auditRows().filter((r) => r.action === "recalc_cost");
    expect(rows).toHaveLength(1);
    expect(rows[0].entity).toBe("print");
    expect(rows[0].entityId).toBe(printId("audited"));
    expect(rows[0].summary).toContain("600.00 HUF");
    expect(rows[0].summary).toContain("900.00 HUF");
  });
});
