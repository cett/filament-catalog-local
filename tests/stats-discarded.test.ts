import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { buildStockView } from "@/server/costs/stock-view";
import { createProfile } from "@/server/profiles";
import { loadStockRows, stockValue, type StockRow, type StockValue } from "@/server/stats/stock-value";
import { summarise, usageRows } from "@/server/stats/usage";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { profile } from "./helpers";

// The loss of the thrown away spools, by month: the day of the discard from the events of a real database, then the sums on
// rows built by hand. No real names anywhere.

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
});

/** One 1000 g spool bought for 6000 HUF; returns the spool id. */
function bought(): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `DI-${skuNo}` }));
  return createPurchase({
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
    items: [{ profileId, variant: null, quantity: 1, unitPrice: 6000, shippingShare: null, discountShare: null }],
  }).spoolIds[0];
}

const status = (spoolId: number, at: string, newStatus: "open" | "sealed" | "discarded", note: string | null = null) =>
  addSpoolEvent(spoolId, { ...noEv, type: "status", at, newStatus, note } as never);

const dayOf = (spoolId: number) => loadStockRows(db()).find((r) => r.spoolId === spoolId)?.discardedAt;

describe("loadStockRows: the day a spool was thrown away", () => {
  it("is the day of the status event that discarded it, also with the user's own note", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded", "brittle");
    expect(dayOf(s)).toBe("2026-07-10");
  });

  it("is the last time, after it was taken back and thrown away again", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded");
    status(s, "2026-08-11", "open");
    status(s, "2026-09-12", "discarded");
    expect(dayOf(s)).toBe("2026-09-12");
  });

  it("is the first of two discards in a row", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded");
    status(s, "2026-08-11", "discarded", "once more");
    expect(dayOf(s)).toBe("2026-07-10");
  });

  it("goes by the date of the events, not by the order they were stored in", () => {
    const s = bought();
    status(s, "2026-07-10", "open");
    status(s, "2026-08-11", "discarded");
    db().update(schema.spoolEvents).set({ at: "2026-09-20" }).where(eq(schema.spoolEvents.at, "2026-07-10")).run();
    // the "open" is now the later event, so the discarded status of the spool came some other way
    expect(dayOf(s)).toBeNull();
  });

  it("stays after a later print from the spool", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded");
    addSpoolEvent(s, { ...noEv, type: "print_use", at: "2026-08-01", usedG: "10", note: "Part", printFailed: false } as never);
    expect(dayOf(s)).toBe("2026-07-10");
  });

  it("is unknown with no status event, and with a note whose status cannot be read", () => {
    const edited = bought();
    db().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, edited)).run();
    const rewritten = bought();
    status(rewritten, "2026-07-10", "discarded");
    db().update(schema.spoolEvents).set({ note: "thrown in the bin" }).where(eq(schema.spoolEvents.spoolId, rewritten)).run();
    expect(dayOf(edited)).toBeNull();
    expect(dayOf(rewritten)).toBeNull();
  });

  it("is unknown when an event reopened the spool and an edit discarded it again", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded");
    status(s, "2026-08-11", "open");
    db().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, s)).run();
    expect(dayOf(s)).toBeNull();
  });

  it("is only given to a discarded spool", () => {
    const s = bought();
    status(s, "2026-07-10", "discarded");
    status(s, "2026-08-11", "open");
    expect(dayOf(s)).toBeNull();
  });
});

describe("a failed print and then the discard of its spool", () => {
  it("counts the printed grams only as waste and the remainder only as loss", () => {
    const s = bought();
    addSpoolEvent(s, { ...noEv, type: "print_use", at: "2026-07-01", usedG: "200", note: "Part", printFailed: true } as never);
    status(s, "2026-07-10", "discarded");
    expect(summarise(usageRows({}, db()), "HUF").waste.grams).toBe(200);
    expect(stockValue(loadStockRows(db()), "HUF").discardedByMonth).toEqual([
      { month: "2026-07", spools: 1, grams: 800, value: 4800, unknownSpools: 0 },
    ]);
  });
});

let spoolNo = 0;

/** One discarded spool with 500 g left of 1000 g bought for 6000 HUF (3000 HUF lost), unless the test says otherwise. */
const gone = (over: Partial<StockRow> = {}): StockRow => {
  spoolNo += 1;
  return {
    spoolId: spoolNo,
    profileId: 1,
    materialFamily: "PLA",
    profileLabel: "Brand PLA Black",
    status: "discarded",
    discardedAt: "2026-07-10",
    isDemo: false,
    initialWeightG: 1000,
    stockG: 0,
    stockBasis: "measured",
    remainingG: 500,
    remainingOrigin: "measured",
    usedG: 0,
    purchaseId: 1,
    purchasedAt: "2026-06-01",
    currency: "HUF",
    price: 6000,
    ...over,
  };
};

/** The lines by month must add up to the one line of all discarded spools. */
function expectSameAsTotal(v: StockValue): void {
  expect(v.discardedByMonth.reduce((a, m) => a + (m.value ?? 0), 0)).toBeCloseTo(v.discarded.value, 9);
  expect(v.discardedByMonth.reduce((a, m) => a + m.spools, 0)).toBe(v.discarded.spools);
  expect(v.discardedByMonth.reduce((a, m) => a + m.unknownSpools, 0)).toBe(v.discarded.unknownSpools);
}

describe("stockValue: the discarded spools by month", () => {
  it("has one line per month with a discard, oldest first, the unknown month last", () => {
    const v = stockValue(
      [
        gone({ discardedAt: null }),
        gone({ discardedAt: "2026-09-01" }),
        gone({ discardedAt: "2026-07-10" }),
        gone({ discardedAt: "2026-07-31T10:00:00Z", remainingG: 100 }),
        gone({ discardedAt: "someday" }),
      ],
      "HUF",
    );
    expect(v.discardedByMonth).toEqual([
      { month: "2026-07", spools: 2, grams: 600, value: 3600, unknownSpools: 0 },
      { month: "2026-09", spools: 1, grams: 500, value: 3000, unknownSpools: 0 },
      { month: null, spools: 2, grams: 1000, value: 6000, unknownSpools: 0 },
    ]);
    expectSameAsTotal(v);
  });

  it("counts an unknown price and another currency, keeps their grams, and has no value for a month of only those", () => {
    const v = stockValue(
      [
        gone({ price: null }),
        gone({ currency: "EUR", price: 20 }),
        gone({ discardedAt: "2026-08-01", price: null }),
        gone({ discardedAt: "2026-08-02", remainingG: null }),
        gone({ discardedAt: "2026-09-01" }),
        gone({ discardedAt: "2026-09-02", price: null }),
      ],
      "HUF",
    );
    expect(v.discardedByMonth).toEqual([
      { month: "2026-07", spools: 2, grams: 1000, value: null, unknownSpools: 2 },
      { month: "2026-08", spools: 2, grams: 500, value: null, unknownSpools: 2 },
      { month: "2026-09", spools: 2, grams: 1000, value: 3000, unknownSpools: 1 },
    ]);
    expectSameAsTotal(v);
  });

  it("has unknown grams, not zero, for a month where no spool has a known remainder", () => {
    const v = stockValue([gone({ remainingG: null }), gone({ remainingG: null })], "HUF");
    expect(v.discardedByMonth).toEqual([{ month: "2026-07", spools: 2, grams: null, value: null, unknownSpools: 2 }]);
  });

  it.each(["2026-13-01", "2026-00-10"])("has no date for %s, which is no month", (discardedAt) => {
    expect(stockValue([gone({ discardedAt })], "HUF").discardedByMonth.map((m) => m.month)).toEqual([null]);
  });

  it("holds only the material the view is cut to", () => {
    const rows = [gone(), gone({ materialFamily: "PETG", discardedAt: "2026-08-01" })];
    const view = buildStockView(rows, [], "HUF", "2026-12", 200, "PETG");
    expect(view.stock.discardedByMonth.map((m) => m.month)).toEqual(["2026-08"]);
    expectSameAsTotal(view.stock);
  });

  it("is a known zero for a spool with nothing left", () => {
    expect(stockValue([gone({ remainingG: 0 })], "HUF").discardedByMonth[0]).toMatchObject({ grams: 0, value: 0, unknownSpools: 0 });
  });

  it("leaves a demo spool out when a real one exists, and has no line without a discard", () => {
    const v = stockValue([gone(), gone({ isDemo: true, discardedAt: "2026-08-01" })], "HUF");
    expect(v.discardedByMonth.map((m) => m.month)).toEqual(["2026-07"]);
    expectSameAsTotal(v);
    expect(stockValue([gone({ status: "empty", discardedAt: null })], "HUF").discardedByMonth).toEqual([]);
  });
});
