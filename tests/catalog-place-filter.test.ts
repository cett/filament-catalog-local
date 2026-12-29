import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadCatalog, spoolsInPlace, type SpoolView } from "@/server/catalog";
import { placeSubtreeIds } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { freshDb, place, removeDbs, spoolRow } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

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

describe("the place kind a spool carries", () => {
  it("is the kind of the place the spool is in, and null when it has no place", () => {
    const bag = place("Bag", null, "vacbag");
    const sku = (s: string) => createProfile(profile({ sku: s }));
    const inBag = addSpool(sku("KIND-1"), { ...noSpool, location: "Bag" });
    const loose = addSpool(sku("KIND-2"), { ...noSpool, location: null });
    const spools = loadCatalog().flatMap((r) => r.spools);
    expect(spoolRow(inBag.id).locationId).toBe(bag);
    expect(spools.find((s) => s.id === inBag.id)?.locationKind).toBe("vacbag");
    expect(spools.find((s) => s.id === loose.id)?.locationKind).toBeNull();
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
