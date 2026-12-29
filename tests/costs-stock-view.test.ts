import { describe, expect, it } from "vitest";
import { buildForecastView, buildStockView, PRICE_LINES, roundSig, scopeRows } from "@/server/costs/stock-view";
import type { StockRow } from "@/server/stats/stock-value";

// The stock and forecast sections' view: the scope of the page (demo and material), the join of the tables and the rounding.
// Pure: the running month and the low-stock limit are arguments. Complete months are Sep..Nov 2026 for the running month 2026-12.

const NOW = "2026-12";
const LOW = 200;
let no = 0;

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

const g = (materialFamily: string, month: string, grams: number) => ({ materialFamily, month, grams });
const steady = (family: string, grams: number) => [g(family, "2026-09", grams), g(family, "2026-10", grams), g(family, "2026-11", grams)];

describe("the scope of the sections", () => {
  it("a material filter does not turn a demo spool into real stock", () => {
    // real PLA exists, the only PETG is a demo spool: filtering on PETG must show nothing, not the demo spool
    const rows = [spool(), spool({ materialFamily: "PETG", profileId: 2, isDemo: true })];
    expect(scopeRows(rows, "PETG")).toEqual([]);
    const v = buildStockView(rows, [], "HUF", NOW, LOW, "PETG");
    expect(v.hasSpools).toBe(false);
    expect(v.stock.activeSpools).toBe(0);
  });

  it("with only demo spools the demo spools are the data", () => {
    const rows = [spool({ isDemo: true })];
    expect(scopeRows(rows, "")).toHaveLength(1);
    expect(buildStockView(rows, [], "HUF", NOW, LOW, "").stock.activeSpools).toBe(1);
  });

  it("the demo spools left out are counted over the whole shelf, also when a material is filtered", () => {
    const rows = [spool(), spool({ isDemo: true }), spool({ isDemo: true, materialFamily: "PETG", profileId: 2 })];
    expect(buildStockView(rows, [], "HUF", NOW, LOW, "").excludedDemoSpools).toBe(2);
    expect(buildStockView(rows, [], "HUF", NOW, LOW, "PLA").excludedDemoSpools).toBe(2);
  });

  it("the material filter cuts the spools and the use alike", () => {
    const rows = [spool(), spool({ materialFamily: "PETG", profileId: 2 })];
    const use = [...steady("PLA", 300), ...steady("PETG", 100)];
    const v = buildStockView(rows, use, "HUF", NOW, LOW, "PETG");
    expect(v.lines.map((l) => l.materialFamily)).toEqual(["PETG"]);
    expect(v.total.rhythmGPerMonth).toBe(100);
    const fc = buildForecastView(rows, use, "HUF", NOW, "PETG");
    expect(fc.forecast.materials.map((m) => m.materialFamily)).toEqual(["PETG"]);
  });
});

describe("the stock table", () => {
  it("joins the value and the supply of each material, and the total row is the whole shelf", () => {
    const rows = [spool(), spool(), spool({ materialFamily: "PETG", profileId: 2, price: 8000 })];
    const v = buildStockView(rows, [...steady("PLA", 300), ...steady("PETG", 100)], "HUF", NOW, LOW, "");
    const pla = v.lines.find((l) => l.materialFamily === "PLA")!;
    expect(pla.spools).toBe(2);
    expect(pla.grams).toBe(2000);
    expect(pla.value).toBe(12000);
    expect(pla.supply.months).toBeCloseTo(2000 / 300, 9);
    expect(v.stock.value).toBe(20000);
    expect(v.total.stockG).toBe(3000);
    // the pooled pace is the sum of the paces
    expect(v.total.rhythmGPerMonth).toBe(400);
  });

  it("a material whose spools are all unweighed has no grams: a dash (null), not 0 g", () => {
    const v = buildStockView([spool({ stockG: null, stockBasis: "unknown" })], [], "HUF", NOW, LOW, "");
    expect(v.lines[0]?.grams).toBeNull();
    expect(v.lines[0]?.unknownStockSpools).toBe(1);
  });

  it("a material with some unweighed spools keeps the known grams and counts the rest", () => {
    const v = buildStockView([spool(), spool({ stockG: null, stockBasis: "unknown" })], [], "HUF", NOW, LOW, "");
    expect(v.lines[0]?.grams).toBe(1000);
    expect(v.lines[0]?.unknownStockSpools).toBe(1);
  });

  it("a material with no priced spool has no value: null (a dash), not 0", () => {
    const v = buildStockView([spool({ price: null })], [], "HUF", NOW, LOW, "");
    expect(v.lines[0]?.value).toBeNull();
    expect(v.lines[0]?.grams).toBe(1000);
  });

  it("a priced spool that is empty on the scale is a known zero: the value of its material is 0, not a dash", () => {
    const v = buildStockView(
      [spool({ status: "open", stockG: 0, stockBasis: "measured", remainingG: 0, remainingOrigin: "measured" })],
      [],
      "HUF",
      NOW,
      LOW,
      "",
    );
    expect(v.lines[0]?.value).toBe(0);
    expect(v.lines[0]?.grams).toBe(0);
  });

  it("a spool bought in another currency is not in the value of its material", () => {
    const v = buildStockView([spool({ currency: "EUR" })], [], "HUF", NOW, LOW, "");
    expect(v.lines[0]?.value).toBeNull();
    expect(v.stock.otherCurrencySpools).toBe(1);
  });
});

describe("the price table", () => {
  it("lists at most the first lines, the most spools first, and counts the rest", () => {
    const rows: StockRow[] = [];
    for (let i = 1; i <= PRICE_LINES + 5; i += 1) rows.push(spool({ profileId: i, profileLabel: `Brand ${String(i).padStart(2, "0")}` }));
    // profile 25 has two spools: it goes first
    rows.push(spool({ profileId: PRICE_LINES + 5, profileLabel: `Brand ${PRICE_LINES + 5}` }));
    const v = buildStockView(rows, [], "HUF", NOW, LOW, "");
    expect(v.prices.lines).toHaveLength(PRICE_LINES);
    expect(v.prices.hidden).toBe(5);
    expect(v.prices.lines[0]?.profileId).toBe(PRICE_LINES + 5);
    expect(v.prices.lines[0]?.spools).toBe(2);
  });

  it("a short list hides nothing", () => {
    const v = buildStockView([spool(), spool({ profileId: 2, profileLabel: "Brand B" })], [], "HUF", NOW, LOW, "");
    expect(v.prices.hidden).toBe(0);
    expect(v.prices.lines).toHaveLength(2);
  });
});

describe("the forecast view", () => {
  it("the grams of the running month are shown apart, and are not in the forecast", () => {
    const use = [...steady("PLA", 300), g("PLA", "2026-12", 120), g("PLA", "2026-12", 30)];
    const v = buildForecastView([spool()], use, "HUF", NOW, "");
    expect(v.runningGrams).toBe(150);
    expect(v.runningMonth).toBe("2026-12");
    // the pace is the three complete months, 300 a month, whatever the running month holds
    expect(v.forecast.totals.find((t) => t.key === "expected")?.gramsPerMonth).toBe(300);
  });

  it("the replacement price rests on the purchases and stays with its basis", () => {
    const v = buildForecastView([spool({ price: 5000, purchaseId: 7 })], steady("PLA", 300), "HUF", NOW, "");
    expect(v.replacement.get("PLA")?.perG).toBeCloseTo(5, 9);
    expect(v.replacement.get("PLA")?.purchases).toBe(1);
    expect(v.forecast.materials[0]?.replacementPerG).toBeCloseTo(5, 9);
  });

  it("a material with no purchase has no replacement price: its cost is unknown, not 0", () => {
    const v = buildForecastView([spool({ price: null })], steady("PLA", 300), "HUF", NOW, "");
    expect(v.forecast.materialsWithoutPrice).toEqual(["PLA"]);
    expect(v.forecast.totals[0]?.totalCost).toBeNull();
  });

  it("the materials that have a price cost at least this much while another has none: the low scenario, summed", () => {
    const rows = [spool({ price: 5000 }), spool({ materialFamily: "PETG", profileId: 2, price: null })];
    const v = buildForecastView(rows, [...steady("PLA", 300), ...steady("PETG", 200)], "HUF", NOW, "");
    // PLA alone: 300 g a month for three months at 5 per g
    expect(v.pricedFloor).toBeCloseTo(4500, 9);
    // with a band (the last six months average 200, the last three 300) the floor is the LOW end: 200 g x 3 months x 5 per g
    const banded = [
      g("PLA", "2026-06", 100),
      g("PLA", "2026-07", 100),
      g("PLA", "2026-08", 100),
      ...steady("PLA", 300),
      ...steady("PETG", 200),
    ];
    expect(buildForecastView(rows, banded, "HUF", NOW, "").pricedFloor).toBeCloseTo(3000, 9);
    // every material priced: the total is known, so there is no floor; none priced: nothing to add up
    expect(buildForecastView([spool({ price: 5000 })], steady("PLA", 300), "HUF", NOW, "").pricedFloor).toBeNull();
    expect(buildForecastView([spool({ price: null })], steady("PLA", 300), "HUF", NOW, "").pricedFloor).toBeNull();
  });

  it("with less than three complete months there is no forecast", () => {
    const v = buildForecastView([spool()], [g("PLA", "2026-10", 300), g("PLA", "2026-11", 300)], "HUF", NOW, "");
    expect(v.forecast.enough).toBe(false);
  });
});

describe("rounding for display", () => {
  it("keeps two significant digits: a forecast is not shown with a false precision", () => {
    expect(roundSig(12345)).toBe(12000);
    expect(roundSig(1250)).toBe(1300);
    expect(roundSig(987)).toBe(990);
    expect(roundSig(99.6)).toBe(100);
    expect(roundSig(7.46)).toBe(7.5);
  });

  it("zero, a negative figure and a non-finite one are handled", () => {
    expect(roundSig(0)).toBe(0);
    expect(roundSig(-12345)).toBe(-12000);
    expect(roundSig(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(roundSig(Number.NaN))).toBe(true);
  });

  it("the number of digits is a parameter", () => {
    expect(roundSig(12345, 3)).toBe(12300);
    expect(roundSig(12345, 1)).toBe(10000);
  });
});
