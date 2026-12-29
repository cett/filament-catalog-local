import { describe, expect, it } from "vitest";
import { buildCostsView } from "@/server/costs/view";
import type { UsageRow } from "@/server/stats/usage";

// The cost statistics view with a date that is no month (an imported row can hold any text): such a row is not a month cell,
// it is in the undated total, and it stays in every other total, so the months and the undated total add up to the summary.

let eventNo = 0;

function row(over: Partial<UsageRow> & { printId: number; grams: number }): UsageRow {
  eventNo += 1;
  const at = over.at ?? "2026-03-10";
  return {
    eventId: eventNo,
    at,
    month: at.slice(0, 7),
    printFailed: false,
    wasteShare: 0,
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
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

describe("the costs view: a date that is no month is not a month cell", () => {
  it("keeps the month cells to real months, and the other rows in the undated total, which the summary includes", () => {
    const rows = [
      row({ printId: 1, grams: 10, at: "2026-01-05", ...huf(100) }),
      row({ printId: 2, grams: 20, at: "not-a-date", ...huf(200) }),
      row({ printId: 3, grams: 30, at: "2026-13-01" }),
      row({ printId: 4, grams: 40, at: "2026-00-01", ...huf(400) }),
      row({ printId: 5, grams: 50, at: "2026" }),
    ];
    const view = buildCostsView(rows, "HUF", { startMonth: null, endMonth: "2026-02" });

    expect(view.months.map((m) => m.month)).toEqual(["2026-01", "2026-02"]);
    expect(view.months.every((m) => MONTH_KEY.test(m.month))).toBe(true);
    expect(view.undated).not.toBeNull();
    expect(view.undated?.grams).toBe(140);
    expect(view.undated?.costAmount).toBe(600);
    expect(view.undated?.printCount).toBe(4);

    // the months and the undated total add up to the summary, in grams and in cost
    const monthGrams = view.months.reduce((a, m) => a + m.summary.grams, 0);
    const monthCost = view.months.reduce((a, m) => a + m.summary.costAmount, 0);
    expect(monthGrams + (view.undated?.grams ?? 0)).toBe(view.summary.grams);
    expect(monthCost + (view.undated?.costAmount ?? 0)).toBe(view.summary.costAmount);
    expect(view.summary.grams).toBe(150);
  });

  it("with only undated rows, the months start at the end of the range, and the undated total holds the rows", () => {
    const rows = [row({ printId: 1, grams: 20, at: "not-a-date", ...huf(200) })];
    const view = buildCostsView(rows, "HUF", { startMonth: null, endMonth: "2026-02" });
    expect(view.months.map((m) => m.month)).toEqual(["2026-02"]);
    expect(view.undated?.grams).toBe(20);
  });

  it("with no undated row, the undated total is null", () => {
    const rows = [row({ printId: 1, grams: 10, at: "2026-01-05", ...huf(100) })];
    const view = buildCostsView(rows, "HUF", { startMonth: null, endMonth: "2026-02" });
    expect(view.undated).toBeNull();
  });
});
