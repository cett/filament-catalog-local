import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { buildCostsView } from "@/server/costs/view";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { FAIL_REASONS } from "@/server/stock/print-waste";
import { summarise, usageRows, type UsageFilter, type UsageRow } from "@/server/stats/usage";
import { profile } from "./helpers";

// The waste over time. The waste belongs to a print, the sums are over its events: every expected number is worked out here.
// First the share on a real database, then the sums and the cut by reason on rows built by hand.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
  db().delete(schema.materialProfiles).run();
  db().delete(schema.auditEvents).run();
});

/** One 1000 g spool bought for 1000 Ft (1 Ft per gram); returns the spool id. */
function bought(family = "PLA", colorName = "Black"): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `WA-${skuNo}`, materialFamily: family, colorName }));
  const r = createPurchase({
    purchasedAt: "2026-06-01",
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
    items: [{ profileId, variant: null, quantity: 1, unitPrice: 1000, shippingShare: 0, discountShare: 0 }],
  });
  return r.spoolIds[0];
}

/** A print_use on a new print, or on the print `join`; returns the newest print's id. */
function record(spoolId: number, at: string, usedG: number, over: Record<string, unknown> = {}, join: number | null = null): number {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: "Part", ...over } as never, db(), join);
  const prints = db().select({ id: schema.prints.id }).from(schema.prints).all();
  return Math.max(...prints.map((p) => p.id));
}

/** One print of two events: 100 g on `a`, then 300 g on `b`, 40 g of the whole print wasted. */
function splitPrint(a: number, b: number, atA: string, atB: string): void {
  const printId = record(a, atA, 100);
  record(b, atB, 300, {}, printId);
  db().update(schema.prints).set({ wasteG: 40 }).where(eq(schema.prints.id, printId)).run();
}

const wasteOf = (filter: UsageFilter = {}) => summarise(usageRows(filter, db()), "HUF").waste;

describe("usageRows: the waste share of a print", () => {
  it("is the whole of a failed print, the entered part of a successful one, and nothing without a figure", () => {
    const s = bought();
    record(s, "2026-08-01", 50, { printFailed: true, printFailReason: "clog" });
    record(s, "2026-08-02", 80, { printWasteG: "20" });
    record(s, "2026-08-03", 10);
    const rows = usageRows({}, db());
    expect(rows.map((r) => r.wasteShare)).toEqual([1, 0.25, 0]);
    expect(rows.map((r) => r.failReason)).toEqual(["clog", null, null]);
  });

  it("is never above the print, when an event was taken off it after the waste was entered", () => {
    const s = bought();
    const id = record(s, "2026-08-01", 30);
    db().update(schema.prints).set({ wasteG: 90 }).where(eq(schema.prints.id, id)).run();
    expect(usageRows({}, db())[0].wasteShare).toBe(1);
    expect(wasteOf().grams).toBe(30);
  });

  it("of a print of no grams is all when it failed and nothing otherwise", () => {
    const s = bought();
    const ok = record(s, "2026-08-01", 5, { printWasteG: "5" });
    const failed = record(s, "2026-08-02", 5, { printFailed: true });
    db().update(schema.spoolEvents).set({ deltaG: 0 }).run();
    const rows = usageRows({}, db());
    expect(rows.find((r) => r.printId === ok)?.wasteShare).toBe(0);
    expect(rows.find((r) => r.printId === failed)?.wasteShare).toBe(1);
  });

  it.each([
    ["the material", { materialFamily: "PLA" }, { materialFamily: "PETG" }],
    ["the colour", { color: "Black" }, { color: "Red" }],
    ["the month", { to: "2026-07-31" }, { from: "2026-08-01" }],
  ] as [string, UsageFilter, UsageFilter][])("is taken from the whole print when the rows are cut by %s", (_what, first, second) => {
    splitPrint(bought("PLA", "Black"), bought("PETG", "Red"), "2026-07-31", "2026-08-01");
    // 40 g of 400 g: a tenth of each side, not of the side alone
    expect(wasteOf(first).grams).toBeCloseTo(10, 10);
    expect(wasteOf(second).grams).toBeCloseTo(30, 10);
    expect(wasteOf(first).costAmount).toBeCloseTo(10, 10);
    expect(wasteOf(second).costAmount).toBeCloseTo(30, 10);
  });

  it("adds up over the months and the materials to the total", () => {
    splitPrint(bought("PLA"), bought("PETG"), "2026-07-31", "2026-08-01");
    record(bought("PLA"), "2026-08-02", 25, { printFailed: true });
    const view = buildCostsView(usageRows({}, db()), "HUF", { startMonth: null, endMonth: "2026-08" });
    expect(view.summary.waste.grams).toBeCloseTo(65, 10);
    expect(view.months.map((m) => m.summary.waste.grams)).toEqual([10, 55]);
    expect(view.months.reduce((a, m) => a + (m.summary.waste.costAmount ?? 0), 0)).toBeCloseTo(65, 10);
    expect(view.byMaterial.reduce((a, l) => a + l.summary.waste.grams, 0)).toBeCloseTo(65, 10);
  });

  it("is taken from every event of the print, demo spools too", () => {
    const real = bought();
    const demo = bought();
    splitPrint(demo, real, "2026-08-01", "2026-08-01");
    db().update(schema.spools).set({ isDemo: true }).where(eq(schema.spools.id, demo)).run();
    // the demo row is left out, the print stays 400 g
    expect(wasteOf().grams).toBeCloseTo(30, 10);
  });
});

let eventNo = 0;

/** One hand-built row; a failed print is waste in full. */
function row(over: Partial<UsageRow> & { printId: number; grams: number }): UsageRow {
  eventNo += 1;
  return {
    eventId: eventNo,
    at: "2026-03-10",
    month: "2026-03",
    printFailed: false,
    wasteShare: over.printFailed ? 1 : 0,
    failReason: null,
    printName: "Part",
    printProject: null,
    printerProfileId: null,
    spoolId: 1,
    profileId: 1,
    materialFamily: "PLA",
    manufacturer: "TestCo",
    productName: "Test PLA",
    colorName: "Black",
    colorHex: "#000000",
    costAmount: null,
    costCurrency: null,
    isDemo: false,
    ...over,
  };
}

const huf = (amount: number) => ({ costAmount: amount, costCurrency: "HUF" });
const failed = (failReason: string | null) => ({ printFailed: true, failReason });
const RANGE = { startMonth: null, endMonth: "2026-03" };

describe("summarise: the waste", () => {
  it("takes the cost in proportion to the grams and shares it over the total cost", () => {
    const w = summarise(
      [row({ printId: 1, grams: 100, wasteShare: 0.25, ...huf(200) }), row({ printId: 2, grams: 100, ...huf(200) })],
      "HUF",
    ).waste;
    expect(w).toEqual({ grams: 25, costAmount: 50, costShare: 0.125, unknownPrintCount: 0 });
  });

  it("is a known zero with no waste, even when nothing has a cost", () => {
    expect(summarise([row({ printId: 1, grams: 100 })], "HUF").waste).toEqual({
      grams: 0,
      costAmount: 0,
      costShare: null,
      unknownPrintCount: 0,
    });
  });

  it("counts the grams of an unknown cost, and has no cost when none of the waste has one", () => {
    const w = summarise([row({ printId: 1, grams: 40, ...failed(null) }), row({ printId: 2, grams: 10, ...huf(10) })], "HUF").waste;
    expect(w).toEqual({ grams: 40, costAmount: null, costShare: null, unknownPrintCount: 1 });
  });

  it("sums the known cost and counts the prints with an unknown one, once each", () => {
    const w = summarise(
      [
        row({ printId: 1, grams: 10, ...failed(null), ...huf(10) }),
        row({ printId: 2, grams: 10, ...failed(null) }),
        row({ printId: 2, grams: 10, ...failed(null) }),
      ],
      "HUF",
    ).waste;
    expect(w).toEqual({ grams: 30, costAmount: 10, costShare: 1, unknownPrintCount: 1 });
  });

  it("does not count an unknown cost on a print without waste", () => {
    expect(summarise([row({ printId: 1, grams: 10 })], "HUF").waste.unknownPrintCount).toBe(0);
  });

  it("leaves a cost in another currency out of the sum, and does not call it unknown", () => {
    const w = summarise([row({ printId: 1, grams: 10, ...failed(null), costAmount: 3, costCurrency: "EUR" })], "HUF").waste;
    expect(w).toEqual({ grams: 10, costAmount: null, costShare: null, unknownPrintCount: 0 });
  });

  it("has no share when the total cost is zero", () => {
    expect(summarise([row({ printId: 1, grams: 10, ...failed(null), ...huf(0) })], "HUF").waste).toMatchObject({
      costAmount: 0,
      costShare: null,
    });
  });
});

describe("the view: the failed prints by reason and the waste of the successful ones", () => {
  it("has one line per reason, and an unknown text counts as no reason", () => {
    const rows = [
      ...FAIL_REASONS.map((reason, i) => row({ printId: i + 1, grams: 1, ...failed(reason) })),
      row({ printId: 100, grams: 2, ...failed(null) }),
      row({ printId: 101, grams: 3, ...failed("gremlins") }),
    ];
    const lines = buildCostsView(rows, "HUF", RANGE).byReason;
    expect(lines.map((l) => l.reason)).toEqual([...FAIL_REASONS, null]);
    expect(lines.at(-1)).toEqual({ reason: null, printCount: 2, grams: 5, costAmount: null, unknownPrintCount: 2 });
  });

  it("orders by cost, then grams, then the list of reasons, unknown cost after a zero one, no reason last", () => {
    const rows = [
      row({ printId: 1, grams: 500, ...failed(null), ...huf(900) }),
      row({ printId: 2, grams: 10, ...failed("adhesion") }),
      row({ printId: 3, grams: 5, ...failed("spaghetti"), ...huf(0) }),
      row({ printId: 4, grams: 10, ...failed("clog"), ...huf(50) }),
      row({ printId: 5, grams: 30, ...failed("design"), ...huf(50) }),
      row({ printId: 6, grams: 10, ...failed("layer_shift"), ...huf(50) }),
    ];
    const lines = buildCostsView(rows, "HUF", RANGE).byReason;
    expect(lines.map((l) => l.reason)).toEqual(["design", "layer_shift", "clog", "spaghetti", "adhesion", null]);
  });

  it("adds up with the successful line to the waste of all prints", () => {
    const rows = [
      row({ printId: 1, grams: 10, ...failed("clog"), ...huf(10) }),
      row({ printId: 2, grams: 20, ...failed(null), ...huf(40) }),
      row({ printId: 3, grams: 100, wasteShare: 0.1, ...huf(100) }),
      row({ printId: 4, grams: 8, wasteShare: 0.5 }),
      row({ printId: 5, grams: 50, ...huf(50) }),
    ];
    const v = buildCostsView(rows, "HUF", RANGE);
    expect(v.successfulWaste).toEqual({ grams: 14, costAmount: 10, unknownPrintCount: 1 });
    expect(v.byReason.reduce((a, l) => a + l.grams, v.successfulWaste.grams)).toBeCloseTo(v.summary.waste.grams, 10);
    expect(v.byReason.reduce((a, l) => a + (l.costAmount ?? 0), v.successfulWaste.costAmount ?? 0)).toBeCloseTo(
      v.summary.waste.costAmount ?? 0,
      10,
    );
  });

  it("has no reason line when only successful prints are in the rows", () => {
    const v = buildCostsView([row({ printId: 1, grams: 10, wasteShare: 0.5 })], "HUF", RANGE);
    expect(v.byReason).toEqual([]);
    expect(v.successfulWaste.grams).toBe(5);
  });
});
