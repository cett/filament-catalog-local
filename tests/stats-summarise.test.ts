import { describe, expect, it } from "vitest";
import { groupBy, median, monthlySeries, summarise, type UsageRow } from "@/server/stats/usage";

// The pure part of the cost statistics: the rows are built by hand, so every expected number is worked out here.

let eventNo = 0;

/** One print_use row; the month comes from the date, as the read model does. */
function row(over: Partial<UsageRow> & { printId: number; grams: number }): UsageRow {
  eventNo += 1;
  const at = over.at ?? "2026-03-10";
  return {
    eventId: eventNo,
    at,
    month: at.slice(0, 7),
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

describe("summarise: totals, coverage and failed prints", () => {
  // print 1: 100 g (120 Ft) + 50 g (30 Ft) = 150 Ft
  // print 2: 200 g (400 Ft), failed
  // print 3: 100 g, cost unknown
  const rows: UsageRow[] = [
    row({ printId: 1, grams: 100, ...huf(120) }),
    row({ printId: 1, grams: 50, ...huf(30) }),
    row({ printId: 2, grams: 200, printFailed: true, ...huf(400) }),
    row({ printId: 3, grams: 100 }),
  ];
  const s = summarise(rows, "HUF");

  it("sums grams over every row and costs over the rows that have a cost", () => {
    expect(s.grams).toBe(450);
    expect(s.costAmount).toBe(550);
    expect(s.costedGrams).toBe(350);
    expect(s.printCount).toBe(3);
    expect(s.rowCount).toBe(4);
  });

  it("takes the usage rate as sum over sum, and the coverage as costed grams over all grams", () => {
    expect(s.usageRate).toBeCloseTo(550 / 350, 10);
    expect(s.coverage).toBeCloseTo(350 / 450, 10);
  });

  it("counts the unknown rows and the prints they belong to, and keeps their grams in the total", () => {
    expect(s.unknownRows).toBe(1);
    expect(s.unknownGrams).toBe(100);
    expect(s.unknownPrintCount).toBe(1);
  });

  it("averages per print only over the prints that are fully costed", () => {
    expect(s.costedPrintCount).toBe(2);
    expect(s.printAverage).toBe((150 + 400) / 2);
    expect(s.printMedian).toBe((150 + 400) / 2);
  });

  it("gives the failed prints their own cost and shares, and keeps them in the totals", () => {
    expect(s.failed.printCount).toBe(1);
    expect(s.failed.costAmount).toBe(400);
    expect(s.failed.costShare).toBeCloseTo(400 / 550, 10);
    expect(s.failed.printShare).toBeCloseTo(1 / 3, 10);
  });
});

describe("summarise: the usage rate is sum over sum, not an average of rates", () => {
  it("weights by grams: 100 g at 1 Ft/g and 900 g at 2 Ft/g give 1.9, not 1.5", () => {
    const s = summarise([row({ printId: 1, grams: 100, ...huf(100) }), row({ printId: 2, grams: 900, ...huf(1800) })], "HUF");
    expect(s.usageRate).toBeCloseTo(1.9, 10);
    expect(s.usageRate).not.toBeCloseTo(1.5, 10);
  });
});

describe("summarise: other currencies and mixed prints", () => {
  // the EUR row is left out of the HUF sums and counted apart; its grams stay in the gram total
  const rows: UsageRow[] = [
    row({ printId: 1, grams: 100, costAmount: 500, costCurrency: "EUR" }),
    row({ printId: 2, grams: 100, ...huf(200) }),
  ];
  const s = summarise(rows, "HUF");

  it("leaves the other currency out of the sums and counts its rows", () => {
    expect(s.costAmount).toBe(200);
    expect(s.costedGrams).toBe(100);
    expect(s.grams).toBe(200);
    expect(s.otherCurrencyRows).toBe(1);
    expect(s.unknownRows).toBe(0);
    expect(s.usageRate).toBeCloseTo(2, 10);
  });

  it("does not put a print with a row in another currency into the per-print figures", () => {
    expect(s.costedPrintCount).toBe(1);
    expect(s.printAverage).toBe(200);
  });

  it("a print with one costed row and one unknown row contributes its known cost but no per-print figure", () => {
    const m = summarise([row({ printId: 5, grams: 100, ...huf(100) }), row({ printId: 5, grams: 50 })], "HUF");
    expect(m.costAmount).toBe(100);
    expect(m.unknownPrintCount).toBe(1);
    expect(m.costedPrintCount).toBe(0);
    expect(m.printAverage).toBeNull();
    expect(m.printMedian).toBeNull();
  });
});

describe("summarise: empty input and zero totals", () => {
  it("gives nulls, not zeros, where a ratio has no denominator", () => {
    const s = summarise([], "HUF");
    expect(s.printCount).toBe(0);
    expect(s.grams).toBe(0);
    expect(s.coverage).toBeNull();
    expect(s.usageRate).toBeNull();
    expect(s.printAverage).toBeNull();
    expect(s.printMedian).toBeNull();
    expect(s.failed.costShare).toBeNull();
    expect(s.failed.printShare).toBeNull();
  });

  it("a failed share is null when the total cost is zero, even though prints exist", () => {
    const s = summarise([row({ printId: 1, grams: 10, printFailed: true })], "HUF");
    expect(s.failed.printCount).toBe(1);
    expect(s.failed.costShare).toBeNull();
    expect(s.failed.printShare).toBe(1);
  });
});

describe("median", () => {
  it("is the middle value for an odd count and the mean of the two middle values for an even count", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });

  it("is null for an empty list and does not change its input", () => {
    expect(median([])).toBeNull();
    const input = [3, 1, 2];
    median(input);
    expect(input).toEqual([3, 1, 2]);
  });
});

describe("monthly series and the identities between the breakdowns", () => {
  // three months, one of them across the month boundary: an event on 31 January and one on 1 February are two months
  const rows: UsageRow[] = [
    row({ printId: 1, at: "2026-01-31", grams: 100, ...huf(100) }),
    row({ printId: 2, at: "2026-02-01", grams: 50, ...huf(50) }),
    row({ printId: 3, at: "2026-02-28", grams: 60 }),
    row({ printId: 4, at: "2026-03-15", grams: 40, ...huf(80) }),
  ];

  it("puts each event in the month of its date, in month order", () => {
    const series = monthlySeries(rows, "HUF");
    expect(series.map((p) => p.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(series.map((p) => p.grams)).toEqual([100, 110, 40]);
    expect(series.map((p) => p.costAmount)).toEqual([100, 50, 80]);
    expect(series.map((p) => p.unknownRows)).toEqual([0, 1, 0]);
  });

  it("sums to the same totals as the summary: no month lost, none counted twice", () => {
    const s = summarise(rows, "HUF");
    const series = monthlySeries(rows, "HUF");
    expect(series.reduce((a, p) => a + p.grams, 0)).toBe(s.grams);
    expect(series.reduce((a, p) => a + p.costAmount, 0)).toBe(s.costAmount);
  });

  it("groups by any key and keeps the rows of each group", () => {
    const groups = groupBy(rows, (r) => r.month);
    expect([...groups.keys()]).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(groups.get("2026-02")?.length).toBe(2);
  });
});
