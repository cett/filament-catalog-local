import { describe, expect, it } from "vitest";
import type { CompareRow } from "@/components/compare-view";
import { visibleCompareRows } from "@/lib/compare-rows";

const cell = (text: string) => ({ text, estimate: false, origin: null });
const row = (key: string, values: Record<number, string | null>, over: Partial<CompareRow> = {}): CompareRow => ({
  key,
  label: key,
  unit: "",
  group: "group",
  values: Object.fromEntries(Object.entries(values).map(([id, v]) => [Number(id), v === null ? null : cell(v)])),
  ...over,
});

// ids 1 and 2 are the compared materials; the rows are what the compare page builds for them
const ROWS = [
  row("same", { 1: "PLA", 2: "PLA" }),
  row("differs", { 1: "1.75", 2: "2.85" }),
  row("one-sided", { 1: "matte", 2: null }),
  row("nothing", { 1: null, 2: null }),
];
const NO_FILTER = { rowQ: "", onlyDiff: false, hideEmpty: false };
const keys = (rows: CompareRow[]) => rows.map((r) => r.key);

describe("visibleCompareRows: the rows of the comparison that stay visible", () => {
  it("no filter shows every row, the empty one too", () => {
    expect(keys(visibleCompareRows(ROWS, [1, 2], NO_FILTER))).toEqual(["same", "differs", "one-sided", "nothing"]);
  });

  it("hide empty drops only the row nobody has a value for", () => {
    expect(keys(visibleCompareRows(ROWS, [1, 2], { ...NO_FILTER, hideEmpty: true }))).toEqual(["same", "differs", "one-sided"]);
  });

  it("differences only, with two materials: equal rows go, differing rows stay, and a value on one side only is a difference", () => {
    expect(keys(visibleCompareRows(ROWS, [1, 2], { ...NO_FILTER, onlyDiff: true }))).toEqual(["differs", "one-sided"]);
  });

  it("differences only, with ONE material: nothing can differ, so the filter does not apply and the rows stay", () => {
    const one = visibleCompareRows(ROWS, [1], { ...NO_FILTER, onlyDiff: true, hideEmpty: true });
    // the rows this material has a value for; the row it has none for is dropped by hide empty, not by the differences filter
    expect(keys(one)).toEqual(["same", "differs", "one-sided"]);
  });

  it("differences only with one material and hide empty off keeps every row, as with no filter", () => {
    expect(keys(visibleCompareRows(ROWS, [1], { ...NO_FILTER, onlyDiff: true }))).toEqual(keys(visibleCompareRows(ROWS, [1], NO_FILTER)));
  });

  it("with three materials a row is equal only when all three read the same", () => {
    const rows = [row("all", { 1: "a", 2: "a", 3: "a" }), row("last-differs", { 1: "a", 2: "a", 3: "b" })];
    expect(keys(visibleCompareRows(rows, [1, 2, 3], { ...NO_FILTER, onlyDiff: true }))).toEqual(["last-differs"]);
  });

  it("the row search finds a word in the label, the unit, the group or a value, folded for case and accents", () => {
    const rows = [
      row("a", { 1: "x" }, { label: "Szakítószilárdság", unit: "MPa" }),
      row("b", { 1: "Fényes" }, { label: "Felület" }),
      row("c", { 1: "y" }, { group: "Kémia" }),
    ];
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "szakitoszilardsag" }))).toEqual(["a"]);
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "mpa" }))).toEqual(["a"]);
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "fenyes" }))).toEqual(["b"]);
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "kemia" }))).toEqual(["c"]);
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "felulet fenyes" }))).toEqual(["b"]); // every word must be found
    expect(keys(visibleCompareRows(rows, [1], { ...NO_FILTER, rowQ: "nothing like it" }))).toEqual([]);
  });

  it("the row search and differences only work together, and with one material the search alone decides", () => {
    expect(keys(visibleCompareRows(ROWS, [1, 2], { rowQ: "1.75", onlyDiff: true, hideEmpty: true }))).toEqual(["differs"]);
    expect(keys(visibleCompareRows(ROWS, [1], { rowQ: "pla", onlyDiff: true, hideEmpty: true }))).toEqual(["same"]);
  });
});
