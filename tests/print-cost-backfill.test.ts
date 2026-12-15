import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { backfillPrintCosts, PRINT_COST_BACKFILL_KEY } from "@/db/print-cost-backfill";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { listPrints } from "@/server/prints";
import { profile } from "./helpers";

// A database from before the stored cost: its print_use events have no cost, and the backfill gives them the price in force (once).
// The reference is the cost the print list showed before the columns were cleared: a print written by the current writers, then
// its cost cleared, then the backfill, must show the same numbers.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
  db().delete(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).run();
});

/** One purchase of two lines (one spool each) with shipping and a discount; returns the spool ids. */
function boughtTwo(): number[] {
  skuNo += 1;
  const a = createProfile(profile({ sku: `BF-${skuNo}-A` }));
  const b = createProfile(profile({ sku: `BF-${skuNo}-B` }));
  const r = createPurchase({
    purchasedAt: "2026-08-01",
    seller: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: 1200,
    discountTotal: 300,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [
      { profileId: a, variant: null, quantity: 1, unitPrice: 6000, shippingShare: null, discountShare: null },
      { profileId: b, variant: null, quantity: 2, unitPrice: 2500, shippingShare: null, discountShare: null },
    ],
  });
  return r.spoolIds;
}

function printOn(spoolId: number, name: string, usedG: number): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never);
}

/** Clears the stored cost of every print_use event and the backfill record: a database as it was before the column existed. */
function legacy(): void {
  db().update(schema.spoolEvents).set({ costAmount: null, costCurrency: null }).run();
  db().delete(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).run();
}

function costs(): Record<string, number | null> {
  return Object.fromEntries(listPrints(db()).map((p) => [p.name, p.cost?.amount ?? null]));
}

describe("the backfill gives the prints from before the stored cost their cost, once", () => {
  it("a legacy database shows the same print costs after the backfill as the writers stored", () => {
    const [a, b] = boughtTwo();
    printOn(a, "one", 100);
    printOn(b, "two", 40);
    const before = costs();

    legacy();
    expect(costs()).toEqual({ one: null, two: null });

    backfillPrintCosts(db());
    expect(costs()).toEqual(before);
  });

  it("the second run writes nothing: a cost left NULL after the record stays NULL", () => {
    const [a] = boughtTwo();
    printOn(a, "once", 100);
    legacy();
    backfillPrintCosts(db());
    const record = db().select().from(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).get();
    expect(record).toBeDefined();

    db().update(schema.spoolEvents).set({ costAmount: null, costCurrency: null }).run();
    backfillPrintCosts(db());
    expect(costs()).toEqual({ once: null });
  });

  it("the record holds the counts of the run: rows, filled and unknown", () => {
    const [a] = boughtTwo();
    printOn(a, "known", 100);
    skuNo += 1;
    const lonely = db()
      .insert(schema.spools)
      .values({
        profileId: createProfile(profile({ sku: `BF-LONELY-${skuNo}` })),
        status: "sealed",
        initialWeightG: 1000,
        remainingG: null,
        code: `BF-L-${skuNo}`,
      } as never)
      .returning({ id: schema.spools.id })
      .get()!.id;
    printOn(lonely, "unknown", 20);
    legacy();

    backfillPrintCosts(db());
    const record = db().select().from(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).get();
    expect(JSON.parse(record!.value)).toEqual({ rows: 2, filled: 1, unknown: 1 });
    expect(costs()).toEqual({ known: expect.any(Number), unknown: null });
  });
});
