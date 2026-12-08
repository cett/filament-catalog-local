import { describe, expect, it } from "vitest";
import { catalogFacets, filterCatalog, type CatalogFilters, type CatalogRow } from "@/server/catalog";

// The structured markers filter on exact stored values, not on free text. Rows are built by hand: the filter works on plain data.
// An unset marker (null, or absent on an older row) must never match a marker filter, so "translucent: no" means "known not
// translucent", not "not known to be translucent".
function row(id: number, markers: Record<string, unknown>): CatalogRow {
  return {
    profile: {
      id,
      manufacturer: `Maker${id}`,
      brand: "",
      productName: `Product ${id}`,
      materialFamily: id === 4 ? "PETG" : "PLA",
      colorName: "Red",
      isDemo: false,
      updatedAt: "2026-01-10",
      ...markers,
    },
    spools: [],
    counts: { sealed: 0, open: 0, empty: 0, discarded: 0 },
    lastPurchasedAt: null,
    sellers: [],
    stockG: 0,
  } as unknown as CatalogRow;
}

const a = row(1, { finishKind: "matte", pattern: null, translucent: true, glow: false, tags: "fast,silk" });
const b = row(2, { finishKind: "glossy", pattern: "marble", translucent: false, glow: true, tags: "fast" });
const c = row(3, { finishKind: null, pattern: null, translucent: null, glow: null, tags: null }); // nothing set
const d = row(4, { finishKind: "matte", pattern: "sparkle", translucent: null, glow: null, tags: "matte-look,silk" });
const old = row(5, {}); // an older row: the new keys are absent altogether
const ALL = [a, b, c, d, old];
const run = (f: CatalogFilters) => filterCatalog(ALL, f).map((r) => r.profile.id);

describe("filterCatalog: finish kind and pattern", () => {
  it("matches the stored value exactly", () => {
    expect(run({ finishKind: "matte" })).toEqual([1, 4]);
    expect(run({ finishKind: "glossy" })).toEqual([2]);
    expect(run({ pattern: "marble" })).toEqual([2]);
    expect(run({ pattern: "sparkle" })).toEqual([4]);
  });

  it("a profile without the marker never matches, an older row without the key included", () => {
    expect(run({ finishKind: "matte" })).not.toContain(3);
    expect(run({ finishKind: "matte" })).not.toContain(5);
    expect(run({ pattern: "marble" })).not.toContain(1);
  });

  it("an empty filter value filters nothing; a value no profile has finds nothing (not everything)", () => {
    expect(run({ finishKind: "", pattern: "" })).toEqual([1, 2, 3, 4, 5]);
    expect(run({ finishKind: "bogus" })).toEqual([]);
    expect(run({ pattern: "stripes" })).toEqual([]);
  });

  it("is case-sensitive like the other select filters: the form posts the stored value", () => {
    expect(run({ finishKind: "MATTE" })).toEqual([]);
  });
});

describe("filterCatalog: translucent and glow (tri-state)", () => {
  it("yes matches only a stored true, no only a stored false", () => {
    expect(run({ translucent: "yes" })).toEqual([1]);
    expect(run({ translucent: "no" })).toEqual([2]);
    expect(run({ glow: "yes" })).toEqual([2]);
    expect(run({ glow: "no" })).toEqual([1]);
  });

  it("an unset marker is matched by neither yes nor no", () => {
    for (const v of ["yes", "no"]) {
      expect(run({ translucent: v })).not.toContain(3);
      expect(run({ translucent: v })).not.toContain(4);
      expect(run({ glow: v })).not.toContain(5);
    }
  });

  it("any other value (the empty 'any' option, a typo in the URL) filters nothing, as the abrasive filter does", () => {
    expect(run({ translucent: "" })).toEqual([1, 2, 3, 4, 5]);
    expect(run({ glow: "maybe" })).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("filterCatalog: tags", () => {
  it("one tag matches the profiles that carry it, as a whole tag", () => {
    expect(run({ tags: "silk" })).toEqual([1, 4]);
    expect(run({ tags: "fast" })).toEqual([1, 2]);
  });

  it("is not a substring match: a part of a tag finds nothing", () => {
    expect(run({ tags: "sil" })).toEqual([]);
    expect(run({ tags: "matte" })).toEqual([]); // 'matte-look' is another tag
  });

  it("the typed case and spaces do not matter (stored tags are lower case)", () => {
    expect(run({ tags: " SILK " })).toEqual([1, 4]);
  });

  it("several tags separated by commas must ALL be on the profile", () => {
    expect(run({ tags: "silk,fast" })).toEqual([1]);
    expect(run({ tags: "fast, silk" })).toEqual([1]);
    expect(run({ tags: "fast,matte-look" })).toEqual([]);
  });

  it("empty parts are dropped: a lone comma or empty value filters nothing", () => {
    expect(run({ tags: "" })).toEqual([1, 2, 3, 4, 5]);
    expect(run({ tags: " , " })).toEqual([1, 2, 3, 4, 5]);
    expect(run({ tags: "silk,," })).toEqual([1, 4]);
  });

  it("a profile with no tags (null, or an older row) never matches a tag filter", () => {
    expect(run({ tags: "silk" })).not.toContain(3);
    expect(run({ tags: "silk" })).not.toContain(5);
  });
});

describe("filterCatalog: the markers combine with each other and with the older filters (AND)", () => {
  it("finish, translucency and tag together narrow to the one profile that has all three", () => {
    expect(run({ finishKind: "matte", translucent: "yes", tags: "silk" })).toEqual([1]);
    expect(run({ finishKind: "matte", translucent: "no", tags: "silk" })).toEqual([]);
  });

  it("with the family filter", () => {
    expect(run({ finishKind: "matte", family: "PETG" })).toEqual([4]);
    expect(run({ tags: "silk", family: "PLA" })).toEqual([1]);
  });
});

describe("catalogFacets: the offered values of the marker filters", () => {
  it("lists only values some profile carries, unique and sorted; tags are split from the stored list", () => {
    const f = catalogFacets(ALL);
    expect(f.finishKinds).toEqual(["glossy", "matte"]);
    expect(f.patterns).toEqual(["marble", "sparkle"]);
    expect(f.tags).toEqual(["fast", "matte-look", "silk"]);
  });

  it("are empty lists when no profile has the markers (nothing to choose from)", () => {
    const f = catalogFacets([c, old]);
    expect(f.finishKinds).toEqual([]);
    expect(f.patterns).toEqual([]);
    expect(f.tags).toEqual([]);
  });
});
