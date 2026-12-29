import { describe, expect, it } from "vitest";
import { supply } from "@/server/stats/coverage";
import { FORECAST, forecast, forecastByMaterial, type MaterialGrams } from "@/server/stats/forecast";
import type { StockRow } from "@/server/stats/stock-value";

// The months of supply and the forecast per material. Pure functions: the running month is an argument, so the tests fix it
// (nothing here reads the clock). Months Jan..Jun 2026 are complete when the running month is 2026-07.

const NOW = "2026-07";
let no = 0;

/** One sealed 1000 g PLA spool unless the test says otherwise. */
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
    purchasedAt: "2026-06-01",
    currency: "HUF",
    price: 6000,
    ...over,
  };
};

const g = (materialFamily: string, month: string, grams: number): MaterialGrams => ({ materialFamily, month, grams });

/** 300 g of PLA in each of April, May, June: a rhythm of 300 g a month. */
const pla300 = [g("PLA", "2026-04", 300), g("PLA", "2026-05", 300), g("PLA", "2026-06", 300)];

describe("supply: the months the stock lasts at the current pace", () => {
  it("is the stock over the expected monthly rhythm", () => {
    // 3 sealed spools = 3000 g, 300 g a month: 10 months
    const r = supply([spool(), spool(), spool()], pla300, NOW, 200);
    const pla = r.materials.find((m) => m.materialFamily === "PLA")!;
    expect(pla.stockG).toBe(3000);
    expect(pla.rhythmGPerMonth).toBe(300);
    expect(pla.months).toBeCloseTo(10, 9);
    expect(pla.status).toBe("ok");
    expect(r.total.months).toBeCloseTo(10, 9);
    expect(r.total.materialFamily).toBeNull();
  });

  it("the running month is not in the rhythm", () => {
    const r = supply([spool()], [...pla300, g("PLA", "2026-07", 99999)], NOW, 200);
    expect(r.materials[0]?.rhythmGPerMonth).toBe(300);
  });

  it("with fewer than the needed complete months there is no number, not a guess", () => {
    expect(FORECAST.minMonths).toBe(3);
    const r = supply([spool()], [g("PLA", "2026-05", 300), g("PLA", "2026-06", 300)], NOW, 200);
    const pla = r.materials[0]!;
    expect(pla.status).toBe("notEnoughData");
    expect(pla.months).toBeNull();
    expect(pla.rhythmGPerMonth).toBeNull();
    expect(pla.stockG).toBe(1000);
  });

  it("no usage at all is not enough data either", () => {
    const r = supply([spool()], [], NOW, 200);
    expect(r.materials[0]?.status).toBe("notEnoughData");
    expect(r.total.months).toBeNull();
  });

  it("a rhythm of zero (history, but nothing used lately) gives no months instead of a division by zero", () => {
    // used in January, nothing in April..June: the average of the last three is 0
    const r = supply([spool()], [g("PLA", "2026-01", 500), g("PLA", "2026-02", 500)], NOW, 200);
    const pla = r.materials[0]!;
    expect(pla.rhythmGPerMonth).toBe(0);
    expect(pla.status).toBe("noUsage");
    expect(pla.months).toBeNull();
  });

  it("a material with a history and no stock is zero months, not missing", () => {
    const r = supply([], pla300, NOW, 200);
    expect(r.materials).toHaveLength(1);
    expect(r.materials[0]).toMatchObject({ materialFamily: "PLA", activeSpools: 0, stockG: 0, months: 0, status: "ok" });
  });

  it("a material with stock and no history is listed, with no months", () => {
    const r = supply([spool({ materialFamily: "PETG" })], pla300, NOW, 200);
    expect(r.materials.map((m) => m.materialFamily)).toEqual(["PETG", "PLA"]);
    expect(r.materials[0]).toMatchObject({ materialFamily: "PETG", status: "notEnoughData", months: null });
  });

  it("an unknown stock is counted and left out of the grams; an estimate is flagged", () => {
    const r = supply(
      [
        spool(),
        spool({ status: "open", stockG: null, stockBasis: "unknown" }),
        spool({ status: "open", stockG: 500, stockBasis: "estimate" }),
      ],
      pla300,
      NOW,
      200,
    );
    const pla = r.materials[0]!;
    expect(pla.activeSpools).toBe(3);
    expect(pla.unknownStockSpools).toBe(1);
    expect(pla.stockG).toBe(1500);
    expect(pla.hasEstimate).toBe(true);
    expect(pla.months).toBeCloseTo(5, 9);
    expect(supply([spool()], pla300, NOW, 200).materials[0]?.hasEstimate).toBe(false);
  });

  it("empty and discarded spools are not stock", () => {
    const r = supply(
      [spool(), spool({ status: "empty", stockG: 0 }), spool({ status: "discarded", stockG: 0, remainingG: 800 })],
      pla300,
      NOW,
      200,
    );
    expect(r.materials[0]?.activeSpools).toBe(1);
    expect(r.materials[0]?.stockG).toBe(1000);
  });

  it("counts the low open spools by the catalogue's rule: open, a known stock, at or under the limit", () => {
    const r = supply(
      [
        spool({ status: "open", stockG: 200, stockBasis: "measured" }),
        spool({ status: "open", stockG: 201, stockBasis: "measured" }),
        spool({ status: "open", stockG: null, stockBasis: "unknown" }),
        // a sealed spool is never "low", whatever the limit
        spool({ stockG: 100 }),
      ],
      pla300,
      NOW,
      200,
    );
    expect(r.materials[0]?.lowSpools).toBe(1);
  });

  it("the pooled row uses the pooled rhythm, which is the sum of the materials' rhythms", () => {
    const usage = [...pla300, g("PETG", "2026-04", 100), g("PETG", "2026-05", 100), g("PETG", "2026-06", 100)];
    const r = supply([spool(), spool({ materialFamily: "PETG" })], usage, NOW, 200);
    expect(r.total.rhythmGPerMonth).toBe(400);
    expect(r.total.stockG).toBe(2000);
    expect(r.total.months).toBeCloseTo(5, 9);
    // PETG: 1000 g at 100 g a month = 10; PLA: 1000 g at 300 g a month = 3.33 (the materials are in name order)
    expect(r.materials[0]?.months).toBeCloseTo(10, 9);
    expect(r.materials[1]?.months).toBeCloseTo(1000 / 300, 9);
  });

  it("demo spools are left out when a real spool exists", () => {
    const r = supply([spool(), spool({ isDemo: true })], pla300, NOW, 200);
    expect(r.materials[0]?.activeSpools).toBe(1);
    expect(supply([spool({ isDemo: true })], pla300, NOW, 200).materials[0]?.activeSpools).toBe(1);
  });
});

describe("forecastByMaterial: a forecast per material at its own replacement price", () => {
  const price = new Map([
    ["PLA", 6],
    ["PETG", 8],
  ]);
  /** PLA 300 g a month and PETG 100 g a month, Jan..Jun */
  const usage = ["01", "02", "03", "04", "05", "06"].flatMap((m) => [g("PLA", `2026-${m}`, 300), g("PETG", `2026-${m}`, 100)]);

  it("each material has its own grams and its own cost", () => {
    const f = forecastByMaterial(usage, NOW, price);
    expect(f.enough).toBe(true);
    const pla = f.materials.find((m) => m.materialFamily === "PLA")!;
    const expected = pla.forecast.scenarios.find((s) => s.key === "expected")!;
    // 300 g x 3 months x 6 per gram = 5400
    expect(expected.totalGrams).toBe(900);
    expect(expected.totalCost).toBeCloseTo(5400, 9);
    const petg = f.materials.find((m) => m.materialFamily === "PETG")!;
    expect(petg.forecast.scenarios.find((s) => s.key === "expected")?.totalCost).toBeCloseTo(100 * 3 * 8, 9);
  });

  it("the total is the sum of the materials, and its expected row equals the pooled forecast in grams", () => {
    const f = forecastByMaterial(usage, NOW, price);
    const total = f.totals.find((t) => t.key === "expected")!;
    expect(total.gramsPerMonth).toBe(400);
    expect(total.totalGrams).toBe(1200);
    // 5400 + 2400
    expect(total.totalCost).toBeCloseTo(7800, 9);
    const pooled = forecast(
      usage.map((u) => ({ month: u.month, grams: u.grams })),
      NOW,
      null,
    );
    expect(pooled.scenarios.find((s) => s.key === "expected")?.totalGrams).toBe(total.totalGrams);
  });

  it("the scenarios are the low end, the expected and the cautious one, in that order", () => {
    const f = forecastByMaterial(usage, NOW, price);
    expect(f.totals.map((t) => t.key)).toEqual(["low", "expected", "cautious"]);
  });

  it("a material without a replacement price makes the total cost unknown, never a smaller number", () => {
    const f = forecastByMaterial(usage, NOW, new Map([["PLA", 6]]));
    expect(f.materialsWithoutPrice).toEqual(["PETG"]);
    for (const t of f.totals) expect(t.totalCost).toBeNull();
    // the grams are still known, and PLA's own cost is
    expect(f.totals.find((t) => t.key === "expected")?.totalGrams).toBe(1200);
    expect(f.materials.find((m) => m.materialFamily === "PLA")?.forecast.scenarios[1]?.totalCost).toBeCloseTo(5400, 9);
    expect(f.materials.find((m) => m.materialFamily === "PETG")?.forecast.scenarios[1]?.totalCost).toBeNull();
  });

  it("a material that started recently is skipped and named, so the total is known to be a lower bound", () => {
    // PETG first used in May: with the running month 2026-07 it has two complete months
    const f = forecastByMaterial([...pla300, g("PETG", "2026-05", 100), g("PETG", "2026-06", 100)], NOW, price);
    expect(f.skippedMaterials).toEqual(["PETG"]);
    expect(f.materials.map((m) => m.materialFamily)).toEqual(["PLA"]);
    expect(f.totals.find((t) => t.key === "expected")?.totalGrams).toBe(900);
  });

  it("a material used only in the running month has no history: in neither list", () => {
    const f = forecastByMaterial([...pla300, g("PETG", "2026-07", 100)], NOW, price);
    expect(f.skippedMaterials).toEqual([]);
    expect(f.materials.map((m) => m.materialFamily)).toEqual(["PLA"]);
  });

  it("nothing to forecast: not enough, no totals", () => {
    const f = forecastByMaterial([g("PLA", "2026-06", 300)], NOW, price);
    expect(f.enough).toBe(false);
    expect(f.totals).toEqual([]);
    expect(f.skippedMaterials).toEqual(["PLA"]);
    expect(forecastByMaterial([], NOW, price)).toMatchObject({ enough: false, materials: [], skippedMaterials: [], totals: [] });
  });

  it("several rows of one material and month add up", () => {
    const split = ["2026-04", "2026-05", "2026-06"].flatMap((m) => [g("PLA", m, 100), g("PLA", m, 200)]);
    const f = forecastByMaterial(split, NOW, price);
    expect(f.materials[0]?.forecast.shortAverageG).toBe(300);
  });

  it("the materials come in name order", () => {
    const f = forecastByMaterial(usage, NOW, price);
    expect(f.materials.map((m) => m.materialFamily)).toEqual(["PETG", "PLA"]);
  });

  it("the band of a material comes from its own two averages", () => {
    // PLA: 100 g in Jan..Mar, 400 g in Apr..Jun: the last three average 400, the last six 250
    const rising = ["01", "02", "03"]
      .map((m) => g("PLA", `2026-${m}`, 100))
      .concat(["04", "05", "06"].map((m) => g("PLA", `2026-${m}`, 400)));
    const f = forecastByMaterial(rising, NOW, price);
    expect(f.materials[0]?.forecast.band).toEqual({ low: 250, high: 400 });
    const t = f.totals;
    expect(t.find((x) => x.key === "low")?.gramsPerMonth).toBe(250);
    expect(t.find((x) => x.key === "cautious")?.gramsPerMonth).toBe(400);
  });
});
