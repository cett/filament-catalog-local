import { desc } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { targetOf } from "@/server/capabilities/execute";
import { createProfile } from "@/server/profiles";
import { handleRestRequest } from "@/server/rest/endpoint";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { dump } from "./capabilities-read-helpers";
import { profile } from "./helpers";
import { freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { spoolIdLeaks } from "./spool-id-leaks";

// `spool_move` and `slot_list` over the capability layer: the shapes, the limits and the codes. The rules of a move are the
// domain's (spool-move.test.ts, slot-occupancy.test.ts).

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(() => removeDbs());

type Place = { id: number; name: string; kind: string; path: string };
type Spool = { code: string; status: string; location_id: number | null; home_location_id?: number | null };
type SlotView = { location: Place; printer: Place | null; unit: Place | null; spool: Spool | null; occupants: Spool[] };
type Moved = { spools: Spool[]; displaced: Spool[] };

const run = (name: string, input: unknown = {}, ctx: CapabilityContext = { source: "mcp", actor: "agent-a" }) =>
  execute(getCapability(name)!, input, ctx);
const ok = async <T>(name: string, input: unknown = {}): Promise<T> => {
  const r = await run(name, input);
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
  return r.value as T;
};
/** The code of a refused call, with the proof that not a byte of the database changed. */
const refused = async (input: unknown) => {
  const before = dump();
  const r = await run("spool_move", input);
  if (r.ok) throw new Error(`spool_move was carried out: ${JSON.stringify(r.value)}`);
  expect(dump(), "spool_move wrote something").toBe(before);
  return r.error.code;
};

function rig() {
  const room = place("Room", null, "room");
  const shelf = place("Shelf", room, "shelf");
  const printer = place("Printer", room, "printer");
  const unit = place("Unit", printer, "ams");
  const one = place("1", unit, "slot");
  const two = place("2", unit, "slot");
  const external = place("External", printer, "slot");
  const loose = place("Loose", room, "slot");
  const pid = createProfile(profile());
  const spool = (location: string | null, status: "sealed" | "open" | "empty" = "open") => addSpool(pid, { ...noSpool, status, location });
  return { room, shelf, printer, unit, one, two, external, loose, spool };
}

const item = (s: { code: string }, to: number | null) => ({ spool_code: s.code, to_location_id: to });
const slotsOf = async (input: unknown = {}) => (await ok<{ slots: SlotView[] }>("slot_list", input)).slots;
const slotAt = (slots: SlotView[], id: number) => slots.find((s) => s.location.id === id)!;
const codes = (spools: Spool[]) => spools.map((s) => s.code);
const lastAudit = () => getDb().select().from(schema.auditEvents).orderBy(desc(schema.auditEvents.id)).limit(1).get()!;

describe("spool_move", () => {
  it("answers with the state of the named spools and of the pushed out one", async () => {
    const { shelf, one, spool } = rig();
    const old = spool("Room / Shelf");
    const next = spool(null, "sealed");
    await ok("spool_move", { moves: [item(old, one)] });
    const r = await ok<Moved>("spool_move", { moves: [item(next, one)] });
    expect(r.spools).toMatchObject([{ code: next.code, status: "open", location_id: one }]);
    expect(r.displaced).toMatchObject([{ code: old.code, location_id: shelf }]);
    expect(spoolIdLeaks(r)).toEqual([]);
    expect(movesOf(old.id).at(-1)).toMatchObject({ reason: "replaced", source: "mcp", actor: "agent-a" });
  });

  it("leaves a sealed spool sealed with mark_opened false, and takes null as no place", async () => {
    const { one, spool } = rig();
    const s = spool("Room / Shelf", "sealed");
    await ok("spool_move", { moves: [item(s, one)], mark_opened: false });
    expect(spoolRow(s.id).status).toBe("sealed");
    await ok("spool_move", { moves: [item(s, null)] });
    expect(whereIs(s.id)).toEqual({ locationId: null, location: null });
  });

  it("takes 50 items and refuses 51 and none", async () => {
    const { shelf, spool } = rig();
    const s = spool(null);
    const many = (n: number) => Array.from({ length: n }, (_, i) => item(s, i % 2 === 0 ? shelf : null));
    expect(await refused({ moves: many(51) })).toBe("invalid_input");
    expect(await refused({ moves: [] })).toBe("invalid_input");
    await ok("spool_move", { moves: many(50) });
    expect(movesOf(s.id)).toHaveLength(50);
  });

  it("refuses an unknown field of an item, a missing place, and an id in the place of a code", async () => {
    const { shelf, spool } = rig();
    const s = spool(null);
    expect(await refused({ moves: [{ ...item(s, shelf), mark_opened: false }] })).toBe("invalid_input");
    expect(await refused({ moves: [{ spool_code: s.code }] })).toBe("invalid_input");
    expect(await refused({ moves: [{ spool_id: s.id, to_location_id: shelf }] })).toBe("invalid_input");
  });

  it("answers the domain's refusals as codes and writes nothing", async () => {
    const { one, shelf, spool } = rig();
    const holder = spool(null);
    const other = spool("Room / Shelf");
    await ok("spool_move", { moves: [item(holder, one)] });
    // the holder has no home: it cannot be pushed out
    expect(await refused({ moves: [item(other, one)] })).toBe("rule_violation");
    expect(await refused({ moves: [item(spool(null, "empty"), one)] })).toBe("rule_violation");
    expect(await refused({ moves: [item(other, shelf), item({ code: "FC-9999" }, shelf)] })).toBe("not_found");
    expect(await refused({ moves: [item(other, 9999)] })).toBe("not_found");
  });

  it("writes once for a repeated client_ref, and refuses the reference with other moves", async () => {
    const { one, two, spool } = rig();
    const s = spool("Room / Shelf");
    const ctx = { source: "mcp" as const, actor: "agent-a", tokenId: createApiToken("agent-a").id };
    const input = { moves: [item(s, one)], client_ref: "ref-1" };
    const first = await run("spool_move", input, ctx);
    const after = dump();
    expect(await run("spool_move", input, ctx)).toEqual(first);
    expect(dump()).toBe(after);
    expect(await run("spool_move", { ...input, moves: [item(s, two)] }, ctx)).toMatchObject({
      ok: false,
      error: { code: "client_ref_conflict" },
    });
    expect(dump()).toBe(after);
  });

  it("names the spools of a batch that changed nothing in the log, each once", async () => {
    const { shelf, spool } = rig();
    const a = spool("Room / Shelf");
    const b = spool("Room / Shelf");
    await ok("spool_move", { moves: [item(a, shelf), item(b, shelf), item(a, shelf)] });
    expect(lastAudit()).toMatchObject({ entity: "spool", action: "call", summary: `spool_move ${a.code}, ${b.code}` });
    expect(targetOf({ moves: [null, {}, { spool_code: 7 }] })).toBe("");
  });
});

describe("slot_list", () => {
  it("lists the slots in the order of the tree with their printer, unit and spools", async () => {
    const { printer, unit, one, two, external, loose, shelf, spool } = rig();
    const s = spool("Room / Shelf");
    await ok("spool_move", { moves: [item(s, one)] });
    const slots = await slotsOf();
    expect(slots.map((v) => v.location.id).sort()).toEqual([one, two, external, loose].sort());
    expect(slotAt(slots, one)).toMatchObject({ printer: { id: printer }, unit: { id: unit } });
    expect(slotAt(slots, one).spool).toMatchObject({ code: s.code, location_id: one, home_location_id: shelf });
    expect(codes(slotAt(slots, one).occupants)).toEqual([s.code]);
    expect(slotAt(slots, two)).toMatchObject({ spool: null, occupants: [] });
    // an external holder sits straight on the printer, a loose slot on neither
    expect(slotAt(slots, external)).toMatchObject({ printer: { id: printer }, unit: null });
    expect(slotAt(slots, loose)).toMatchObject({ printer: null, unit: { name: "Room" } });
    expect(spoolIdLeaks({ slots })).toEqual([]);
  });

  it("shows an empty spool left in a slot as an occupant that does not hold it, with no home it never had", async () => {
    const { one, spool } = rig();
    const s = spool(null);
    await ok("spool_move", { moves: [item(s, one)] });
    await ok("spool_event_add", { spool_code: s.code, type: "status", new_status: "empty" });
    const slot = slotAt(await slotsOf(), one);
    expect(slot.spool).toBeNull();
    expect(slot.occupants).toMatchObject([{ code: s.code, status: "empty", home_location_id: null }]);
  });

  it("narrows to a place, refuses an unknown one, and writes nothing", async () => {
    const { printer, unit, one, two, external } = rig();
    const before = dump();
    expect((await slotsOf({ location_id: unit })).map((v) => v.location.id)).toEqual([one, two]);
    expect((await slotsOf({ location_id: two })).map((v) => v.location.id)).toEqual([two]);
    expect((await slotsOf({ location_id: printer })).map((v) => v.location.id).sort()).toEqual([one, two, external].sort());
    expect(await run("slot_list", { location_id: 9999 })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(dump()).toBe(before);
  });
});

describe("over REST", () => {
  const HOST = "127.0.0.1:3210";

  it("spool_move is a POST and slot_list a GET", async () => {
    saveRestEnabled(true);
    const token = createApiToken("agent-b");
    const { one, spool } = rig();
    const s = spool("Room / Shelf");
    const call = async (name: string, query = "", init: RequestInit = {}) => {
      const headers = { host: HOST, authorization: `Bearer ${token.token}` };
      const r = await handleRestRequest(new Request(`http://${HOST}/api/v1/${name}${query}`, { ...init, headers }), name);
      expect(r.status, name).toBe(200);
      return r.json();
    };
    await call("spool_move", "", { method: "POST", body: JSON.stringify({ moves: [item(s, one)] }) });
    expect(JSON.stringify(await call("slot_list", `?location_id=${one}`))).toContain(s.code);
    expect(movesOf(s.id).at(-1)).toMatchObject({ source: "rest", actor: "agent-b" });
    expect(CAPABILITIES.find((c) => c.name === "slot_list")!.method).toBe("GET");
  });
});
