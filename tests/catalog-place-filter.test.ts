import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { spoolsInPlace, type SpoolView } from "@/server/catalog";
import { placeSubtreeIds } from "@/server/locations";
import { freshDb, place, removeDbs } from "./locations-helpers";

beforeEach(freshDb);
afterAll(removeDbs);

// A spool row of the catalog table, with only the fields the place filter reads.
const row = (code: string, locationId: number | null) => ({ s: { code, locationId } as unknown as SpoolView, p: {} });
const codes = (rows: { s: SpoolView }[]) => rows.map((r) => r.s.code);

describe("the place filter of the spool table", () => {
  it("keeps every row when there is no place filter", () => {
    const rows = [row("A", 1), row("B", null)];
    expect(codes(spoolsInPlace(rows, null))).toEqual(["A", "B"]);
  });

  it("keeps the spools of the place and of everything below it, and drops the spools with no place", () => {
    const rows = [row("IN-SELF", 10), row("IN-CHILD", 11), row("OUT-SIBLING", 20), row("NO-PLACE", null)];
    expect(codes(spoolsInPlace(rows, new Set([10, 11])))).toEqual(["IN-SELF", "IN-CHILD"]);
  });

  it("keeps nothing when the subtree holds no spool", () => {
    expect(spoolsInPlace([row("A", 1)], new Set([99]))).toEqual([]);
  });
});

describe("the place id of the filter", () => {
  it("gives the place and its whole subtree", () => {
    const room = place("Room");
    const rack = place("Rack", room);
    const shelf = place("Shelf", rack);
    const other = place("Other");
    const ids = placeSubtreeIds(room);
    expect(ids).toEqual(new Set([room, rack, shelf]));
    expect(ids?.has(other)).toBe(false);
  });

  it("is null for an unknown place and for no place, so the filter then filters nothing", () => {
    place("Only");
    expect(placeSubtreeIds(999)).toBeNull();
    expect(placeSubtreeIds(null)).toBeNull();
  });
});
