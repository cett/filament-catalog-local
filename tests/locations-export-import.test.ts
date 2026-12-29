import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createLocation, listLocations, moveLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { exportJson, importJsonExport } from "@/server/export";
import { searchProfileIds } from "@/server/search";
import { setSetting } from "@/server/settings";
import { addSpool, createPurchase } from "@/server/stock";
import { allMoves, freshDb, place, removeDbs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

type Exported = ReturnType<typeof exportJson>;
const file = () => JSON.parse(JSON.stringify(exportJson())) as Exported;
/** A new database holding only what the file brings. */
const restore = (data: unknown) => {
  freshDb();
  setSetting("language", "en");
  return importJsonExport(data);
};

/** The places, the links and the history with every file ref replaced by the code of the place it means. */
function shape(data: Exported) {
  const codeOf = new Map((data.locations ?? []).map((l) => [l.ref, l.code]));
  const code = (ref: number | null | undefined) => (ref == null ? null : codeOf.get(ref));
  return {
    locations: (data.locations ?? [])
      .map((l) => ({ ...l, ref: undefined, parent_ref: undefined, parent: code(l.parent_ref) }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    spools: data.spools.map((s) => ({
      code: s.code,
      location: s.location,
      place: code((s as { location_ref?: number }).location_ref),
      moves: (s as { moves?: { from_ref: number | null; to_ref: number | null }[] }).moves?.map(({ from_ref: from, to_ref: to, ...m }) => ({
        ...m,
        from: code(from),
        to: code(to),
      })),
    })),
  };
}

function build() {
  const printer = getDb().insert(schema.printerProfiles).values({ name: "Printer A" }).returning().get();
  const dryer = getDb().insert(schema.dryerProfiles).values({ name: "Dryer A" }).returning().get();
  const room = place("Room", null, "room");
  const unit = createLocation({ name: "Unit", kind: "ams", parentId: room, printerProfileId: printer.id, sortOrder: 2 }).id;
  place("Slot 1", unit, "slot");
  createLocation({ name: "Dryer", kind: "dryer", dryerProfileId: dryer.id, notes: "by the door" });
  const attic = place("Attic", null, "room");
  const pid = createProfile(profile());
  createPurchase({
    purchasedAt: "2026-05-01",
    seller: "Shop A",
    currency: "HUF",
    location: "Slot 1",
    // one only: a slot takes one spool
    items: [{ profileId: pid, quantity: 1 }],
  } as Parameters<typeof createPurchase>[0]);
  addSpool(pid, { ...noSpool, location: "Unit" });
  addSpool(pid, { ...noSpool, location: "Cellar" });
  // the unit is carried under a place made after it: a parent with a higher ref than its child
  moveLocation(unit, attic);
  return { pid };
}

describe("export and import of storage places", () => {
  it("writes no new key when there is no place and no history", () => {
    addSpool(createProfile(profile()), noSpool);
    const data = file();
    expect(data).not.toHaveProperty("locations");
    expect(data.spools[0]).not.toHaveProperty("location_ref");
    expect(data.spools[0]).not.toHaveProperty("moves");
  });

  it("brings the tree, the codes, the links and the history into an empty database", () => {
    build();
    const data = file();
    expect(data.locations).toHaveLength(5);
    // the equipment profiles do not travel in the file: they are matched by name
    freshDb();
    setSetting("language", "en");
    getDb().insert(schema.printerProfiles).values({ name: "Printer A" }).run();
    getDb().insert(schema.dryerProfiles).values({ name: "Dryer A" }).run();
    const report = importJsonExport(data);
    expect(report.errors).toEqual([]);
    expect(report.spools).toBe(3);
    expect(shape(file())).toEqual(shape(data));
    expect(searchProfileIds("attic")).toHaveLength(1);
  });

  // the round trip above compares two exports, so a name the export leaves out is missing from both: this looks at the binding
  it("keeps the printer and the dryer of a place, matched by name in a database where their ids differ", () => {
    const addPrinter = (name: string, active: boolean) =>
      getDb().insert(schema.printerProfiles).values({ name, active }).returning().get().id;
    const addDryer = (name: string, active: boolean) => getDb().insert(schema.dryerProfiles).values({ name, active }).returning().get().id;
    createLocation({ name: "Unit", kind: "ams", printerProfileId: addPrinter("Printer A", true) });
    createLocation({ name: "Cabinet", kind: "dryer", dryerProfileId: addDryer("Dryer A", true) });
    const data = file();
    expect(Object.fromEntries((data.locations ?? []).map((l) => [l.name, [l.printer, l.dryer]]))).toEqual({
      Unit: ["Printer A", null],
      Cabinet: [null, "Dryer A"],
    });
    // two of each in the new database: the binding cannot come from "the only one there is", and the ids are other than before
    freshDb();
    setSetting("language", "en");
    addPrinter("Printer B", true);
    addDryer("Dryer B", true);
    const printerId = addPrinter("Printer A", false);
    const dryerId = addDryer("Dryer A", false);
    expect(importJsonExport(data).errors).toEqual([]);
    const bound = Object.fromEntries(listLocations().map((l) => [l.name, [l.printerProfileId, l.dryerProfileId]]));
    expect(bound).toEqual({ Unit: [printerId, null], Cabinet: [null, dryerId] });
  });

  it("does not double a place or a history row when the same file comes again", () => {
    build();
    const data = file();
    restore(data);
    const before = { places: listLocations(), moves: allMoves() };
    importJsonExport(data);
    expect({ places: listLocations(), moves: allMoves() }).toEqual(before);
  });

  it("matches a stored place by code, then by parent and name, and changes neither", () => {
    const byCode = createLocation({ name: "Renamed here", kind: "room" });
    place("Garage", null, "room");
    const before = listLocations();
    const report = importJsonExport({
      format: "filament-catalog-export",
      version: 1,
      profiles: [],
      locations: [
        { ref: 1, name: "Old name", kind: "shelf", code: byCode.code },
        { ref: 2, name: " GARAGE ", kind: "box", code: "ZZZZZZZZ" },
      ],
    });
    expect(report.errors).toEqual([]);
    expect(listLocations()).toEqual(before);
  });

  const withSpool = (locations: unknown[], spool: Record<string, unknown>) => ({
    format: "filament-catalog-export",
    version: 1,
    locations,
    profiles: [{ ref: 1, fields: { manufacturer: "MakerA", product_name: "Part", material_family: "PLA" } }],
    spools: [{ code: "FC-0100", profile_ref: 1, status: "sealed", ...spool }],
  });

  it("leaves out a broken place, names it, and keeps its spool's place as a text", () => {
    const report = importJsonExport(
      withSpool(
        [
          { ref: 1, name: "a/b", kind: "room" },
          { ref: 2, parent_ref: 1, name: "Child", kind: "box" },
          { ref: 3, parent_ref: 4, name: "Loop one" },
          { ref: 4, parent_ref: 3, name: "Loop two" },
          { ref: 5, parent_ref: 99, name: "Orphan" },
          { ref: 6, name: "Slot", kind: "slot" },
          { ref: 7, parent_ref: 6, name: "Under a slot" },
          { ref: 8, name: "x".repeat(61) },
          { ref: 9, name: "Kept", kind: "cellar", code: "not a code", printer: "No such printer" },
        ],
        { location_ref: 2, location: "Somewhere / Child" },
      ),
    );
    expect(report.spools).toBe(1);
    const named = report.errors.map((e) => Number(/#(\d+)/.exec(e)![1])).sort();
    expect(named).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect(listLocations().map((l) => [l.name, l.kind, l.printerProfileId])).toEqual([
      ["Kept", "other", null],
      ["Slot", "slot", null],
    ]);
    expect(listLocations()[0].code).not.toBe("not a code");
    const spool = getDb().query.spools.findFirst().sync()!;
    expect([spool.locationId, spool.location]).toEqual([null, "Somewhere / Child"]);
    expect(allMoves()).toEqual([expect.objectContaining({ source: "import", actor: null, toPath: "Somewhere / Child" })]);
  });

  it("links a spool by its ref and takes the path of this database, not the text of the file", () => {
    importJsonExport(withSpool([{ ref: 5, name: "Shelf", kind: "shelf" }], { location_ref: 5, location: "stale text" }));
    const spool = getDb().query.spools.findFirst().sync()!;
    expect(spool.location).toBe("Shelf");
    expect(spool.locationId).toBe(listLocations()[0].id);
  });

  it.each(["", "   "])("restores the blank text %j as it was, without a history row", (location) => {
    importJsonExport(withSpool([], { location }));
    expect(getDb().query.spools.findFirst().sync()).toMatchObject({ location, locationId: null });
    expect(allMoves()).toEqual([]);
    const data = file();
    restore(data);
    expect(file().spools).toEqual(data.spools);
  });

  it("restores an unlinked text with its outer spaces, and the history row names the stored value", () => {
    importJsonExport(withSpool([], { location: "  Cellar  " }));
    expect(getDb().query.spools.findFirst().sync()).toMatchObject({ location: "  Cellar  ", locationId: null });
    expect(allMoves()).toEqual([expect.objectContaining({ source: "import", toPath: "  Cellar  " })]);
    const data = file();
    restore(data);
    expect(file().spools).toEqual(data.spools);
  });

  it("links a spaced text that names a place, and stores the path of the place", () => {
    const shelf = place("Shelf 1", null, "shelf");
    importJsonExport(withSpool([], { location: "  shelf 1 " }));
    expect(getDb().query.spools.findFirst().sync()).toMatchObject({ location: "Shelf 1", locationId: shelf });
  });

  it("defaults an unknown source and reason and drops a ref that names no place", () => {
    importJsonExport(
      withSpool([], {
        location: "Cellar",
        moves: [{ at: "2026-01-01T00:00:00.000Z", to_ref: 42, to_path: "Cellar", source: "robot", reason: "teleport" }],
      }),
    );
    expect(allMoves()).toEqual([expect.objectContaining({ source: "import", reason: "move", toLocationId: null, toPath: "Cellar" })]);
  });

  it("loads an export without any of the new keys", () => {
    place("Shelf 1", null, "shelf");
    const report = importJsonExport(withSpool([], { location: "shelf 1" }));
    expect(report.errors).toEqual([]);
    expect(report.spools).toBe(1);
    const spool = getDb().query.spools.findFirst().sync()!;
    expect(spool.location).toBe("Shelf 1");
    expect(allMoves()).toEqual([expect.objectContaining({ source: "import", reason: "move", toPath: "Shelf 1" })]);
  });
});
