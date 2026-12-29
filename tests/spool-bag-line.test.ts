import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { moveLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { bagsOfSpools, moveIntoBag } from "@/server/stock/spool-bags";
import { freshDb, movesOf, place, removeDbs, spoolRow } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The bag line of a spool card: the bag, the time the spool went into it, and the other spools of the bag. Moving the bag itself
// writes container rows for what is in it, and those do not change the time the spool went in.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

let seq = 0;
function spool(status: "sealed" | "open" = "sealed") {
  seq += 1;
  const id = addSpool(createProfile(profile({ sku: `LINE-${seq}` })), { ...noSpool, status, location: null }).id;
  return { id, code: spoolRow(id).code };
}

describe("the bag line of a spool card", () => {
  it("gives the bag and the time the spool went in; the bag's own move does not change that time", () => {
    const shelf = place("Shelf 4");
    const bag = place("Bag E", null, "vacbag");
    const a = spool();
    const b = spool("open");
    moveIntoBag([a.code], bag);
    const carried = movesOf(a.id).find((m) => m.toLocationId === bag)!;
    moveLocation(bag, shelf);
    expect(movesOf(a.id).some((m) => m.reason === "container")).toBe(true);
    const info = bagsOfSpools([a.id, b.id]);
    expect(info.get(a.id)).toMatchObject({ bagId: bag, name: "Bag E", parentId: shelf, since: carried.at, mates: [] });
    expect(info.has(b.id)).toBe(false);
  });

  it("lists the other spools of the bag, by code", () => {
    const bag = place("Bag F", null, "vacbag");
    const a = spool();
    const b = spool("open");
    const c = spool();
    moveIntoBag([a.code, b.code, c.code], bag);
    expect(bagsOfSpools([a.id]).get(a.id)?.mates).toEqual([b.code, c.code].sort());
  });

  it("is empty for a spool that is in no bag", () => {
    const a = spool();
    expect(bagsOfSpools([a.id]).size).toBe(0);
    expect(bagsOfSpools([]).size).toBe(0);
  });
});
