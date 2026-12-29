import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { execute, getCapability } from "@/server/capabilities";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { listPurchaseSuggestions } from "@/server/stock";
import { dump } from "./capabilities-read-helpers";
import { newProfile, newSpool } from "./capabilities-helpers";
import { freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";

// The storage places over the capability layer: the tree and one place as reads, the three writers, and `location_id` on the
// spool and purchase capabilities. The rules themselves are the domain's (locations-*.test.ts); here each is seen to arrive as its
// code with nothing written.

beforeEach(() => freshDb());
afterAll(() => removeDbs());

type Obj = Record<string, unknown>;
type Node = { id: number; path: string; name: string; kind: string; code: string; spools_direct: number; spools_total: number } & Obj;

const run = (name: string, input: unknown = {}) => execute(getCapability(name)!, input, { source: "mcp", actor: "agent-a" });
const ok = async <T = Obj>(name: string, input: unknown = {}): Promise<T> => {
  const r = await run(name, input);
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
  return r.value as T;
};
/** The code of a refused call, with the proof that not a byte of the database changed. */
const refused = async (name: string, input: unknown) => {
  const before = dump();
  const r = await run(name, input);
  if (r.ok) throw new Error(`${name} was carried out: ${JSON.stringify(r.value)}`);
  expect(dump(), `${name} wrote something`).toBe(before);
  return r.error.code;
};

/** Room > Shelf A > Box, and Room > Shelf B. */
function sample() {
  const room = place("Room", null, "room");
  const shelfA = place("Shelf A", room, "shelf");
  const box = place("Box", shelfA, "box");
  const shelfB = place("Shelf B", room, "shelf");
  return { room, shelfA, box, shelfB };
}

const put = (locationId: number, over: Parameters<typeof newSpool>[0] = {}) => {
  const s = newSpool(over);
  getDb().update(schema.spools).set({ locationId }).where(eq(schema.spools.id, s.id)).run();
  return s;
};

const countsOf = (nodes: Node[]) => nodes.map((n) => [n.path, n.spools_direct, n.spools_total]);
const codes = (spools: Obj[]) => spools.map((s) => s.code);

describe("location_tree", () => {
  it("lists parents before children with the direct and the subtree counts, empty and discarded spools counted", async () => {
    const t = sample();
    put(t.shelfA);
    put(t.box, { status: "empty" });
    put(t.box, { status: "discarded" });
    put(t.shelfB);
    newSpool(); // in no place: counted nowhere
    const { locations } = await ok<{ locations: Node[] }>("location_tree");
    expect(countsOf(locations)).toEqual([
      ["Room", 0, 4],
      ["Room / Shelf A", 1, 3],
      ["Room / Shelf A / Box", 2, 2],
      ["Room / Shelf B", 1, 1],
    ]);
    expect(Object.keys(locations[0]!)).toEqual([
      "id",
      "parent_id",
      "name",
      "kind",
      "code",
      "path",
      "sort_order",
      "notes",
      "printer_profile_id",
      "dryer_profile_id",
      "spools_direct",
      "spools_total",
    ]);
  });

  it("parent_id gives that place and what is below it, and an unknown id is not_found", async () => {
    const t = sample();
    const { locations } = await ok<{ locations: Node[] }>("location_tree", { parent_id: t.shelfA });
    expect(locations.map((n) => n.path)).toEqual(["Room / Shelf A", "Room / Shelf A / Box"]);
    expect(await refused("location_tree", { parent_id: 9999 })).toBe("not_found");
  });

  it("an empty tree is an empty list", async () => {
    expect(await ok("location_tree")).toEqual({ locations: [] });
  });
});

describe("location_get", () => {
  type One = { location: Node; children: Node[]; spools: Obj[]; total: number; has_more: boolean };

  it("finds the place by id, by code in either case and by full path, with the children and the spools of the subtree", async () => {
    const t = sample();
    const onShelf = put(t.shelfA);
    const inBox = put(t.box);
    put(t.shelfB);
    const byId = await ok<One>("location_get", { location_id: t.shelfA });
    expect(byId.location.path).toBe("Room / Shelf A");
    expect(countsOf(byId.children)).toEqual([["Room / Shelf A / Box", 1, 1]]);
    expect(codes(byId.spools)).toEqual([onShelf.code, inBox.code]);
    expect(byId).toMatchObject({ total: 2, has_more: false });
    expect(await ok("location_get", { code: byId.location.code.toLowerCase() })).toEqual(byId);
    expect(await ok("location_get", { path: " room / SHELF A " })).toEqual(byId);
    // the spools have the shape spool_list gives them
    const list = await ok<{ items: Obj[] }>("spool_list");
    expect(byId.spools[0]).toEqual(list.items.find((s) => s.code === onShelf.code));
  });

  it("include_subtree false takes the spools of the place itself only", async () => {
    const t = sample();
    const onShelf = put(t.shelfA);
    put(t.box);
    const r = await ok<One>("location_get", { location_id: t.shelfA, include_subtree: false });
    expect(codes(r.spools)).toEqual([onShelf.code]);
    expect(r.total).toBe(1);
  });

  it("pages the spools with limit and offset", async () => {
    const t = sample();
    const made = [put(t.box), put(t.box), put(t.box)];
    const first = await ok<One>("location_get", { location_id: t.box, limit: 2 });
    expect([codes(first.spools), first.total, first.has_more]).toEqual([[made[0]!.code, made[1]!.code], 3, true]);
    const rest = await ok<One>("location_get", { location_id: t.box, limit: 2, offset: 2 });
    expect([codes(rest.spools), rest.total, rest.has_more]).toEqual([[made[2]!.code], 3, false]);
  });

  it("a path is the whole path from the top: a name that is unique deep down finds nothing", async () => {
    sample();
    expect(await refused("location_get", { path: "Box" })).toBe("not_found");
    expect(await refused("location_get", { path: "Shelf A / Box" })).toBe("not_found");
    expect(await refused("location_get", { path: "Room / / Box" })).toBe("not_found");
  });

  it("an unknown id or code is not_found, and two keys or none are invalid_input", async () => {
    const t = sample();
    expect(await refused("location_get", { location_id: 9999 })).toBe("not_found");
    expect(await refused("location_get", { code: "ZZZZZZZZ" })).toBe("not_found");
    expect(await refused("location_get", {})).toBe("invalid_input");
    expect(await refused("location_get", { location_id: t.box, path: "Room" })).toBe("invalid_input");
    expect(await refused("location_get", { code: "ZZZZZZZZ", path: "Room" })).toBe("invalid_input");
  });
});

describe("location_save", () => {
  type Saved = { location: Node };

  it("creates at the top level or below a parent, with notes and order", async () => {
    const room = (await ok<Saved>("location_save", { name: "Room", kind: "room" })).location;
    expect(room).toMatchObject({ parent_id: null, path: "Room", sort_order: 0, notes: null });
    const shelf = (
      await ok<Saved>("location_save", { name: " Shelf ", kind: "shelf", parent_id: room.id, notes: "left wall", sort_order: 2 })
    ).location;
    expect(shelf).toMatchObject({ parent_id: room.id, path: "Room / Shelf", name: "Shelf", notes: "left wall", sort_order: 2 });
  });

  it("a change keeps the notes and the order that are left out, null clears the notes, and a new name reaches the spools", async () => {
    const t = sample();
    await ok("location_save", { location_id: t.shelfA, name: "Shelf A", kind: "shelf", notes: "n", sort_order: 5 });
    const s = put(t.box);
    const renamed = (await ok<Saved>("location_save", { location_id: t.shelfA, name: "Top", kind: "shelf" })).location;
    expect(renamed).toMatchObject({ path: "Room / Top", notes: "n", sort_order: 5 });
    expect(spoolRow(s.id).location).toBe("Room / Top / Box");
    const cleared = (await ok<Saved>("location_save", { location_id: t.shelfA, name: "Top", kind: "shelf", notes: null })).location;
    expect(cleared.notes).toBeNull();
  });

  it("parent_id on a change is refused, also as null", async () => {
    const t = sample();
    expect(await refused("location_save", { location_id: t.box, name: "Box", kind: "box", parent_id: t.shelfB })).toBe("invalid_input");
    expect(await refused("location_save", { location_id: t.box, name: "Box", kind: "box", parent_id: null })).toBe("invalid_input");
  });

  it("every domain refusal arrives as its code and writes nothing", async () => {
    const t = sample();
    const slot = place("Slot", t.shelfB, "slot");
    const long = "x".repeat(60);
    const deep = place(long, place(long, place(long, null)));
    expect(await refused("location_save", { name: "shelf a", kind: "shelf", parent_id: t.room })).toBe("conflict");
    expect(await refused("location_save", { location_id: t.shelfB, name: "Shelf A", kind: "shelf" })).toBe("conflict");
    expect(await refused("location_save", { name: "a/b", kind: "other" })).toBe("invalid_input");
    expect(await refused("location_save", { name: "  ", kind: "other" })).toBe("invalid_input");
    expect(await refused("location_save", { name: "A", kind: "cupboard" })).toBe("invalid_input");
    expect(await refused("location_save", { name: "A", kind: "other", parent_id: slot })).toBe("rule_violation");
    expect(await refused("location_save", { name: long, kind: "other", parent_id: deep })).toBe("rule_violation");
    expect(await refused("location_save", { location_id: t.shelfA, name: "Shelf A", kind: "slot" })).toBe("rule_violation");
    expect(await refused("location_save", { name: "A", kind: "other", parent_id: 9999 })).toBe("not_found");
    expect(await refused("location_save", { location_id: 9999, name: "A", kind: "other" })).toBe("not_found");
  });

  it("the equipment of a place is not an input", async () => {
    expect(await refused("location_save", { name: "A", kind: "printer", printer_profile_id: 1 })).toBe("invalid_input");
  });

  it("a repeated client_ref creates one place and answers like the first call", async () => {
    const token = createApiToken("agent-a");
    const call = () =>
      execute(
        getCapability("location_save")!,
        { name: "Once", kind: "box", client_ref: "r1" },
        { source: "mcp", actor: "agent-a", tokenId: token.id },
      );
    const first = await call();
    expect(await call()).toEqual(first);
    expect(getDb().select().from(schema.locations).all()).toHaveLength(1);
  });

  it("a change that changes nothing still leaves one log line, about the place", async () => {
    const t = sample();
    const before = getDb().select().from(schema.auditEvents).all().length;
    await ok("location_save", { location_id: t.box, name: "Box", kind: "box" });
    const rows = getDb().select().from(schema.auditEvents).all().slice(before);
    expect(rows).toEqual([
      expect.objectContaining({ entity: "location", action: "call", summary: `location_save location ${t.box}`, actor: "agent-a" }),
    ]);
  });
});

describe("location_move", () => {
  it("moves the place with its spools and says how many, and null is the top level", async () => {
    const t = sample();
    const s = put(t.box);
    const moved = await ok<{ location: Node; moved_spools: number }>("location_move", { location_id: t.shelfA, parent_id: t.shelfB });
    expect(moved.location.path).toBe("Room / Shelf B / Shelf A");
    expect(moved.moved_spools).toBe(1);
    expect(spoolRow(s.id).location).toBe("Room / Shelf B / Shelf A / Box");
    const top = await ok<{ location: Node }>("location_move", { location_id: t.shelfA, parent_id: null });
    expect(top.location.path).toBe("Shelf A");
  });

  it("where it already is: nothing moves", async () => {
    const t = sample();
    put(t.box);
    expect(await ok("location_move", { location_id: t.box, parent_id: t.shelfA })).toMatchObject({ moved_spools: 0 });
  });

  it("refuses a loop, a slot parent, a taken name, an unknown id and a missing parent_id, writing nothing", async () => {
    const t = sample();
    const slot = place("Slot", t.shelfB, "slot");
    place("Box", t.shelfB, "box");
    expect(await refused("location_move", { location_id: t.shelfA, parent_id: t.box })).toBe("rule_violation");
    expect(await refused("location_move", { location_id: t.shelfA, parent_id: t.shelfA })).toBe("rule_violation");
    expect(await refused("location_move", { location_id: t.shelfA, parent_id: slot })).toBe("rule_violation");
    expect(await refused("location_move", { location_id: t.box, parent_id: t.shelfB })).toBe("conflict");
    expect(await refused("location_move", { location_id: 9999, parent_id: null })).toBe("not_found");
    expect(await refused("location_move", { location_id: t.box, parent_id: 9999 })).toBe("not_found");
    expect(await refused("location_move", { location_id: t.box })).toBe("invalid_input");
  });
});

describe("location_delete", () => {
  it("asks for confirm with the path and the end of the place code, then deletes an empty place", async () => {
    const t = sample();
    const before = dump();
    const asked = await run("location_delete", { location_id: t.box });
    expect(asked).toMatchObject({ ok: false, error: { code: "confirm_required" } });
    if (!asked.ok) {
      expect(asked.error.message).toContain('"Room / Shelf A / Box"');
      expect(asked.error.message).toContain("place code no longer exists");
    }
    expect(dump()).toBe(before);
    expect(await ok("location_delete", { location_id: t.box, confirm: true })).toEqual({ deleted: true });
    expect(getDb().select().from(schema.locations).all()).toHaveLength(3);
  });

  it("a place with a place or a spool in it is rule_violation", async () => {
    const t = sample();
    put(t.shelfB);
    expect(await refused("location_delete", { location_id: t.shelfA, confirm: true })).toBe("rule_violation");
    expect(await refused("location_delete", { location_id: t.shelfB, confirm: true })).toBe("rule_violation");
  });
});

describe("location_id on the spool capabilities", () => {
  it("spool_get and spool_list carry it, null for a spool in no place", async () => {
    const t = sample();
    const inBox = put(t.box);
    const loose = newSpool();
    expect(await ok("spool_get", { spool_code: inBox.code })).toMatchObject({ location_id: t.box });
    expect(await ok("spool_get", { spool_code: loose.code })).toMatchObject({ location_id: null });
  });

  it("spool_list filters by place, with or without the subtree, and together with the text filter", async () => {
    const t = sample();
    const onShelf = newSpool();
    const inBox = newSpool();
    await ok("spool_update", { spool_code: onShelf.code, location_id: t.shelfA });
    await ok("spool_update", { spool_code: inBox.code, location_id: t.box });
    const list = async (input: Obj) => codes((await ok<{ items: Obj[] }>("spool_list", input)).items);
    expect(await list({ location_id: t.shelfA })).toEqual([onShelf.code, inBox.code]);
    expect(await list({ location_id: t.shelfA, include_subtree: false })).toEqual([onShelf.code]);
    expect(await list({ location_id: t.shelfA, location: "room / shelf a / box" })).toEqual([inBox.code]);
    expect(await list({ location_id: t.shelfB })).toEqual([]);
    expect(await refused("spool_list", { location_id: 9999 })).toBe("not_found");
  });

  it("spool_add and spool_update put the spool there, with location null or without it", async () => {
    const t = sample();
    const added = await ok<{ code: string; location: string; location_id: number }>("spool_add", {
      profile_id: newProfile(),
      location: null,
      location_id: t.box,
    });
    expect(added).toMatchObject({ location: "Room / Shelf A / Box", location_id: t.box });
    expect(await ok("spool_update", { spool_code: added.code, location_id: t.shelfB })).toMatchObject({
      location: "Room / Shelf B",
      location_id: t.shelfB,
    });
  });

  it("a text beside the id is refused, and an unknown id writes nothing", async () => {
    const t = sample();
    const s = newSpool();
    const pid = newProfile();
    for (const location of ["Room", ""]) {
      expect(await refused("spool_add", { profile_id: pid, location, location_id: t.box })).toBe("invalid_input");
      expect(await refused("spool_update", { spool_code: s.code, location, location_id: t.box })).toBe("invalid_input");
    }
    expect(await refused("spool_add", { profile_id: pid, location_id: 9999 })).toBe("not_found");
    expect(await refused("spool_update", { spool_code: s.code, location_id: 9999, notes: "x" })).toBe("not_found");
    expect(await refused("spool_update", { spool_code: s.code, location_id: null })).toBe("invalid_input");
  });

  it("an unlinked text that reads like the path is linked by the id, with one history row", async () => {
    // the text is stored before the places exist, so it is not linked
    const s = newSpool({ location: "Room / Shelf B" });
    const t = sample();
    expect(whereIs(s.id)).toEqual({ locationId: null, location: "Room / Shelf B" });
    await ok("spool_update", { spool_code: s.code, location_id: t.shelfB });
    expect(whereIs(s.id)).toEqual({ locationId: t.shelfB, location: "Room / Shelf B" });
    expect(movesOf(s.id)).toHaveLength(2);
    expect(movesOf(s.id)[1]).toMatchObject({ fromLocationId: null, toLocationId: t.shelfB, fromPath: "Room / Shelf B" });
  });

  it("location null still clears the place", async () => {
    const t = sample();
    const s = newSpool();
    await ok("spool_update", { spool_code: s.code, location_id: t.box });
    await ok("spool_update", { spool_code: s.code, location: null });
    expect(whereIs(s.id)).toEqual({ locationId: null, location: null });
  });
});

describe("location_id on the purchase capabilities", () => {
  const line = (profileId: number, quantity: number, id: number | null = null) => ({
    id,
    profile_id: profileId,
    variant: null,
    quantity,
    unit_price: 20,
    shipping_share: null,
    discount_share: null,
  });
  const replacement = (purchaseId: number, items: Obj[], over: Obj = {}) => ({
    purchase_id: purchaseId,
    purchased_at: "2026-05-01",
    seller: null,
    seller_url: null,
    order_reference: null,
    shipping_total: null,
    discount_total: null,
    order_total: null,
    notes: null,
    received_at: null,
    location: null,
    items,
    ...over,
  });
  const bought = async (over: Obj = {}) => {
    const profileId = newProfile();
    const made = await ok<{ purchaseId: number; spoolCodes: string[] }>("purchase_create", {
      items: [{ profile_id: profileId, quantity: 1, unit_price: 20 }],
      ...over,
    });
    const item = getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, made.purchaseId)).get()!;
    return { ...made, profileId, itemId: item.id };
  };
  const placesOf = async () => (await ok<{ items: Obj[] }>("spool_list")).items.map((s) => s.location_id);

  it("purchase_create puts every new spool there", async () => {
    const t = sample();
    await bought({ location_id: t.box });
    expect(await placesOf()).toEqual([t.box]);
  });

  it("a text beside the id is refused and an unknown id leaves no half written purchase", async () => {
    const t = sample();
    const items = [{ profile_id: newProfile(), quantity: 2 }];
    expect(await refused("purchase_create", { items, location: "Room", location_id: t.box })).toBe("invalid_input");
    expect(await refused("purchase_create", { items, location_id: 9999 })).toBe("not_found");
  });

  it("an update puts only the NEW spools there", async () => {
    const t = sample();
    const p = await bought();
    const body = replacement(p.purchaseId, [line(p.profileId, 3, p.itemId)], { location_id: t.shelfB });
    const plan = await ok<{ fingerprint: string }>("purchase_update_preview", body);
    await ok("purchase_update_apply", { ...body, fingerprint: plan.fingerprint });
    expect(await placesOf()).toEqual([null, t.shelfB, t.shelfB]);
  });

  it("preview and apply refuse a text beside the id and an unknown id, also when no spool would be made", async () => {
    const t = sample();
    const p = await bought();
    const items = [line(p.profileId, 1, p.itemId)];
    for (const name of ["purchase_update_preview", "purchase_update_apply"]) {
      const extra = name === "purchase_update_apply" ? { fingerprint: "0".repeat(64) } : {};
      const both = replacement(p.purchaseId, items, { location: "Room", location_id: t.box });
      expect(await refused(name, { ...both, ...extra })).toBe("invalid_input");
      expect(await refused(name, { ...replacement(p.purchaseId, items, { location_id: 9999 }), ...extra })).toBe("not_found");
    }
  });
});

describe("the purchase suggestions", () => {
  it("offer the paths of the tree after the places in use, each value once", async () => {
    newSpool({ location: "Garage" });
    const t = sample();
    const s = newSpool();
    await ok("spool_update", { spool_code: s.code, location_id: t.shelfB });
    const s2 = newSpool();
    await ok("spool_update", { spool_code: s2.code, location_id: t.shelfB });
    const expected = ["Room / Shelf B", "Garage", "Room", "Room / Shelf A", "Room / Shelf A / Box"];
    expect(listPurchaseSuggestions().locations).toEqual(expected);
    const read = await ok<{ items: { value: string }[] }>("purchase_suggestions", { kind: "locations" });
    expect(read.items.map((i) => i.value)).toEqual(expected);
  });
});

describe("the channel and the token are in the history of a move", () => {
  const HOST = "127.0.0.1:3210";

  it("over MCP", async () => {
    const token = createApiToken("agent-a");
    const t = sample();
    const s = newSpool();
    await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "filament_spool_update", arguments: { spool_code: s.code, location_id: t.box } },
      },
      { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() },
    );
    await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "filament_location_move", arguments: { location_id: t.box, parent_id: t.shelfB } },
      },
      { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() },
    );
    expect(movesOf(s.id).map((m) => [m.source, m.actor, m.reason])).toEqual([
      ["mcp", "agent-a", "move"],
      ["mcp", "agent-a", "container"],
    ]);
  });

  it("over REST", async () => {
    saveRestEnabled(true);
    const token = createApiToken("agent-b");
    const t = sample();
    const s = newSpool();
    const r = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_update`, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token.token}` },
        body: JSON.stringify({ spool_code: s.code, location_id: t.box }),
      }),
      "spool_update",
    );
    expect(r.status).toBe(200);
    expect(movesOf(s.id).map((m) => [m.source, m.actor])).toEqual([["rest", "agent-b"]]);
  });
});
