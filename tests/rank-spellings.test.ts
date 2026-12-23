import { describe, expect, it } from "vitest";
import { rankSpellings } from "@/lib/rank-spellings";

// The shared ranking of the spellings (the profile value lists and the purchase seller and location lists use it): pure, no
// database. The rows are what a GROUP BY hands over: one row per stored spelling, with its number of rows.
const ROW = (value: string | null, n: number) => ({ value, n });

describe("rankSpellings: one suggestion per folded value", () => {
  it("shows the most used spelling of a family, and the family counts once", () => {
    const out = rankSpellings([ROW("Prusa", 1), ROW("prusa ", 1), ROW("PRUSA", 2)], 10);
    expect(out).toEqual(["PRUSA"]);
  });

  it("rows whose spelling differs only at the ends count together for that spelling", () => {
    // The GROUP BY sees "Foo" and "Foo " as two stored spellings (2 and 1 rows). Trimmed they are one spelling with 3 rows,
    // which beats "FOO" with 2 rows; counted apart, "FOO" (2) would win over "Foo" (2 or 1).
    const rows = [ROW("Foo", 2), ROW("Foo ", 1), ROW("FOO", 2)];
    expect(rankSpellings(rows, 10)).toEqual(["Foo"]);
    // the answer does not depend on the order of the rows
    expect(rankSpellings([...rows].reverse(), 10)).toEqual(["Foo"]);
    expect(rankSpellings([ROW("FOO", 2), ROW(" Foo", 1), ROW("Foo", 2)], 10)).toEqual(["Foo"]);
  });

  it("the total of a family is the sum of its spellings, so it can outrank a single spelling", () => {
    // Gamma: 2 + 1 = 3 rows, Delta: 2 rows
    const out = rankSpellings([ROW("Delta", 2), ROW("gamma", 1), ROW("Gamma", 2)], 10);
    expect(out).toEqual(["Gamma", "Delta"]);
  });

  it("a tie between spellings with the same count goes to the code-point first one, whatever the row order", () => {
    // "T" (U+0054) is before "t" (U+0074): the upper-case spelling wins both times
    expect(rankSpellings([ROW("TieX Shop", 1), ROW("tiex shop", 1)], 10)).toEqual(["TieX Shop"]);
    expect(rankSpellings([ROW("tiex shop", 1), ROW("TieX Shop", 1)], 10)).toEqual(["TieX Shop"]);
  });

  it("a tie between two families with the same total goes to the Hungarian alphabetical order", () => {
    // Hungarian collation puts the letter "cs" after "c", so "Cukor" comes first; code-point order would put "Csokolade" first
    expect(rankSpellings([ROW("Csokolade", 1), ROW("Cukor", 1)], 10)).toEqual(["Cukor", "Csokolade"]);
  });

  it("orders by the total, most used first", () => {
    expect(rankSpellings([ROW("Beta", 1), ROW("Alfa", 3), ROW("Gamma", 2)], 10)).toEqual(["Alfa", "Gamma", "Beta"]);
  });
});

describe("rankSpellings: what is left out", () => {
  it("null, empty and whitespace-only values are left out", () => {
    expect(rankSpellings([ROW(null, 5), ROW("", 4), ROW("   ", 3), ROW("Real", 1)], 10)).toEqual(["Real"]);
  });

  it("no rows give an empty list", () => {
    expect(rankSpellings([], 10)).toEqual([]);
  });

  it("the text is returned unchanged apart from the trimmed ends", () => {
    expect(rankSpellings([ROW('  Shop "A" <b>&amp;  ', 1)], 10)).toEqual(['Shop "A" <b>&amp;']);
  });
});

describe("rankSpellings: the cap", () => {
  it("keeps the first `limit` suggestions after the ordering", () => {
    const rows = [ROW("one", 1), ROW("two", 2), ROW("three", 3), ROW("four", 4), ROW("five", 5)];
    expect(rankSpellings(rows, 3)).toEqual(["five", "four", "three"]);
  });

  it("a list longer than the limit is cut to exactly the limit", () => {
    // 205 distinct values, value k used by k rows: the 200 kept are the 200 most used
    const rows = Array.from({ length: 205 }, (_, i) => ROW(`value ${String(i + 1).padStart(3, "0")}`, i + 1));
    const out = rankSpellings(rows, 200);
    expect(out).toHaveLength(200);
    expect(out[0]).toBe("value 205");
    expect(out).toContain("value 006");
    expect(out).not.toContain("value 005");
  });

  it("a limit above the number of values keeps them all", () => {
    expect(rankSpellings([ROW("a", 1), ROW("b", 1)], 200)).toHaveLength(2);
  });
});
