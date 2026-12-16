import { describe, expect, it } from "vitest";
import { sliceOf } from "@/lib/paging";
import { filterCatalog, type CatalogRow } from "@/server/catalog";

// Every row of this set ties on every sort key: same colour, maker, stock, purchase and update date, nozzle. Only the profile id
// tells them apart, so a sort that is not total would order them by the input and a paged list would repeat or skip rows.
function tied(id: number): CatalogRow {
  return {
    profile: {
      id,
      manufacturer: "Alpha",
      brand: "",
      productName: "Basic",
      colorName: "Red",
      colorCode: "R1",
      colorDescription: "",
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
    },
    spools: [{ status: "sealed", stockG: 500 }],
    stockG: 500,
    activeCount: 1,
    lastPurchasedAt: "2026-01-05",
    rank: 0,
  } as unknown as CatalogRow;
}

const ROWS = Array.from({ length: 60 }, (_, i) => tied(i + 1));
const KEYS = ["relevance", "updated", "name", "material", "color", "stock_desc", "stock_asc", "purchased", "nozzle"];

describe("the catalog sorters are total: the profile id breaks every tie", () => {
  for (const sort of KEYS) {
    it(`sort ${sort}: the order does not depend on the input order`, () => {
      const forward = filterCatalog(ROWS, { sort }).map((r) => r.profile.id);
      const backward = filterCatalog([...ROWS].reverse(), { sort }).map((r) => r.profile.id);
      expect(backward).toEqual(forward);
    });

    it(`sort ${sort}: six pages of ten give every profile exactly once, in the order of the whole list`, () => {
      const whole = filterCatalog(ROWS, { sort }).map((r) => r.profile.id);
      const paged = [1, 2, 3, 4, 5, 6].flatMap((page) => sliceOf(whole, { page, size: 10 }));
      expect(paged).toEqual(whole);
      expect(new Set(paged).size).toBe(60);
    });
  }
});
