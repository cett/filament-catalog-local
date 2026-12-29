import { describe, expect, it } from "vitest";
import { computeStockCards } from "@/server/stats/stock-cards";
import type { StockRow } from "@/server/stats/stock-value";
import type { UsageRow } from "@/server/stats/usage";

// The stock cards of the start page from rows. Pure: no database and no clock (the running month and the low-stock limit are
// arguments). Months Sep..Nov 2026 are the complete months when the running month is 2026-12.

const NOW = "2026-12";
const LOW = 200;
let no = 0;

/** One sealed 1000 g PLA spool, bought for 6000 HUF, unless the test says otherwise. */
const spool = (over: Partial<StockRow> = {}): StockRow => {
  no += 1;
  return {
    spoolId: no,
    profileId: 1,
    materialFamily: "PLA",
    profileLabel: "Brand PLA Black",
    status: "sealed",
    discardedAt: null,
    isDemo: false,
    initialWeightG: 1000,
    stockG: 1000,
    stockBasis: "nominal",
    remainingG: null,
    remainingOrigin: null,
    usedG: 0,
    purchaseId: 1,
    purchasedAt: "2026-11-01",
    currency: "HUF",
    price: 6000,
    ...over,
  };
};

const usageOf = (materialFamily: string, month: string, grams: number): UsageRow =>
  ({ materialFamily, month, grams, isDemo: false }) as unknown as UsageRow;

/** 300 g of PLA in each of the three complete months. */
const pla300 = [usageOf("PLA", "2026-09", 300), usageOf("PLA", "2026-10", 300), usageOf("PLA", "2026-11", 300)];

describe("the stock cards", () => {
  it("the value is the shelf at its price, and the supply is the stock over the monthly pace", () => {
    const c = computeStockCards([spool(), spool(), spool()], pla300, "HUF", NOW, LOW);
    expect(c.hasStock).toBe(true);
    expect(c.value).toEqual({ amount: 18000, activeSpools: 3, valuedSpools: 3, estimatedValue: 0 });
    expect(c.supply.status).toBe("ok");
    expect(c.supply.months).toBeCloseTo(10, 9);
    expect(c.supply.tightest).toBeNull();
    expect(c.supply.lowSpools).toBe(0);
  });

  it("a shelf with no active spool has no stock cards", () => {
    const c = computeStockCards([spool({ status: "empty", stockG: 0 }), spool({ status: "discarded" })], pla300, "HUF", NOW, LOW);
    expect(c.hasStock).toBe(false);
    expect(c.value.activeSpools).toBe(0);
  });

  it("spools with no price give no value: null (a dash), never 0", () => {
    const c = computeStockCards([spool({ price: null }), spool({ price: null })], pla300, "HUF", NOW, LOW);
    expect(c.hasStock).toBe(true);
    expect(c.value.amount).toBeNull();
    expect(c.value.valuedSpools).toBe(0);
    expect(c.value.activeSpools).toBe(2);
  });

  it("a spool bought in another currency is not in the value", () => {
    const c = computeStockCards([spool(), spool({ currency: "EUR" })], pla300, "HUF", NOW, LOW);
    expect(c.value.amount).toBe(6000);
    expect(c.value.valuedSpools).toBe(1);
    expect(c.value.activeSpools).toBe(2);
  });

  it("the part of the value that rests on an estimated remainder is reported", () => {
    const open = spool({ status: "open", stockG: 500, stockBasis: "estimate", remainingG: 500, remainingOrigin: "estimate" });
    const c = computeStockCards([spool(), open], pla300, "HUF", NOW, LOW);
    // the open spool: 500 g of a 6000 / 1000 g spool = 3000
    expect(c.value.estimatedValue).toBeCloseTo(3000, 9);
    expect(c.value.amount).toBeCloseTo(9000, 9);
  });

  it("with too few complete months the supply has no number, only the reason", () => {
    const c = computeStockCards([spool()], [usageOf("PLA", "2026-10", 300), usageOf("PLA", "2026-11", 300)], "HUF", NOW, LOW);
    expect(c.supply.status).toBe("notEnoughData");
    expect(c.supply.months).toBeNull();
  });

  it("a pace of zero is 'no use', not an endless supply", () => {
    // used in March only: nine complete months of history, and nothing in the last three
    const c = computeStockCards([spool()], [usageOf("PLA", "2026-03", 500)], "HUF", NOW, LOW);
    expect(c.supply.status).toBe("noUsage");
    expect(c.supply.months).toBeNull();
  });

  it("the running month is not in the pace", () => {
    const c = computeStockCards([spool(), spool(), spool()], [...pla300, usageOf("PLA", "2026-12", 99999)], "HUF", NOW, LOW);
    expect(c.supply.months).toBeCloseTo(10, 9);
  });

  it("the tightest material shows only when two materials have a duration, and it is the shortest", () => {
    const rows = [spool(), spool({ materialFamily: "PETG", profileId: 2, stockG: 200 })];
    const usage = [...pla300, usageOf("PETG", "2026-09", 400), usageOf("PETG", "2026-10", 400), usageOf("PETG", "2026-11", 400)];
    const c = computeStockCards(rows, usage, "HUF", NOW, LOW);
    expect(c.supply.tightest?.family).toBe("PETG");
    expect(c.supply.tightest?.months).toBeCloseTo(0.5, 9);
    // one of the two has no pace: it has no duration, so there is nothing to compare
    const one = computeStockCards(rows, pla300, "HUF", NOW, LOW);
    expect(one.supply.tightest).toBeNull();
  });

  it("a material with use but no spool on the shelf is not the tightest one: it has no stock to run out", () => {
    const usage = [...pla300, usageOf("PETG", "2026-09", 400), usageOf("PETG", "2026-10", 400), usageOf("PETG", "2026-11", 400)];
    const c = computeStockCards(
      [spool(), spool({ materialFamily: "PETG", profileId: 2, status: "empty", stockG: 0 })],
      usage,
      "HUF",
      NOW,
      LOW,
    );
    expect(c.supply.tightest).toBeNull();
  });

  it("the low open spools of every material are counted, and the sealed ones never are", () => {
    const rows = [
      spool({ status: "open", stockG: 150 }),
      spool({ status: "open", stockG: 900 }),
      spool({ status: "sealed", stockG: 100 }),
      spool({ status: "open", stockG: 100, materialFamily: "PETG", profileId: 2 }),
    ];
    const c = computeStockCards(rows, pla300, "HUF", NOW, LOW);
    expect(c.supply.lowSpools).toBe(2);
  });

  it("a spool with unknown grams is counted apart and is not in the value", () => {
    const c = computeStockCards([spool(), spool({ stockG: null, stockBasis: "unknown" })], pla300, "HUF", NOW, LOW);
    expect(c.supply.unknownStockSpools).toBe(1);
    expect(c.value.amount).toBe(6000);
    expect(c.value.valuedSpools).toBe(1);
    expect(c.value.activeSpools).toBe(2);
    // 1000 g over 300 g a month
    expect(c.supply.months).toBeCloseTo(1000 / 300, 9);
  });

  it("demo spools are left out as soon as a real one exists", () => {
    const c = computeStockCards([spool(), spool({ isDemo: true })], pla300, "HUF", NOW, LOW);
    expect(c.value.activeSpools).toBe(1);
    expect(c.value.amount).toBe(6000);
  });
});
