import { describe, expect, it } from "vitest";
import { addMonths, FORECAST, forecast, monthsBetween, type GramsByMonth } from "@/server/stats/forecast";

// The forecast is a function of the month series and the running month. The running month comes in as an argument,
// so the tests fix it: nothing here reads the clock.

/** Months Jan..Jun 2026 with 100, 200, ..., 600 g. */
const half: GramsByMonth[] = [
  { month: "2026-01", grams: 100 },
  { month: "2026-02", grams: 200 },
  { month: "2026-03", grams: 300 },
  { month: "2026-04", grams: 400 },
  { month: "2026-05", grams: 500 },
  { month: "2026-06", grams: 600 },
];

describe("month arithmetic", () => {
  it("adds months across a year boundary, in both directions", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-03", 0)).toBe("2026-03");
    expect(addMonths("2026-03", 14)).toBe("2027-05");
  });

  it("counts whole months between two months", () => {
    expect(monthsBetween("2025-11", "2026-02")).toBe(3);
    expect(monthsBetween("2026-02", "2026-02")).toBe(0);
    expect(monthsBetween("2026-05", "2026-02")).toBe(-3);
  });
});

describe("forecast from six complete months", () => {
  const f = forecast(half, "2026-07", 0.5);

  it("takes the three-month average as the expected rhythm (Apr..Jun) and the six-month one for the band end", () => {
    expect(f.enough).toBe(true);
    expect(f.completeMonths).toBe(6);
    expect(f.shortAverageG).toBe((400 + 500 + 600) / 3);
    expect(f.longAverageG).toBe((100 + 200 + 300 + 400 + 500 + 600) / 6);
  });

  it("gives the band as the smaller and the larger of the two averages", () => {
    expect(f.band).toEqual({ low: 350, high: 500 });
  });

  it("has three scenarios over the next three months, with the cost at the replacement price", () => {
    expect(f.scenarios.map((s) => s.key)).toEqual(["low", "expected", "cautious"]);
    const expected = f.scenarios.find((s) => s.key === "expected");
    expect(expected?.gramsPerMonth).toBe(500);
    expect(expected?.months.map((m) => m.month)).toEqual(["2026-08", "2026-09", "2026-10"]);
    expect(expected?.months[0]).toEqual({ month: "2026-08", grams: 500, cost: 250 });
    expect(expected?.totalGrams).toBe(1500);
    expect(expected?.totalCost).toBe(750);
    expect(f.scenarios.find((s) => s.key === "low")?.gramsPerMonth).toBe(350);
    expect(f.scenarios.find((s) => s.key === "cautious")?.gramsPerMonth).toBe(500);
  });

  it("leaves every cost null when no replacement price is known", () => {
    const g = forecast(half, "2026-07", null);
    for (const s of g.scenarios) {
      expect(s.totalCost).toBeNull();
      for (const m of s.months) expect(m.cost).toBeNull();
    }
  });
});

describe("the running month is never part of the forecast", () => {
  it("ignores grams in the running month, both in the averages and as a source of completeMonths", () => {
    const withRunning = [...half, { month: "2026-07", grams: 99999 }];
    const a = forecast(half, "2026-07", 0.5);
    const b = forecast(withRunning, "2026-07", 0.5);
    expect(b).toEqual(a);
  });
});

describe("too little data", () => {
  it("shows nothing with two complete months since the first usage", () => {
    const f = forecast([{ month: "2026-06", grams: 100 }], "2026-08", 0.5);
    expect(f.completeMonths).toBe(2);
    expect(f.enough).toBe(false);
    expect(f.scenarios).toEqual([]);
    expect(f.band).toBeNull();
  });

  it("shows the forecast at exactly three complete months, with no long window and a flat band", () => {
    const f = forecast(
      [
        { month: "2026-05", grams: 300 },
        { month: "2026-06", grams: 300 },
        { month: "2026-07", grams: 300 },
      ],
      "2026-08",
      null,
    );
    expect(f.enough).toBe(true);
    expect(f.completeMonths).toBe(FORECAST.minMonths);
    expect(f.longAverageG).toBeNull();
    expect(f.band).toEqual({ low: 300, high: 300 });
  });

  it("is not enough with no usage at all", () => {
    const f = forecast([], "2026-08", 0.5);
    expect(f.enough).toBe(false);
    expect(f.completeMonths).toBe(0);
  });
});

describe("empty months inside the window count as zero", () => {
  it("averages Jan..Mar with February empty: (300 + 0 + 300) / 3", () => {
    const f = forecast(
      [
        { month: "2026-01", grams: 300 },
        { month: "2026-03", grams: 300 },
      ],
      "2026-04",
      null,
    );
    expect(f.enough).toBe(true);
    expect(f.shortAverageG).toBe(200);
  });
});
