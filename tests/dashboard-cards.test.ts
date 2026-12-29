import { describe, expect, it } from "vitest";
import { computeCostCards } from "@/server/stats/dashboard-cards";
import type { UsageRow } from "@/server/stats/usage";

// The start page's cost cards from rows. Pure: no database, the rows are given.

let eventNo = 0;

function row(p: Partial<UsageRow> & { month: string }): UsageRow {
  eventNo += 1;
  return {
    eventId: eventNo,
    at: `${p.month}-05T10:00:00Z`,
    printId: p.printId ?? eventNo,
    printFailed: false,
    wasteShare: p.printFailed ? 1 : 0,
    failReason: null,
    printName: "Part",
    printProject: null,
    printerProfileId: null,
    spoolId: 1,
    profileId: 1,
    materialFamily: "PLA",
    manufacturer: "Acme",
    productName: "PLA Basic",
    colorName: "Black",
    colorHex: "#000000",
    grams: 100,
    costAmount: 100,
    costCurrency: "HUF",
    isDemo: false,
    ...p,
  };
}

const TODAY = "2026-12-15";

describe("the cost cards from rows", () => {
  it("without a costed print in the currency, the cards are replaced by the guide", () => {
    const c = computeCostCards([row({ month: "2026-12", costAmount: null, costCurrency: null })], "HUF", TODAY);
    expect(c.hasCosts).toBe(false);
    const other = computeCostCards([row({ month: "2026-12", costCurrency: "EUR" })], "HUF", TODAY);
    expect(other.hasCosts).toBe(false);
    expect(computeCostCards([], "HUF", TODAY).hasCosts).toBe(false);
  });

  it("the monthly card: the running month so far, and the previous complete month", () => {
    const c = computeCostCards(
      [
        row({ month: "2026-12", grams: 100, costAmount: 300 }),
        row({ month: "2026-12", grams: 50, costAmount: 200 }),
        row({ month: "2026-11", grams: 80, costAmount: 500 }),
      ],
      "HUF",
      TODAY,
    );
    expect(c.thisMonth).toMatchObject({ month: "2026-12", cost: 500, grams: 150 });
    expect(c.previousMonth).toEqual({ month: "2026-11", cost: 500 });
  });

  it("the monthly card: a month whose every print is unknown, and a month with no print, both show no cost (null)", () => {
    const c = computeCostCards(
      [
        row({ month: "2026-12", costAmount: null, costCurrency: null, grams: 40 }),
        row({ month: "2026-11", costAmount: null, costCurrency: null, grams: 10 }),
      ],
      "HUF",
      TODAY,
    );
    expect(c.thisMonth.cost).toBeNull();
    expect(c.thisMonth.unknownPrintCount).toBe(1);
    expect(c.previousMonth.cost).toBeNull();
    // a month with no print at all has nothing known: a dash, not a zero
    const empty = computeCostCards([row({ month: "2026-10", costAmount: 10 })], "HUF", TODAY);
    expect(empty.thisMonth.cost).toBeNull();
    expect(empty.previousMonth.cost).toBeNull();
  });

  it("the price card: the usage rate of the last twelve months, with the lowest and the highest material", () => {
    const c = computeCostCards(
      [
        row({ month: "2026-12", materialFamily: "PLA", grams: 100, costAmount: 400 }),
        row({ month: "2026-06", materialFamily: "PETG", grams: 100, costAmount: 900 }),
        row({ month: "2026-06", materialFamily: "ASA", grams: 100, costAmount: 200 }),
      ],
      "HUF",
      TODAY,
    );
    expect(c.rate.value).toBeCloseTo(1500 / 300, 6);
    expect(c.rate.low).toEqual({ family: "ASA", value: 2 });
    expect(c.rate.high).toEqual({ family: "PETG", value: 9 });
  });

  it("the window is twelve months: the first month in it counts, the one before does not", () => {
    // today is 2026-12: the window is 2026-01 to 2026-12
    const c = computeCostCards(
      [row({ month: "2026-01", grams: 100, costAmount: 100 }), row({ month: "2025-12", grams: 100, costAmount: 10000 })],
      "HUF",
      TODAY,
    );
    expect(c.rate.value).toBe(1);
    expect(c.print.printCount).toBe(1);
  });

  it("the per-print card: the average and the median per print, and the share of the failed prints", () => {
    const c = computeCostCards(
      [
        row({ month: "2026-12", printId: 1, costAmount: 100 }),
        row({ month: "2026-12", printId: 2, costAmount: 200 }),
        row({ month: "2026-12", printId: 3, costAmount: 600 }),
        row({ month: "2026-12", printId: 4, costAmount: 50, printFailed: true }),
      ],
      "HUF",
      TODAY,
    );
    expect(c.print.printCount).toBe(4);
    expect(c.print.average).toBeCloseTo((100 + 200 + 600 + 50) / 4, 6);
    expect(c.print.median).toBe(150);
    expect(c.print.failedShare).toBe(0.25);
  });

  it("the other currency is not in any card's sum", () => {
    const c = computeCostCards(
      [row({ month: "2026-12", costAmount: 100 }), row({ month: "2026-12", costAmount: 999, costCurrency: "EUR" })],
      "HUF",
      TODAY,
    );
    expect(c.thisMonth.cost).toBe(100);
    expect(c.hasCosts).toBe(true);
  });
});
