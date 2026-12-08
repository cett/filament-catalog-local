// Search over the validated catalogue (src/server/catalogdb/search.ts): pure, no network. Cells use small hand-made lists (the
// expected order is written out) and the real 235-entry sample.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_INDEX, MIN_QUERY_LENGTH, PAGE_SIZE, buildIndex, findById, searchCatalog } from "@/server/catalogdb/search";
import { norm } from "@/lib/normalize";
import { validateCatalog, type CatalogEntry } from "@/server/catalogdb/validate";

/** A validated entry from a few raw keys (the rest null), through the real validator so the shape is the real one. */
function entry(over: Record<string, unknown>): CatalogEntry {
  const r = validateCatalog([
    { id: "x", manufacturer: "Maker", name: "Red", material: "PLA", weight: 1000, ...over },
    { id: "pad-1" },
    { id: "pad-2" },
  ]);
  if (!r.ok) throw new Error("fixture entry rejected");
  return r.entries[0];
}
const ids = (r: { items: CatalogEntry[] }) => r.items.map((e) => e.id);

describe("constants", () => {
  it("a query needs 3 characters, a page holds 20", () => {
    expect(MIN_QUERY_LENGTH).toBe(3);
    expect(PAGE_SIZE).toBe(20);
  });
});

describe("the query", () => {
  const list = buildIndex([
    entry({ id: "a", manufacturer: "Prusament", name: "Galaxy Black", material: "PETG" }),
    entry({ id: "b", manufacturer: "Prusament", name: "Jet Black", material: "PLA" }),
    entry({ id: "c", manufacturer: "Šedá Műhely", name: "Fényes Piros", material: "PLA+" }),
    entry({ id: "d", manufacturer: "Polymaker", name: "PolyLite Black", material: "ABS" }),
  ]);

  it.each(["", " ", "a", "ab", "  ab  ", "--", "é", "a-", "+"])("%j is too short: nothing is searched", (q) => {
    expect(searchCatalog(list, { query: q })).toEqual({ tooShort: true, total: 0, page: 1, pages: 0, items: [] });
  });

  it("three characters are searched (the border)", () => {
    const r = searchCatalog(list, { query: "bla" });
    expect(r.tooShort).toBe(false);
    expect(ids(r)).toEqual(["d", "a", "b"]);
  });

  it("a query of two short words that add up to three characters is searched", () => {
    expect(searchCatalog(list, { query: "a b" }).tooShort).toBe(false);
  });

  it("every word must match, in any order, as a part of a word (AND)", () => {
    expect(ids(searchCatalog(list, { query: "black prus" }))).toEqual(["a", "b"]);
    expect(ids(searchCatalog(list, { query: "prus black" }))).toEqual(["a", "b"]);
    expect(ids(searchCatalog(list, { query: "black petg" }))).toEqual(["a"]);
    expect(ids(searchCatalog(list, { query: "black xyz" }))).toEqual([]);
  });

  it("matches the manufacturer, the name and the material, and no other field", () => {
    const only = buildIndex([entry({ id: "q", manufacturer: "Maker", name: "Red", material: "PLA", color_hex: "AABBCC", density: 1.24 })]);
    expect(searchCatalog(only, { query: "maker" }).total).toBe(1);
    expect(searchCatalog(only, { query: "red" }).total).toBe(1);
    expect(searchCatalog(only, { query: "pla" }).total).toBe(1);
    expect(searchCatalog(only, { query: "aabbcc" }).total).toBe(0);
    expect(searchCatalog(only, { query: "1.24" }).total).toBe(0);
  });

  it("is blind to case and accents, in the query and in the data", () => {
    expect(ids(searchCatalog(list, { query: "SEDA MUHELY" }))).toEqual(["c"]);
    expect(ids(searchCatalog(list, { query: "šedá műhely" }))).toEqual(["c"]);
    expect(ids(searchCatalog(list, { query: "fenyes" }))).toEqual(["c"]);
    expect(ids(searchCatalog(list, { query: "FÉNYES" }))).toEqual(["c"]);
  });

  it("keeps the plus of PLA+ (it tells PLA from PLA+)", () => {
    expect(ids(searchCatalog(list, { query: "pla+" }))).toEqual(["c"]);
    expect(ids(searchCatalog(list, { query: "pla" }))).toEqual(["b", "c"]);
  });

  it("punctuation in the query does not matter", () => {
    expect(ids(searchCatalog(list, { query: "  prusament ,, black!! " }))).toEqual(["a", "b"]);
  });

  it("an entry with no text at all is never found", () => {
    const blank = buildIndex([entry({ id: "n", manufacturer: null, name: null, material: null })]);
    expect(searchCatalog(blank, { query: "null" }).total).toBe(0);
    expect(blank.entries).toHaveLength(1);
  });

  it("an empty index finds nothing", () => {
    expect(searchCatalog(EMPTY_INDEX, { query: "black" })).toEqual({ tooShort: false, total: 0, page: 1, pages: 0, items: [] });
  });
});

describe("the filters", () => {
  const list = buildIndex([
    entry({ id: "p1", manufacturer: "Prusament", name: "Black", material: "PETG" }),
    entry({ id: "p2", manufacturer: "Prusament", name: "Black", material: "PLA" }),
    entry({ id: "q1", manufacturer: "Polymaker", name: "Black", material: "PLA" }),
    entry({ id: "q2", manufacturer: "Polymaker", name: "Black", material: "ABS" }),
  ]);

  it("the manufacturer narrows the result (whole name, accent and case blind)", () => {
    expect(ids(searchCatalog(list, { query: "black", manufacturer: "Prusament" }))).toEqual(["p1", "p2"]);
    expect(ids(searchCatalog(list, { query: "black", manufacturer: "PRUSAMENT" }))).toEqual(["p1", "p2"]);
    expect(ids(searchCatalog(list, { query: "black", manufacturer: "prus" }))).toEqual([]);
    expect(ids(searchCatalog(list, { query: "black", manufacturer: "Nobody" }))).toEqual([]);
  });

  it("the family narrows the result by the app's own family rule; an unknown family matches nothing", () => {
    expect(ids(searchCatalog(list, { query: "black", family: "PLA" }))).toEqual(["q1", "p2"]);
    expect(ids(searchCatalog(list, { query: "black", family: "PETG" }))).toEqual(["p1"]);
    expect(ids(searchCatalog(list, { query: "black", family: "Nonsense" }))).toEqual([]);
  });

  it("both filters together", () => {
    expect(ids(searchCatalog(list, { query: "black", manufacturer: "Polymaker", family: "PLA" }))).toEqual(["q1"]);
  });

  it("empty or null filters mean no filter", () => {
    expect(searchCatalog(list, { query: "black", manufacturer: "", family: null }).total).toBe(4);
    expect(searchCatalog(list, { query: "black", manufacturer: null }).total).toBe(4);
  });

  it("a filter does not replace the query: a short query is still too short", () => {
    expect(searchCatalog(list, { query: "", manufacturer: "Prusament" }).tooShort).toBe(true);
  });

  it("the chooser lists: manufacturers once each (in result order), families that occur (in the app's order)", () => {
    expect(list.manufacturers).toEqual(["Polymaker", "Prusament"]);
    expect(list.families).toEqual(["PLA", "PETG", "ABS"]);
  });

  it("the same manufacturer written two ways is one chooser entry", () => {
    const two = buildIndex([entry({ id: "a", manufacturer: "Šedá" }), entry({ id: "b", manufacturer: "SEDA" })]);
    expect(two.manufacturers).toHaveLength(1);
  });
});

describe("the order", () => {
  it("manufacturer, name, material, weight, id; independent of the order in the file", () => {
    const rows = [
      entry({ id: "z9", manufacturer: "B", name: "N", material: "PLA", weight: 1000 }),
      entry({ id: "a1", manufacturer: "B", name: "N", material: "PLA", weight: 1000 }),
      entry({ id: "w", manufacturer: "B", name: "N", material: "PLA", weight: 500 }),
      entry({ id: "m", manufacturer: "B", name: "N", material: "ABS", weight: 5000 }),
      entry({ id: "n", manufacturer: "B", name: "A", material: "PLA", weight: 5000 }),
      entry({ id: "o", manufacturer: "A", name: "Z", material: "PLA", weight: 5000 }),
      entry({ id: "nw", manufacturer: "B", name: "N", material: "PLA", weight: null }),
    ];
    const expected = ["o", "n", "m", "w", "a1", "z9", "nw"];
    expect(ids({ items: buildIndex(rows).entries as CatalogEntry[] })).toEqual(expected);
    expect(ids({ items: buildIndex([...rows].reverse()).entries as CatalogEntry[] })).toEqual(expected);
  });

  it("is blind to case and accents like the search (Å sorts with A)", () => {
    const r = buildIndex([
      entry({ id: "1", manufacturer: "b" }),
      entry({ id: "2", manufacturer: "Ä" }),
      entry({ id: "3", manufacturer: "A" }),
    ]);
    expect(r.entries.map((e) => e.id)).toEqual(["2", "3", "1"]);
  });

  it("two identical searches give the identical list", () => {
    const real = buildIndex(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "spoolmandb-filaments.sample.json"), "utf8")),
    );
    expect(ids(searchCatalog(real, { query: "pla" }))).toEqual(ids(searchCatalog(real, { query: "pla" })));
  });
});

describe("paging", () => {
  const many = buildIndex(
    Array.from({ length: 45 }, (_, i) =>
      entry({ id: `e${String(i).padStart(2, "0")}`, manufacturer: "Maker", name: `Item ${String(i).padStart(2, "0")}` }),
    ),
  );

  it("20 to a page: 45 results are 3 pages of 20, 20 and 5, in order", () => {
    const p1 = searchCatalog(many, { query: "maker" });
    expect([p1.total, p1.page, p1.pages, p1.items.length]).toEqual([45, 1, 3, 20]);
    const p2 = searchCatalog(many, { query: "maker", page: 2 });
    const p3 = searchCatalog(many, { query: "maker", page: 3 });
    expect([p2.page, p2.items.length, p3.page, p3.items.length]).toEqual([2, 20, 3, 5]);
    expect([...ids(p1), ...ids(p2), ...ids(p3)]).toEqual(many.entries.map((e) => e.id));
  });

  it("exactly 20 results are one page, 21 are two", () => {
    const twenty = buildIndex(many.entries.slice(0, 20));
    expect(searchCatalog(twenty, { query: "maker" })).toMatchObject({ pages: 1, total: 20 });
    expect(searchCatalog(buildIndex(many.entries.slice(0, 21)), { query: "maker" })).toMatchObject({ pages: 2, total: 21 });
    expect(searchCatalog(buildIndex(many.entries.slice(0, 21)), { query: "maker", page: 2 }).items).toHaveLength(1);
  });

  it.each([[0], [-3], [Number.NaN], [Number.POSITIVE_INFINITY], [1.9]])("page %j is read as page 1", (page) => {
    const r = searchCatalog(many, { query: "maker", page });
    expect(r.page).toBe(1);
    expect(r.items).toHaveLength(20);
  });

  it("a page past the end is the last page", () => {
    const r = searchCatalog(many, { query: "maker", page: 99 });
    expect([r.page, r.items.length]).toEqual([3, 5]);
  });

  it("no result: page 1, no pages, no items", () => {
    expect(searchCatalog(many, { query: "zzzz", page: 7 })).toEqual({ tooShort: false, total: 0, page: 1, pages: 0, items: [] });
  });
});

describe("findById", () => {
  const list = buildIndex([entry({ id: "keep-me" }), entry({ id: "bambulab_pa_supportforpa/pet_500_175_n" })]);
  it("finds an entry by its catalogue id, also one with punctuation", () => {
    expect(findById(list, "keep-me")?.id).toBe("keep-me");
    expect(findById(list, "bambulab_pa_supportforpa/pet_500_175_n")).not.toBeNull();
  });
  it("an id that is not there (a list that changed since the search) is null", () => {
    expect(findById(list, "gone")).toBeNull();
    expect(findById(list, "")).toBeNull();
    expect(findById(list, "KEEP-ME")).toBeNull();
    expect(findById(EMPTY_INDEX, "keep-me")).toBeNull();
  });
});

describe("on the real sample", () => {
  const real = buildIndex(
    JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "spoolmandb-filaments.sample.json"), "utf8")),
  );
  it("indexes all 235, finds every entry by its own manufacturer and name, and by its id", () => {
    expect(real.entries).toHaveLength(235);
    for (const e of real.entries) {
      expect(findById(real, e.id)).toBe(e);
      const q = `${e.manufacturer ?? ""} ${e.name ?? ""}`;
      if (norm(q).length >= 3) expect(searchCatalog(real, { query: q, page: 1 }).total, e.id).toBeGreaterThanOrEqual(1);
    }
  });
  it("the chooser holds each manufacturer once", () => {
    expect(new Set(real.manufacturers).size).toBe(real.manufacturers.length);
    expect(real.manufacturers.length).toBeGreaterThan(5);
    expect(real.families.length).toBeGreaterThan(2);
  });
});
