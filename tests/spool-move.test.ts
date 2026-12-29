import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite } from "@/db/client";
import { deleteLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { searchProfileIds } from "@/server/search";
import { setSetting } from "@/server/settings";
import { slotList } from "@/server/slots";
import { addSpool, addSpoolEvent, patchSpool } from "@/server/stock";
import { homeLocationsOf, moveSpools, type SpoolMoveItem } from "@/server/stock/spool-move";
import { allMoves, freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The batch move: slots are judged on what the whole batch leaves behind, and it is written entirely or not at all.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterEach(() => vi.useRealTimers());
afterAll(removeDbs);

function rig() {
  const shelf = place("Shelf");
  const drawer = place("Drawer");
  const printer = place("Printer", null, "printer");
  const unit = place("Unit", printer, "ams");
  const one = place("1", unit, "slot");
  const two = place("2", unit, "slot");
  const external = place("External", printer, "slot");
  const pid = createProfile(profile());
  const spool = (location: string | null, status: "sealed" | "open" | "empty" | "discarded" = "open") =>
    addSpool(pid, { ...noSpool, status, location });
  return { shelf, drawer, printer, unit, one, two, external, pid, spool };
}

const to = (s: { code: string }, toLocationId: number | null): SpoolMoveItem => ({ spoolCode: s.code, toLocationId });
const move = (...moves: SpoolMoveItem[]) => moveSpools({ moves });
const eventsOf = (spoolId: number) =>
  getDb()
    .query.spoolEvents.findMany()
    .sync()
    .filter((e) => e.spoolId === spoolId);
const reasonsOf = (spoolId: number) => movesOf(spoolId).map((m) => m.reason);

const snapshot = () => ({
  spools: getDb().query.spools.findMany().sync(),
  moves: allMoves(),
  events: getDb().query.spoolEvents.findMany().sync(),
  audits: getDb().query.auditEvents.findMany().sync(),
});

/** The batch is refused with `key` and leaves the database as it was. */
function refused(key: string, moves: SpoolMoveItem[], params?: Record<string, unknown>) {
  const before = snapshot();
  expect(() => moveSpools({ moves })).toThrow(expect.objectContaining(params ? { key, params } : { key }));
  expect(snapshot()).toEqual(before);
}

describe("loading a slot", () => {
  it("writes the place, one history row, an audit line and the search index", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    expect(move(to(a, one))).toEqual({ spoolIds: [a.id], displacedIds: [] });
    expect(whereIs(a.id)).toEqual({ locationId: one, location: "Printer / Unit / 1" });
    expect(movesOf(a.id)[1]).toMatchObject({ fromLocationId: shelf, toLocationId: one, reason: "move" });
    expect(
      getDb()
        .query.auditEvents.findMany()
        .sync()
        .map((e) => e.summary),
    ).toContain(`${a.code} moved: Shelf → Printer / Unit / 1`);
    expect(searchProfileIds("printer")).toContain(spoolRow(a.id).profileId);
  });

  it("sends the spool that was inside home", () => {
    const { one, shelf, spool } = rig();
    const old = spool("Shelf");
    move(to(old, one));
    const next = spool("Drawer");
    expect(move(to(next, one))).toEqual({ spoolIds: [next.id], displacedIds: [old.id] });
    expect(whereIs(old.id)).toEqual({ locationId: shelf, location: "Shelf" });
    expect(movesOf(old.id).at(-1)).toMatchObject({ fromLocationId: one, reason: "replaced" });
  });

  it("is refused when the spool inside has nowhere to go back to", () => {
    const { one, spool } = rig();
    // added straight into the slot: it never was anywhere else
    const stuck = spool("Printer / Unit / 1");
    const next = spool("Shelf");
    refused("location.error.noHome", [to(next, one)], { code: stuck.code });
  });

  it.each(["empty", "discarded"] as const)("leaves a spool that is %s without a place", (status) => {
    const { one, spool } = rig();
    const used = spool("Printer / Unit / 1", status);
    const next = spool("Shelf");
    expect(move(to(next, one)).displacedIds).toEqual([used.id]);
    expect(whereIs(used.id)).toEqual({ locationId: null, location: null });
    expect(movesOf(used.id).at(-1)).toMatchObject({ reason: "replaced", toPath: null });
  });

  it("an empty spool named by the batch but left in the slot goes the same way", () => {
    const { one, spool } = rig();
    const used = spool("Printer / Unit / 1", "empty");
    const next = spool("Shelf");
    expect(move(to(used, one), to(next, one)).displacedIds).toEqual([used.id]);
    expect(whereIs(used.id).locationId).toBeNull();
  });

  it.each(["empty", "discarded"] as const)("refuses a spool that is %s", (status) => {
    const { one, spool } = rig();
    const used = spool("Shelf", status);
    refused("location.error.slotTakesNoEmpty", [to(used, one)], { code: used.code });
  });

  it("refuses two spools of one batch in one slot", () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    refused("location.error.slotTwice", [to(a, one), to(b, one)], { codes: `${a.code}, ${b.code}` });
  });

  it("refuses a second spool named beside the one the slot already holds", () => {
    const { one, spool } = rig();
    const a = spool("Printer / Unit / 1");
    const b = spool("Shelf");
    refused("location.error.slotTwice", [to(a, one), to(b, one)]);
  });
});

describe("a batch is atomic", () => {
  it.each([
    ["an unknown spool", "stock.error.spoolCodeNotFound"],
    ["an unknown place", "location.error.notFound"],
  ])("a second move with %s writes nothing of the first", (what, key) => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    const second = what === "an unknown spool" ? { spoolCode: "FC-9999", toLocationId: one } : to(a, 9999);
    const before = snapshot();
    expect(() => move(to(a, one), second)).toThrow(expect.objectContaining({ key: expect.stringContaining(key) }));
    expect(snapshot()).toEqual(before);
  });

  it("two slots trade their spools, and both rows say swap", () => {
    const { one, two, spool } = rig();
    const a = spool("Printer / Unit / 1");
    const b = spool("Printer / Unit / 2");
    expect(move(to(a, two), to(b, one)).displacedIds).toEqual([]);
    expect(whereIs(a.id).locationId).toBe(two);
    expect(whereIs(b.id).locationId).toBe(one);
    expect(reasonsOf(a.id).at(-1)).toBe("swap");
    expect(reasonsOf(b.id).at(-1)).toBe("swap");
  });

  it("taking one out and putting another in is a swap", () => {
    const { one, shelf, drawer, spool } = rig();
    const old = spool("Printer / Unit / 1");
    const next = spool("Drawer");
    move(to(old, shelf), to(next, one));
    expect(reasonsOf(old.id).at(-1)).toBe("swap");
    expect(movesOf(next.id).at(-1)).toMatchObject({ fromLocationId: drawer, reason: "swap" });
  });

  it("a spool may come twice: first where it should return to, then into the slot", () => {
    const { one, shelf, spool } = rig();
    const a = spool(null);
    move(to(a, shelf), to(a, one));
    expect(movesOf(a.id).map((m) => m.toLocationId)).toEqual([shelf, one]);
    expect(homeLocationsOf([a.id]).get(a.id)).toBe(shelf);
  });

  it("a move to where the spool already is writes nothing", () => {
    const { one, spool } = rig();
    const a = spool("Printer / Unit / 1");
    const before = snapshot();
    expect(move(to(a, one))).toEqual({ spoolIds: [a.id], displacedIds: [] });
    expect(snapshot()).toEqual(before);
  });

  it("null takes a spool out, an unlinked text too", () => {
    const { spool } = rig();
    const a = spool("Somewhere else");
    move(to(a, null));
    expect(whereIs(a.id)).toEqual({ locationId: null, location: null });
  });
});

describe("opening a sealed spool in a slot", () => {
  it("records it as opened today through the event list", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0));
    const { one, spool } = rig();
    const a = spool("Shelf", "sealed");
    move(to(a, one));
    expect(spoolRow(a.id)).toMatchObject({ status: "open", openedAt: "2026-05-10" });
    expect(eventsOf(a.id)).toEqual([expect.objectContaining({ type: "status", at: "2026-05-10" })]);
  });

  it("markOpened false leaves it sealed", () => {
    const { one, spool } = rig();
    const a = spool("Shelf", "sealed");
    moveSpools({ moves: [to(a, one)], markOpened: false });
    expect(spoolRow(a.id).status).toBe("sealed");
    expect(eventsOf(a.id)).toEqual([]);
  });

  it("does not open one that goes somewhere else", () => {
    const { drawer, spool } = rig();
    const a = spool("Shelf", "sealed");
    move(to(a, drawer));
    expect(spoolRow(a.id).status).toBe("sealed");
  });

  it("refuses the whole batch when a later dated event stands in the way", () => {
    const { one, spool } = rig();
    const a = spool("Shelf", "sealed");
    addSpoolEvent(a.id, {
      type: "note",
      at: "2999-01-01",
      note: "x",
      remainingG: null,
      usedG: null,
      newStatus: null,
      dryTempC: null,
      dryHours: null,
    });
    refused("location.error.openBackdated", [to(a, one)], { code: a.code });
  });
});

describe("home", () => {
  it("is the latest place that is no slot", () => {
    const { one, two, shelf, spool } = rig();
    const a = spool("Shelf");
    move(to(a, one));
    move(to(a, two));
    expect(homeLocationsOf([a.id]).get(a.id)).toBe(shelf);
  });

  it("skips the rows of a carried container, whatever place they name", () => {
    const { one, shelf, drawer, spool } = rig();
    const a = spool("Shelf");
    move(to(a, one));
    // only a hand-edited or an imported history names another place in such a row: the rule is the reason, not the place
    getSqlite()
      .prepare("INSERT INTO spool_moves (spool_id, to_location_id, to_path, at, source, reason) VALUES (?, ?, ?, ?, ?, ?)")
      .run(a.id, drawer, "Drawer", new Date().toISOString(), "import", "container");
    expect(homeLocationsOf([a.id]).get(a.id)).toBe(shelf);
  });

  it("skips no place, and ends with null at a place that is gone or a text outside the tree", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    move(to(a, null));
    move(to(a, one));
    expect(homeLocationsOf([a.id]).get(a.id)).toBe(shelf);

    const gone = place("Gone");
    const b = spool("Shelf");
    move(to(b, gone));
    move(to(b, null));
    deleteLocation(gone);
    expect(homeLocationsOf([b.id]).get(b.id)).toBeNull();

    const c = spool("Shelf");
    patchSpool(c.id, { location: "Somewhere else" });
    expect(homeLocationsOf([c.id]).get(c.id)).toBeNull();
  });
});

describe("the slot list", () => {
  it("names the printer and the unit, the holder and everyone inside", () => {
    const { one, two, external, unit, printer, shelf, spool } = rig();
    const used = spool("Printer / Unit / 1", "empty");
    const held = spool("Shelf");
    patchSpool(held.id, { location: "Printer / Unit / 1" });
    const slots = slotList();
    expect(slots.map((s) => [s.node.id, s.printer?.id, s.unit?.id ?? null])).toEqual([
      [external, printer, null],
      [one, printer, unit],
      [two, printer, unit],
    ]);
    const first = slots.find((s) => s.node.id === one)!;
    expect(first.holder).toEqual({ spoolId: held.id, homeLocationId: shelf });
    expect(first.occupants.map((o) => o.spoolId)).toEqual([used.id, held.id]);
    expect(slots.find((s) => s.node.id === two)).toMatchObject({ holder: null, occupants: [] });
  });

  it("lists only what is below a place, and refuses an unknown one", () => {
    const { unit, one, two } = rig();
    expect(slotList(unit).map((s) => s.node.id)).toEqual([one, two]);
    expect(slotList(one).map((s) => s.node.id)).toEqual([one]);
    expect(() => slotList(9999)).toThrow("location.error.notFound");
  });
});
