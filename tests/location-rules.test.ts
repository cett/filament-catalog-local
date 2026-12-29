import { describe, expect, it } from "vitest";
import { tFor } from "@/i18n/core";
import { goneList, moveTargets, nameProblem, namesTo, placeHref, placeRefOf, subtreeOf, type PlaceRef } from "@/lib/location-rules";

// What the Locations dialogs tell before the server is asked. The server checks every write again (locations-writers.test.ts).

const at = (id: number, parentId: number | null, name: string, kind: PlaceRef["kind"] = "other"): PlaceRef => ({
  id,
  parentId,
  name,
  kind,
});
const long = (letter: string) => letter.repeat(60);

/** Room(1) / Rack(2) / Shelf(3); Room / Slot(4); Cellar(5) / Rack(6). */
const places = [
  at(1, null, "Room", "room"),
  at(2, 1, "Rack", "rack"),
  at(3, 2, "Shelf", "shelf"),
  at(4, 1, "Slot", "slot"),
  at(5, null, "Cellar", "room"),
  at(6, 5, "Rack", "rack"),
];

describe("the way to a place and what is below it", () => {
  it("names the levels from the top, nothing for the top level and for an unknown id", () => {
    expect(namesTo(places, 3)).toEqual(["Room", "Rack", "Shelf"]);
    expect(namesTo(places, null)).toEqual([]);
    expect(namesTo(places, 99)).toEqual([]);
  });

  it("the subtree holds the place and every level below, not its neighbours", () => {
    expect([...subtreeOf(places, 1)].sort()).toEqual([1, 2, 3, 4]);
    expect([...subtreeOf(places, 3)]).toEqual([3]);
  });
});

describe("why a name cannot be saved", () => {
  it("reports nothing for a free name and for an empty one", () => {
    expect(nameProblem(places, 1, "Drawer", null)).toBeNull();
    expect(nameProblem(places, 1, "   ", null)).toBeNull();
  });

  it.each([
    ["a/b", { kind: "slash" }],
    ["x".repeat(61), { kind: "long" }],
    ["  rACK ", { kind: "taken" }],
  ])("%j", (name, problem) => {
    expect(nameProblem(places, 1, name, null)).toEqual(problem);
  });

  it("a name taken by another parent's child is free, and a place keeps its own name", () => {
    expect(nameProblem(places, 2, "Rack", null)).toBeNull();
    expect(nameProblem(places, 1, "RACK", 2)).toBeNull();
    expect(nameProblem(places, 1, "Slot", 2)).toEqual({ kind: "taken" });
  });

  // three levels of 60 characters and two separators are 186; 11 more and a separator make exactly 200
  const deep = [at(1, null, long("a")), at(2, 1, long("b")), at(3, 2, long("c"))];

  it("takes a path of exactly 200 characters and refuses 201", () => {
    expect(nameProblem(deep, 3, "d".repeat(11), null)).toBeNull();
    expect(nameProblem(deep, 3, "d".repeat(12), null)).toEqual({ kind: "path", length: 201 });
  });

  it("a rename counts the paths of the places below, and names the longest", () => {
    const tree = [...deep, at(4, 3, "d".repeat(11)), at(5, 1, "short")];
    // "a" x 60 -> 59: every path below gets one shorter; 61 is refused as a name anyway, so grow a middle level from a short one
    const short = tree.map((p) => (p.id === 2 ? { ...p, name: "b" } : p));
    expect(nameProblem(short, 1, long("b"), 2)).toBeNull();
    const deeper = short.map((p) => (p.id === 4 ? { ...p, name: "d".repeat(12) } : p));
    expect(nameProblem(deeper, 1, long("b"), 2)).toEqual({
      kind: "subpath",
      path: [long("a"), long("b"), long("c"), "d".repeat(12)].join(" / "),
    });
  });
});

describe("where a place can be moved", () => {
  const blocks = (id: number, list = places) => Object.fromEntries(moveTargets(list, id).map((m) => [m.id ?? "top", m.block]));

  it("says why for each target: here now, itself and below, a slot, a name that is there", () => {
    expect(blocks(2)).toEqual({ top: null, 1: "current", 2: "own", 3: "own", 4: "slot", 5: "taken", 6: null });
  });

  it("a top-level place cannot go to the top level again", () => {
    expect(blocks(5)).toMatchObject({ top: "current", 1: null, 5: "own", 6: "own" });
  });

  it("refuses a target under which some path of the moved branch would pass 200 characters", () => {
    const list = [at(1, null, long("a")), at(2, 1, long("b")), at(3, null, long("c")), at(4, 3, "d".repeat(15))];
    // under 1: 60+3+60+3+15 = 141; under 2 the child path is 60+3+60+3+60+3+15 = 204
    expect(blocks(3, list)).toMatchObject({ 1: null, 2: "path" });
  });

  it("lists the top level first and the depth of each place", () => {
    expect(moveTargets(places, 3).map((m) => [m.name, m.depth])).toEqual([
      [null, 0],
      ["Room", 1],
      ["Rack", 2],
      ["Shelf", 3],
      ["Slot", 2],
      ["Cellar", 1],
      ["Rack", 2],
    ]);
    expect(moveTargets(places, 99)).toEqual([]);
  });
});

describe("the small texts", () => {
  const t = tFor("en");

  it("names the used up and the thrown out spools, and nothing when there is none", () => {
    expect(goneList(t, 0, 0)).toBe("");
    expect(goneList(t, 2, 0)).toBe(t("locations.count.empty", { count: 2 }));
    expect(goneList(t, 1, 3)).toBe(`${t("locations.count.empty", { count: 1 })}, ${t("locations.count.discarded", { count: 3 })}`);
  });

  it("builds the address with the place and the message percent-encoded", () => {
    expect(placeHref({ id: 7, message: "Moved: a / b & c" })).toBe("/locations?id=7&ok=Moved%3A%20a%20%2F%20b%20%26%20c");
    expect(placeHref({ id: null, message: "x" })).toBe("/locations?ok=x");
  });

  it("takes only the four fields of a stored place", () => {
    expect(placeRefOf({ id: 1, parentId: null, name: "A", kind: "box", code: "X" } as never)).toEqual({
      id: 1,
      parentId: null,
      name: "A",
      kind: "box",
    });
  });
});
