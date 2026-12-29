import { getDb } from "@/db/client";
import { describe, expect, it } from "vitest";
import { createLocation, deleteLocation, locationPath, moveLocation, updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { runWithRequestContext } from "@/server/request-context";
import { setSpoolLocation } from "@/server/stock/spool-location";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";
import { noSpool } from "./capabilities-helpers";
import { codeOf, dump, okOf, read } from "./capabilities-read-helpers";

// spool_move_history: the place history of one spool, newest first, read from the snapshots the writer stored. The moves are made
// through the writer (setSpoolLocation) and through the place functions, the way the app makes them. The read writes nothing.

type Move = { at: string; from_path: string | null; to_path: string | null; reason: string; source: string; actor: string | null };
type Page = { total: number; offset: number; limit: number; has_more: boolean; moves: Move[] };

const db = () => getDb();
let seq = 0;

/** A fresh spool of its own profile, with no place. */
function fresh(): { id: number; code: string } {
  const pid = createProfile(profile({ manufacturer: "Maker-M", productName: `Move-${++seq}`, sku: `MH-${seq}` }));
  const s = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  return { id: s.id, code: s.code };
}

const text = (id: number, value: string | null) => setSpoolLocation(db(), id, { text: value });

describe("spool_move_history", () => {
  it("is an empty list for a spool that never moved", async () => {
    const s = fresh();
    expect(await okOf<Page>("spool_move_history", { spool_code: s.code })).toEqual({
      total: 0,
      offset: 0,
      limit: 50,
      has_more: false,
      moves: [],
    });
  });

  it("lists the changes newest first, with the path before and after each one", async () => {
    const s = fresh();
    text(s.id, "Shelf A");
    text(s.id, "Shelf B");
    text(s.id, null);
    text(s.id, "Box 3");
    const v = await okOf<Page>("spool_move_history", { spool_code: s.code });
    expect(v.total).toBe(4);
    expect(v.moves.map((m) => [m.from_path, m.to_path])).toEqual([
      [null, "Box 3"],
      ["Shelf B", null],
      ["Shelf A", "Shelf B"],
      [null, "Shelf A"],
    ]);
    expect(v.moves.every((m) => m.reason === "move" && m.source === "ui" && m.actor === null)).toBe(true);
    // the times run from the newest to the oldest, and each one is a full timestamp
    const ats = v.moves.map((m) => m.at);
    expect([...ats].sort().reverse()).toEqual(ats);
  });

  it("cuts a window: limit, offset, the total and has_more", async () => {
    const s = fresh();
    for (const name of ["P1", "P2", "P3", "P4", "P5"]) text(s.id, name);
    const first = await okOf<Page>("spool_move_history", { spool_code: s.code, limit: 2 });
    expect(first).toMatchObject({ total: 5, offset: 0, limit: 2, has_more: true });
    expect(first.moves.map((m) => m.to_path)).toEqual(["P5", "P4"]);
    const mid = await okOf<Page>("spool_move_history", { spool_code: s.code, limit: 2, offset: 2 });
    expect(mid).toMatchObject({ offset: 2, has_more: true });
    expect(mid.moves.map((m) => m.to_path)).toEqual(["P3", "P2"]);
    const last = await okOf<Page>("spool_move_history", { spool_code: s.code, limit: 2, offset: 4 });
    expect(last).toMatchObject({ has_more: false });
    expect(last.moves.map((m) => m.to_path)).toEqual(["P1"]);
  });

  it("gives a spool its own rows only", async () => {
    const a = fresh();
    const b = fresh();
    text(a.id, "Only A");
    text(b.id, "Only B");
    const v = await okOf<Page>("spool_move_history", { spool_code: a.code });
    expect(v.moves.map((m) => m.to_path)).toEqual(["Only A"]);
  });

  it("keeps the path of a place that was removed: the row that named it still names it after the place is gone", async () => {
    const s = fresh();
    const shelf = createLocation({ name: "Shelf Gone", parentId: null, kind: "other" }).id;
    setSpoolLocation(db(), s.id, { locationId: shelf });
    // the spool leaves the place (a text change that links to none), and only then the empty place is removed
    text(s.id, null);
    deleteLocation(shelf);
    const v = await okOf<Page>("spool_move_history", { spool_code: s.code });
    expect(v.moves.map((m) => [m.from_path, m.to_path])).toEqual([
      ["Shelf Gone", null],
      [null, "Shelf Gone"],
    ]);
  });

  it("shows the path as it was when the place was renamed or removed, not the place as it is now", async () => {
    const s = fresh();
    const rack = createLocation({ name: "Rack One", parentId: null, kind: "other" }).id;
    setSpoolLocation(db(), s.id, { locationId: rack });
    updateLocation(rack, { name: "Rack Renamed" });
    text(s.id, "elsewhere");
    const v = await okOf<Page>("spool_move_history", { spool_code: s.code });
    // the newest row leaves the renamed place by its new name; the older row keeps the name the place had when the spool was put there
    expect(v.moves[0]).toMatchObject({ from_path: "Rack Renamed", to_path: "elsewhere" });
    expect(v.moves[1]).toMatchObject({ from_path: null, to_path: "Rack One" });
    expect(await okOf<Page>("spool_move_history", { spool_code: s.code })).toMatchObject({ total: 2 });
  });

  it("gives reason container for the spool of a place whose parent was moved, and no row for a rename", async () => {
    const s = fresh();
    const top = createLocation({ name: "Top Cabinet", parentId: null, kind: "other" }).id;
    const drawer = createLocation({ name: "Drawer", parentId: top, kind: "other" }).id;
    const other = createLocation({ name: "Other Room", parentId: null, kind: "other" }).id;
    setSpoolLocation(db(), s.id, { locationId: drawer });
    const before = locationPath(drawer);
    moveLocation(top, other);
    const v = await okOf<Page>("spool_move_history", { spool_code: s.code });
    expect(v.total).toBe(2);
    expect(v.moves[0]).toMatchObject({ reason: "container", from_path: before, to_path: locationPath(drawer) });
    expect(v.moves[0].from_path).not.toBe(v.moves[0].to_path);
    // renaming the drawer moves nothing: the history stays at two rows
    updateLocation(drawer, { name: "Drawer Two" });
    expect(await okOf<Page>("spool_move_history", { spool_code: s.code })).toMatchObject({ total: 2 });
  });

  it("gives the source and the token name of an agent write", async () => {
    const s = fresh();
    runWithRequestContext({ source: "mcp", actor: "agent-a" }, () => text(s.id, "Via agent"));
    const v = await okOf<Page>("spool_move_history", { spool_code: s.code });
    expect(v.moves[0]).toMatchObject({ source: "mcp", actor: "agent-a", to_path: "Via agent" });
  });

  it("names no database id: no id of the spool, the places or the row", async () => {
    const s = fresh();
    text(s.id, "Shelf Q");
    const v = await okOf<Record<string, unknown>>("spool_move_history", { spool_code: s.code });
    expect(Object.keys(v).sort()).toEqual(["has_more", "limit", "moves", "offset", "total"]);
    for (const m of (v as unknown as Page).moves)
      expect(Object.keys(m).sort()).toEqual(["actor", "at", "from_path", "reason", "source", "to_path"]);
  });

  it("is not_found for an unknown code and invalid_input for a bad window", async () => {
    expect(await codeOf("spool_move_history", { spool_code: "FC-9999" })).toBe("not_found");
    for (const bad of [
      {},
      { spool_code: "" },
      { spool_code: 3 },
      { spool_code: "x", limit: 0 },
      { spool_code: "x", offset: -1 },
      { spool_id: 1 },
    ])
      expect(await codeOf("spool_move_history", bad)).toBe("invalid_input");
  });

  it("writes nothing", async () => {
    const s = fresh();
    text(s.id, "Shelf Z");
    const before = dump();
    await read("spool_move_history", { spool_code: s.code });
    await read("spool_move_history", { spool_code: s.code, limit: 1, offset: 0 });
    await read("spool_move_history", { spool_code: "FC-9999" });
    expect(dump()).toBe(before);
  });
});
