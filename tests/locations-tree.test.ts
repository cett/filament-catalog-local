import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { isLocationCode } from "@/lib/location-path";
import { createLocation, deleteLocation, listLocations, locationPath, moveLocation, updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { searchProfileIds } from "@/server/search";
import { addSpool, deleteSpool } from "@/server/stock";
import { freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

beforeEach(freshDb);
afterAll(removeDbs);

const get = (id: number) => listLocations().find((l) => l.id === id)!;
const audits = () =>
  getDb()
    .select({ action: schema.auditEvents.action, summary: schema.auditEvents.summary })
    .from(schema.auditEvents)
    .where(eq(schema.auditEvents.entity, "location"))
    .orderBy(asc(schema.auditEvents.id))
    .all();
const spoolAt = (location: string, sku = "T-1") => addSpool(createProfile(profile({ sku })), { ...noSpool, location }).id;
const name = (n: number, letter: string) => letter.repeat(n);

describe("creating a place", () => {
  it("stores the cleaned name, its key, a code and writes an audit line", () => {
    const { id, code } = createLocation({ name: "  Dry   Box ", kind: "drybox", notes: "  " });
    expect(get(id)).toMatchObject({ name: "Dry Box", nameKey: "dry box", kind: "drybox", parentId: null, notes: null });
    expect(isLocationCode(code)).toBe(true);
    expect(audits()).toEqual([{ action: "create", summary: expect.stringContaining("Dry Box") }]);
  });

  it("refuses a sibling name whatever its case and spacing, but takes it under another parent", () => {
    const room = place("Room");
    place("Shelf A", room);
    expect(() => place(" shelf   a", room)).toThrow("location.error.nameTaken");
    expect(() => place("ROOM")).toThrow("location.error.nameTaken");
    expect(() => place("Shelf A")).not.toThrow();
  });

  it("keeps accents apart", () => {
    place("Polc");
    expect(() => place("Pölc")).not.toThrow();
  });

  it.each(["", "   ", "a/b", "x".repeat(61)])("refuses the name %j", (bad) => {
    expect(() => place(bad)).toThrow("location.error.name");
    expect(listLocations()).toEqual([]);
  });

  it("refuses an unknown kind, parent and equipment", () => {
    expect(() => createLocation({ name: "A", kind: "cellar" as never })).toThrow("location.error.kind");
    expect(() => place("A", 99)).toThrow("location.error.notFound");
    expect(() => createLocation({ name: "A", kind: "printer", printerProfileId: 99 })).toThrow("location.error.equipmentUnknown");
    expect(() => createLocation({ name: "A", kind: "dryer", dryerProfileId: 99 })).toThrow("location.error.equipmentUnknown");
  });

  it("puts nothing below a slot", () => {
    const slot = place("Slot 1", null, "slot");
    expect(() => place("Inside", slot)).toThrow("location.error.underSlot");
    const other = place("Other");
    expect(() => moveLocation(other, slot)).toThrow("location.error.underSlot");
    const holder = place("Holder");
    place("Inside", holder);
    expect(() => updateLocation(holder, { kind: "slot" })).toThrow("location.error.slotHasChildren");
    expect(get(holder).kind).toBe("other");
  });
});

describe("the 200 character limit of a path", () => {
  // 60 + 3 + 60 + 3 + 60 + 3 + 11 = 200
  const deep = (rootLength: number, leafLength: number) => {
    const a = place(name(rootLength, "a"));
    const b = place(name(60, "b"), a);
    const c = place(name(60, "c"), b);
    return { a, b, c, leaf: () => place(name(leafLength, "d"), c) };
  };

  it("lets a path of 200 be created and refuses 201", () => {
    const ok = deep(60, 11);
    expect(locationPath(ok.leaf())).toHaveLength(200);
    expect(() => place(name(12, "e"), ok.c)).toThrow("location.error.pathTooLong");
  });

  it("refuses a rename that would push a deep descendant past 200", () => {
    const t = deep(59, 12);
    const leaf = t.leaf();
    expect(locationPath(leaf)).toHaveLength(200);
    expect(() => updateLocation(t.a, { name: name(60, "z") })).toThrow("location.error.pathTooLong");
    expect(get(t.a).name).toBe(name(59, "a"));
  });

  it("refuses a move that would push a deep descendant past 200", () => {
    const b = place(name(60, "b"));
    const c = place(name(60, "c"), b);
    place(name(12, "d"), c); // b/c/d = 138
    const long = place(name(60, "x"));
    expect(() => moveLocation(b, long)).toThrow("location.error.pathTooLong");
    expect(get(b).parentId).toBeNull();
    const short = place(name(59, "y"));
    expect(() => moveLocation(b, short)).not.toThrow();
  });
});

describe("moving and renaming", () => {
  it("refuses a move into itself or below itself and leaves the tree as it was", () => {
    const a = place("A");
    const b = place("B", a);
    const c = place("C", b);
    const before = listLocations();
    for (const target of [a, b, c]) expect(() => moveLocation(a, target)).toThrow("location.error.cycle");
    expect(listLocations()).toEqual(before);
  });

  it("refuses a move onto a sibling name", () => {
    const a = place("A");
    place("Box", a);
    const loose = place("box");
    expect(() => moveLocation(loose, a)).toThrow("location.error.nameTaken");
  });

  it("moves a branch of a five level tree: every spool text and the search follow, one container row each", () => {
    const room = place("Workshop", null, "room");
    const rack = place("Rack", room, "rack");
    const shelf = place("Shelf", rack, "shelf");
    const box = place("Box", shelf, "box");
    const bag = place("Bag", box, "vacbag");
    const attic = place("Attic", null, "room");
    const deep = spoolAt("Workshop / Rack / Shelf / Box / Bag", "T-1");
    const high = spoolAt("Workshop / Rack / Shelf", "T-2");
    const outside = spoolAt("Workshop", "T-3");

    expect(moveLocation(rack, attic)).toEqual({ movedSpools: 2 });

    expect(whereIs(deep)).toEqual({ locationId: bag, location: "Attic / Rack / Shelf / Box / Bag" });
    expect(whereIs(high)).toEqual({ locationId: shelf, location: "Attic / Rack / Shelf" });
    expect(whereIs(outside)).toEqual({ locationId: room, location: "Workshop" });
    expect(movesOf(deep)).toHaveLength(2);
    expect(movesOf(deep)[1]).toMatchObject({
      reason: "container",
      source: "ui",
      actor: null,
      fromLocationId: bag,
      toLocationId: bag,
      fromPath: "Workshop / Rack / Shelf / Box / Bag",
      toPath: "Attic / Rack / Shelf / Box / Bag",
    });
    expect(movesOf(outside)).toHaveLength(1);
    expect(searchProfileIds("attic")).toContain(spoolRow(deep).profileId);
    expect(searchProfileIds("attic")).toContain(spoolRow(high).profileId);
    expect(searchProfileIds("attic")).not.toContain(spoolRow(outside).profileId);
    expect(audits().at(-1)).toMatchObject({ action: "move", summary: expect.stringContaining("Attic / Rack") });
  });

  it("writes the new path on a rename without a move row", () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    const spool = spoolAt("Room / Shelf");
    updateLocation(room, { name: "Office" });
    expect(whereIs(spool)).toEqual({ locationId: shelf, location: "Office / Shelf" });
    expect(movesOf(spool)).toHaveLength(1);
    expect(searchProfileIds("office")).toContain(spoolRow(spool).profileId);
  });

  it("writes nothing when the parent or the fields do not change", () => {
    const room = place("Room");
    const shelf = place("Shelf", room, "shelf");
    const spool = spoolAt("Room / Shelf");
    const before = { tree: listLocations(), audits: audits(), moves: movesOf(spool), spool: spoolRow(spool) };
    expect(moveLocation(shelf, room)).toEqual({ movedSpools: 0 });
    updateLocation(shelf, {});
    updateLocation(shelf, { name: " Shelf ", kind: "shelf", notes: "" });
    expect({ tree: listLocations(), audits: audits(), moves: movesOf(spool), spool: spoolRow(spool) }).toEqual(before);
  });

  it("changes the other fields without touching a spool", () => {
    const shelf = place("Shelf");
    updateLocation(shelf, { kind: "shelf", notes: "top one", sortOrder: 3 });
    expect(get(shelf)).toMatchObject({ kind: "shelf", notes: "top one", sortOrder: 3 });
  });
});

describe("removing a place", () => {
  it("only removes an empty one", () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    const spool = spoolAt("Shelf");
    expect(() => deleteLocation(room)).toThrow("location.error.notEmpty");
    expect(() => deleteLocation(shelf)).toThrow("location.error.notEmpty");
    deleteSpool(spool);
    expect(movesOf(spool)).toEqual([]);
    deleteLocation(shelf);
    deleteLocation(room);
    expect(listLocations()).toEqual([]);
    expect(audits().filter((a) => a.action === "delete")).toHaveLength(2);
  });

  it("keeps the history readable after a place is gone", () => {
    place("A");
    const b = place("B");
    const spool = spoolAt("A");
    getDb().update(schema.spools).set({ locationId: null, location: null }).run();
    deleteLocation(listLocations().find((l) => l.name === "A")!.id);
    expect(movesOf(spool)[0]).toMatchObject({ toLocationId: null, toPath: "A" });
    expect(get(b).name).toBe("B");
  });
});
