import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { createLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { createBag, openBag } from "@/server/stock/spool-bags";
import { moveSpools, type SpoolMoveItem } from "@/server/stock/spool-move";
import { allMoves, freshDb, movesOf, place, removeDbs, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// Bags: a vacuum bag is a storage place of kind vacbag. Making one, opening one and a new bag inside a batch move are each one
// transaction, and each writes its history rows through the batch move.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

function rig() {
  const shelf = place("Shelf");
  const printer = place("Printer", null, "printer");
  const unit = place("Unit", printer, "ams");
  const one = place("1", unit, "slot");
  const pid = createProfile(profile());
  const spool = (location: string | null, status: "sealed" | "open" | "empty" | "discarded" = "open") =>
    addSpool(pid, { ...noSpool, status, location });
  return { shelf, printer, unit, one, spool };
}

const bagRows = () =>
  getDb()
    .query.locations.findMany()
    .sync()
    .filter((l) => l.kind === "vacbag");

const snapshot = () => ({
  spools: getDb().query.spools.findMany().sync(),
  moves: allMoves(),
  locations: getDb().query.locations.findMany().sync(),
  audits: getDb().query.auditEvents.findMany().sync(),
});

/** The write is refused with `key` and leaves the database as it was. */
function refusedCreate(key: string, spoolCodes: string[], parentId?: number | null) {
  const before = snapshot();
  expect(() => createBag({ spoolCodes, parentId })).toThrow(expect.objectContaining({ key }));
  expect(snapshot()).toEqual(before);
}

describe("making a bag", () => {
  it("puts the spools into a new bag under the place of the first spool, one history row each", () => {
    const { shelf, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code, b.code] });
    expect(bagRows()).toEqual([expect.objectContaining({ id: made.locationId, kind: "vacbag", parentId: shelf, name: "Bag 0001" })]);
    expect(made.spoolIds).toEqual([a.id, b.id]);
    expect(whereIs(a.id)).toEqual({ locationId: made.locationId, location: "Shelf / Bag 0001" });
    expect(movesOf(a.id).at(-1)).toMatchObject({ fromLocationId: shelf, toLocationId: made.locationId, reason: "move" });
    expect(movesOf(b.id)).toHaveLength(2);
  });

  it("gives a spool in a slot its home place as the parent, and a spool in a bag that bag's parent", () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    moveSpools({ moves: [{ spoolCode: a.code, toLocationId: one }] });
    const fromSlot = createBag({ spoolCodes: [a.code] });
    expect(bagRows().find((l) => l.id === fromSlot.locationId)?.parentId).toBe(shelf);

    // a spool in "Pack" (under the shelf) gives the shelf, not the bag it is in
    const inBag = spool("Shelf");
    const pack = createBag({ spoolCodes: [inBag.code], parentId: shelf, name: "Pack" });
    const next = createBag({ spoolCodes: [inBag.code] });
    expect(next.locationId).not.toBe(pack.locationId);
    expect(bagRows().find((l) => l.id === next.locationId)?.parentId).toBe(shelf);
  });

  it("goes to the top level when the parent is null, and to the top level when the spool has no place", () => {
    const { spool } = rig();
    const a = spool("Shelf");
    const b = spool(null);
    const top = createBag({ spoolCodes: [a.code], parentId: null });
    expect(bagRows().find((l) => l.id === top.locationId)?.parentId).toBeNull();
    const none = createBag({ spoolCodes: [b.code] });
    expect(bagRows().find((l) => l.id === none.locationId)?.parentId).toBeNull();
  });

  it("gives the next free default name under the same parent", () => {
    const { shelf, spool } = rig();
    createBag({ spoolCodes: [spool("Shelf").code], parentId: shelf });
    createBag({ spoolCodes: [spool("Shelf").code], parentId: shelf });
    expect(bagRows().map((l) => l.name)).toEqual(["Bag 0001", "Bag 0002"]);
  });

  it("refuses a spool that is empty or discarded, or named twice, and writes nothing", () => {
    const { spool } = rig();
    const empty = spool("Shelf", "empty");
    const discarded = spool("Shelf", "discarded");
    const good = spool("Shelf");
    refusedCreate("location.error.bagSpoolState", [empty.code]);
    refusedCreate("location.error.bagSpoolState", [good.code, discarded.code]);
    refusedCreate("location.error.bagSpoolTwice", [good.code, good.code]);
  });

  it("refuses an unknown spool code, and a parent that does not exist", () => {
    const { spool } = rig();
    const a = spool("Shelf");
    expect(() => createBag({ spoolCodes: ["NO-SUCH-CODE"] })).toThrow(
      expect.objectContaining({ key: expect.stringMatching(/^stock\.error\.spoolCodeNotFound/) }),
    );
    expect(() => createBag({ spoolCodes: [a.code], parentId: 999_999 })).toThrow(
      expect.objectContaining({ key: "location.error.notFound" }),
    );
  });
});

describe("opening a bag", () => {
  it("moves its spools to the bag's parent and removes the bag with its place", () => {
    const { shelf, spool } = rig();
    const a = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code], parentId: shelf });
    const opened = openBag(made.locationId);
    expect(opened.spoolIds).toEqual([a.id]);
    expect(whereIs(a.id)).toEqual({ locationId: shelf, location: "Shelf" });
    expect(bagRows()).toEqual([]);
    // the bag is gone by now, so its id is cleared from the row (the foreign key); the path text stays
    expect(movesOf(a.id).at(-1)).toMatchObject({
      fromLocationId: null,
      fromPath: "Shelf / Bag 0001",
      toLocationId: shelf,
      reason: "move",
    });
  });

  it("leaves the spools with no place when the bag is at the top level", () => {
    const { spool } = rig();
    const a = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code], parentId: null });
    openBag(made.locationId);
    expect(whereIs(a.id)).toEqual({ locationId: null, location: null });
  });

  it("refuses a bag with places in it, and a place that is not a bag, and writes nothing", () => {
    const { shelf, spool } = rig();
    const a = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code], parentId: shelf });
    createLocation({ name: "Inner", kind: "other", parentId: made.locationId });
    const before = snapshot();
    expect(() => openBag(made.locationId)).toThrow(expect.objectContaining({ key: "location.error.bagHasChildren" }));
    expect(() => openBag(shelf)).toThrow(expect.objectContaining({ key: "location.error.bagNotBag" }));
    expect(snapshot()).toEqual(before);
  });

  it("leaves a spool whose home was the removed bag with no home, so it cannot be pushed back", () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const c = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code], parentId: shelf });
    moveSpools({ moves: [{ spoolCode: a.code, toLocationId: one }] });
    openBag(made.locationId);
    // a's latest history row that is not a slot names the bag, which is gone: the search ends with no home
    expect(() => moveSpools({ moves: [{ spoolCode: c.code, toLocationId: one }] })).toThrow(
      expect.objectContaining({ key: "location.error.noHome" }),
    );
  });
});

describe("a new bag inside a batch move", () => {
  it("makes a bag for each item that asks for one, under its to_location_id", () => {
    const { shelf, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const res = moveSpools({
      moves: [
        { spoolCode: a.code, toLocationId: shelf, newBag: true },
        { spoolCode: b.code, toLocationId: null, newBag: true },
      ],
    });
    expect(res.spoolIds).toEqual([a.id, b.id]);
    const [bagA, bagB] = bagRows();
    expect(whereIs(a.id).locationId).toBe(bagA!.id);
    expect(bagA!.parentId).toBe(shelf);
    expect(whereIs(b.id).locationId).toBe(bagB!.id);
    expect(bagB!.parentId).toBeNull();
    expect(movesOf(a.id)).toHaveLength(2);
    expect(movesOf(b.id)).toHaveLength(2);
  });

  it("makes no bag when another item of the same batch is refused", () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const empty = spool("Shelf", "empty");
    const moves: SpoolMoveItem[] = [
      { spoolCode: a.code, toLocationId: shelf, newBag: true },
      { spoolCode: empty.code, toLocationId: one },
    ];
    const before = snapshot();
    expect(() => moveSpools({ moves })).toThrow(expect.objectContaining({ key: "location.error.slotTakesNoEmpty" }));
    expect(snapshot()).toEqual(before);
  });

  it("refuses an empty spool going into a new bag, and a spool named twice when it goes into one", () => {
    const { shelf, spool } = rig();
    const empty = spool("Shelf", "empty");
    const a = spool("Shelf");
    expect(() => moveSpools({ moves: [{ spoolCode: empty.code, toLocationId: shelf, newBag: true }] })).toThrow(
      expect.objectContaining({ key: "location.error.bagSpoolState" }),
    );
    expect(() =>
      moveSpools({
        moves: [
          { spoolCode: a.code, toLocationId: shelf, newBag: true },
          { spoolCode: a.code, toLocationId: shelf },
        ],
      }),
    ).toThrow(expect.objectContaining({ key: "location.error.bagSpoolTwice" }));
    expect(bagRows()).toEqual([]);
  });

  it("writes no history row for a spool that is already where the batch puts it", () => {
    const { shelf, spool } = rig();
    const a = spool("Shelf");
    const made = createBag({ spoolCodes: [a.code], parentId: shelf });
    const rows = movesOf(a.id).length;
    moveSpools({ moves: [{ spoolCode: a.code, toLocationId: made.locationId }] });
    expect(movesOf(a.id)).toHaveLength(rows);
  });
});
