import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createProfile } from "@/server/profiles";
import { bagNamesOf, bagOpenText, bagParentsOf, createBag } from "@/server/stock/spool-bags";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { freshDb, place, removeDbs } from "./locations-helpers";

// What a new bag starts with on the catalogue page: the place the domain would pick for each spool (its own place, a bag's parent,
// the top level for a spool with no place) and the default name under each parent.

beforeEach(freshDb);
afterAll(removeDbs);

const pid = () => createProfile(profile({ sku: "BAG-DEF" }));

describe("the place a new bag of a spool starts with", () => {
  it("is the spool's own place, the top level for a spool with no place, and the bag's parent for a spool in a bag", () => {
    const room = place("Room", null, "room");
    const shelf = place("Shelf", room, "shelf");
    const p = pid();
    const onShelf = addSpool(p, { ...noSpool, location: "Room / Shelf" });
    const loose = addSpool(p, { ...noSpool, location: null });
    const inBag = addSpool(p, { ...noSpool, location: null });
    createBag({ spoolCodes: [inBag.code], parentId: room });
    const parents = bagParentsOf([onShelf.id, loose.id, inBag.id]);
    expect(parents.get(onShelf.id)).toBe(shelf);
    expect(parents.get(loose.id)).toBeNull();
    expect(parents.get(inBag.id)).toBe(room);
  });

  it("leaves out an id that is not a spool", () => {
    expect(bagParentsOf([987654]).size).toBe(0);
    expect(bagParentsOf([]).size).toBe(0);
  });
});

describe("the default name of a new bag under each place", () => {
  it("is the first free default name among the parent's own children: a parent with a bag in it gets a different name", () => {
    const room = place("Room", null, "room");
    const other = place("Other", null, "room");
    // a bag made under room with the default name: that name is taken among room's children
    const loose = addSpool(pid(), { ...noSpool, location: null });
    createBag({ spoolCodes: [loose.code], parentId: room });
    const names = bagNamesOf([null, room, other]);
    expect(names.get(room)).not.toBe(names.get(other));
    expect(names.get(other)).toBeTruthy();
    // the top level has no child named like the empty parent's default, so it gets the same first name
    expect(names.get(null)).toBe(names.get(other));
  });
});

describe("the confirmation text of opening a bag", () => {
  it("a place that is not a bag promises no removal: it says the opening is refused", () => {
    const room = place("Room", null, "room");
    const text = bagOpenText(room);
    expect(text).toContain("not a bag");
    expect(text).not.toMatch(/removed with its place code|go to /);
  });

  it("a missing place gets the same refusal, not a promise", () => {
    expect(bagOpenText(987654)).not.toMatch(/removed with its place code|go to /);
  });

  it("a real bag names itself, and where its spools go", () => {
    const room = place("Room", null, "room");
    const b = addSpool(pid(), { ...noSpool, location: null });
    const made = createBag({ spoolCodes: [b.code], name: "Bag A", parentId: room });
    const text = bagOpenText(made.locationId);
    expect(text).toContain("is removed");
    expect(text).toContain('"Room"');
  });
});
