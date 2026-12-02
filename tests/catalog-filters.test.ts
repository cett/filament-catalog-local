import { describe, expect, it } from "vitest";
import { catalogFacets, filterCatalog, isLowStock, type CatalogFilters, type CatalogRow } from "@/server/catalog";

// Rows built by hand: the filter and the sort work on plain data, so no database is needed.
function row(over: Record<string, unknown> = {}, spools: Record<string, unknown>[] = [], extra: Partial<CatalogRow> = {}): CatalogRow {
  const profile = {
    id: 1,
    manufacturer: "Alpha",
    brand: "AlphaBrand",
    productName: "Basic",
    colorName: "Red",
    colorCode: "R1",
    colorDescription: "bright red",
    materialFamily: "PLA",
    effect: "",
    finish: "",
    transparency: "",
    diameterMm: 1.75,
    nozzleTempMinC: 200,
    nozzleTempMaxC: 220,
    bedTempMinC: 50,
    bedTempMaxC: 60,
    dryingTempC: 45,
    chamberTempMinC: null,
    chamberTempMaxC: null,
    enclosure: false,
    abrasive: false,
    isDemo: false,
    updatedAt: "2026-01-10",
    ...over,
  };
  const sp = spools.map((s, i) => ({
    id: i + 1,
    status: "sealed",
    location: "shelf",
    storageMethod: "box",
    purchasedAt: null,
    stockG: 500,
    ...s,
  }));
  const counts = { sealed: 0, open: 0, empty: 0, discarded: 0 } as Record<string, number>;
  for (const s of sp) counts[s.status as string]++;
  return {
    profile,
    spools: sp,
    counts,
    lastPurchasedAt:
      sp
        .map((s) => s.purchasedAt as string | null)
        .filter(Boolean)
        .sort()
        .pop() ?? null,
    sellers: ["Shop A"],
    stockG: sp.reduce((a, s) => a + (s.stockG as number), 0),
    ...extra,
  } as unknown as CatalogRow;
}

const basic = row({ id: 1, manufacturer: "Alpha", productName: "Basic" }, [{ status: "sealed", purchasedAt: "2026-02-01" }]);
const pet = row(
  {
    id: 2,
    manufacturer: "Beta",
    brand: "",
    productName: "Tough",
    colorName: "Blue",
    colorCode: "B2",
    colorDescription: "",
    materialFamily: "PETG",
    effect: "silk",
    diameterMm: 2.85,
    nozzleTempMinC: 230,
    nozzleTempMaxC: 250,
    bedTempMinC: 70,
    bedTempMaxC: 80,
    dryingTempC: 65,
    abrasive: true,
    chamberTempMinC: 45,
    chamberTempMaxC: 55,
  },
  [{ status: "open", stockG: 100, location: "drawer", storageMethod: "bag", purchasedAt: "2025-12-01" }],
);
const empty = row(
  {
    id: 3,
    manufacturer: "Gamma",
    brand: "",
    productName: "Old",
    colorName: "Green",
    materialFamily: "ABS",
    isDemo: true,
    dryingTempC: null,
    bedTempMinC: null,
    bedTempMaxC: null,
  },
  [{ status: "empty", stockG: 0 }],
);
const none = row({ id: 4, manufacturer: "Delta", brand: "", productName: "Ghost", colorName: "Black", materialFamily: "PLA" }, []);
const ALL = [basic, pet, empty, none];

function run(f: CatalogFilters): number[] {
  return filterCatalog(ALL, f).map((r) => r.profile.id);
}

describe("filterCatalog: the attribute filters", () => {
  it("matches the manufacturer or the brand, case-blind", () => {
    expect(run({ manufacturer: "alpha" })).toEqual([1]);
    expect(run({ manufacturer: "alphabrand" })).toEqual([1]);
  });

  it("matches the family exactly, the colour text, and the effect text", () => {
    expect(run({ family: "PETG" })).toEqual([2]);
    expect(run({ color: "blu" })).toEqual([2]);
    expect(run({ effect: "silk" })).toEqual([2]);
  });

  it("a filter number typed with the decimal comma counts as the same number, and one that is no number does not filter", () => {
    expect(run({ diameter: "2,85" })).toEqual(run({ diameter: "2.85" }));
    expect(run({ diameter: "2,85" })).toEqual([2]);
    expect(run({ diameter: "abc" })).toEqual(run({}));
  });

  it("keeps a profile whose diameter is within a hundredth of the requested one", () => {
    expect(run({ diameter: "2.85" })).toEqual([2]);
    expect(run({ diameter: "2.851" })).toEqual([2]);
    expect(run({ diameter: "3" })).toEqual([]);
  });

  it("filters by the status of the spools", () => {
    expect(run({ status: "none" })).toEqual([4]);
    expect(run({ status: "sealed" })).toEqual([1]);
    expect(run({ status: "open" })).toEqual([2]);
    expect(run({ status: "empty" })).toEqual([3]);
    expect(run({ status: "discarded" })).toEqual([]);
    expect(run({ status: "instock" })).toEqual([1, 2]);
    expect(run({ status: "low" })).toEqual([2]);
  });

  it("filters by seller, location and the purchase date range", () => {
    expect(run({ seller: "shop" })).toEqual([1, 2, 3, 4]);
    expect(run({ seller: "other" })).toEqual([]);
    expect(run({ location: "drawer" })).toEqual([2]);
    expect(run({ from: "2026-01-01" })).toEqual([1]);
    expect(run({ to: "2025-12-31" })).toEqual([2]);
  });

  it("filters by the nozzle range, the bed and dryer ceilings", () => {
    expect(run({ nozzleMin: "210" })).toEqual([1, 3, 4]);
    expect(run({ nozzleMin: "240" })).toEqual([2]);
    expect(run({ bedMax: "60" })).toEqual([1, 4]);
    expect(run({ dryMax: "50" })).toEqual([1, 4]);
    expect(run({ dryMax: "70" })).toEqual([1, 2, 4]);
  });

  it("filters by chamber and abrasive, and hides demo profiles", () => {
    expect(run({ chamber: "yes" })).toEqual([2]);
    expect(run({ chamber: "no" })).toEqual([1, 3, 4]);
    expect(run({ abrasive: "yes" })).toEqual([2]);
    expect(run({ abrasive: "no" })).toEqual([1, 3, 4]);
    expect(run({ demo: "hide" })).toEqual([1, 2, 4]);
  });

  it("applies no filter when none is set", () => {
    expect(run({})).toEqual([1, 2, 3, 4]);
  });
});

describe("filterCatalog: the sort orders", () => {
  const order = (sort: string) => filterCatalog(ALL, { sort }).map((r) => r.profile.id);

  it("sorts by name, material and colour (Hungarian collation)", () => {
    expect(order("name")).toEqual([1, 2, 4, 3]); // Alpha Basic, Beta Tough, Delta Ghost, Gamma Old
    expect(order("material")).toEqual([3, 2, 1, 4]); // ABS, PETG, then PLA by product name
    expect(order("color")).toEqual([4, 2, 3, 1]); // Black, Blue, Green, Red
  });

  it("sorts by the lowest nozzle temperature, the purchase date and the stock, descending or ascending", () => {
    expect(order("nozzle")).toEqual([1, 3, 4, 2]); // 200 °C rows keep their order, then 230 °C
    expect(order("purchased")).toEqual([1, 2, 3, 4]); // the newest purchase first, spools without one last
    expect(order("stock_desc")).toEqual([1, 2, 3, 4]);
    expect(order("stock_asc")).toEqual([3, 4, 2, 1]);
  });

  it("falls back to the newest update when no sort is given", () => {
    expect(filterCatalog(ALL, {}).map((r) => r.profile.id)).toEqual([1, 2, 3, 4]);
    expect(order("updated")).toEqual([1, 2, 3, 4]);
  });
});

describe("catalogFacets and isLowStock", () => {
  it("lists the unique values of each facet, sorted", () => {
    const f = catalogFacets(ALL);
    expect(f.families).toEqual(["ABS", "PETG", "PLA"]);
    expect(f.manufacturers).toContain("Alpha");
    expect(f.diameters).toEqual([1.75, 2.85]);
    expect(f.sellers).toEqual(["Shop A"]);
    expect(f.locations).toContain("shelf");
  });

  it("calls an open spool low when its stock is at or under the threshold, and nothing else", () => {
    expect(isLowStock({ status: "open", stockG: 1 } as never)).toBe(true);
    expect(isLowStock({ status: "open", stockG: null } as never)).toBe(false);
    expect(isLowStock({ status: "sealed", stockG: 1 } as never)).toBe(false);
  });
});
