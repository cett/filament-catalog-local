import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { placeView } from "@/server/location-view";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { profile } from "./helpers";

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

const put = (pid: number, locationId: number | null, status: (typeof noSpool)["status"] = "sealed") =>
  addSpool(pid, { ...noSpool, status, initialWeightG: 750, location: null, locationId }).code;

describe("what the Locations page shows about a place", () => {
  it("is empty without any place", () => {
    expect(placeView(null, 1)).toMatchObject({ nodes: [], selected: null, chain: [], children: [], spools: [], page: 1, pages: 1 });
    expect(placeView(5, 3)).toMatchObject({ selected: null, from: 0, to: 0 });
  });

  it("selects the first place of the tree without an id and for an unknown one", () => {
    const b = place("B");
    const a = place("A");
    expect(placeView(null, 1).selected?.id).toBe(a);
    expect(placeView(999, 1).selected?.id).toBe(a);
    expect(placeView(b, 1).selected?.id).toBe(b);
  });

  it("gives the way to the place, the places directly in it and the spools of the whole branch", () => {
    const room = place("Room");
    const rack = place("Rack", room);
    const shelf = place("Shelf", rack);
    const box = place("Box", shelf);
    const other = place("Other");
    const pid = createProfile(profile({ colorHex: "#112233" }));
    const here = put(pid, rack);
    const deep = put(pid, box, "open");
    put(pid, room);
    put(pid, other);
    put(pid, null);

    const view = placeView(rack, 1);
    expect(view.chain.map((n) => n.name)).toEqual(["Room"]);
    expect(view.children.map((n) => n.name)).toEqual(["Shelf"]);
    expect(view.spools.map((s) => [s.code, s.below])).toEqual([
      [here, []],
      [deep, ["Shelf", "Box"]],
    ]);
    expect(view.selected).toMatchObject({ spoolsDirect: 1, spoolsTotal: 2 });
    expect(view.spools[0]).toMatchObject({
      initialWeightG: 750,
      stockG: 750,
      stockBasis: "nominal",
      profile: { id: pid, materialFamily: "PLA", colorHex: "#112233", isDemo: false },
    });
  });

  it("counts the used up and thrown out spools of the whole branch, not only of the page shown", () => {
    const room = place("Room");
    const box = place("Box", room);
    const pid = createProfile(profile());
    for (let i = 0; i < 10; i++) put(pid, room);
    put(pid, box, "empty");
    put(pid, box, "discarded");
    put(pid, box, "discarded");
    expect(placeView(room, 1)).toMatchObject({ empty: 1, discarded: 2 });
  });

  it("pages ten spools at a time in code order and keeps the page inside the list", () => {
    const room = place("Room");
    const pid = createProfile(profile());
    const codes = Array.from({ length: 12 }, () => put(pid, room)).sort();

    expect(placeView(room, 1)).toMatchObject({ page: 1, pages: 2, from: 1, to: 10 });
    expect(placeView(room, 1).spools.map((s) => s.code)).toEqual(codes.slice(0, 10));
    const last = placeView(room, 2);
    expect([last.from, last.to, last.spools.map((s) => s.code)]).toEqual([11, 12, codes.slice(10)]);
    expect(placeView(room, 99).page).toBe(2);
    for (const page of [0, -3, Number.NaN, 1.9]) expect(placeView(room, page).page).toBe(1);
  });
});
