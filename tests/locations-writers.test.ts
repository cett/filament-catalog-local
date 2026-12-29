import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { createProfile } from "@/server/profiles";
import { searchProfileIds } from "@/server/search";
import { addSpool, applyPurchaseUpdate, createPurchase, patchSpool, previewPurchaseUpdate, updateSpool } from "@/server/stock";
import { setSpoolLocation } from "@/server/stock/spool-location";
import { setSetting } from "@/server/settings";
import { allMoves, freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// Every path that sets a spool's place goes through one writer: one history row per change, none for an unchanged save.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

const mcp: CapabilityContext = { source: "mcp", actor: "agent-a" };
const call = async (name: string, input: unknown) => {
  const result = await execute(getCapability(name)!, input, mcp);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result;
};
const newProfile = () => createProfile(profile());
const form = (location: string | null) => ({ ...noSpool, location });
const order = (profileId: number, location: string | null, quantity = 2) => ({
  purchasedAt: "2026-05-01",
  seller: "Shop A",
  sellerUrl: null,
  orderReference: null,
  currency: "HUF",
  shippingTotal: null,
  discountTotal: null,
  orderTotal: null,
  sourceKind: "manual" as const,
  sourceReference: null,
  notes: null,
  receivedAt: null,
  location,
  items: [{ id: null as number | null, profileId, quantity, unitPrice: null, variant: null, shippingShare: null, discountShare: null }],
});

describe("the writers of a spool's place", () => {
  it("the spool form: one row on add, one on a change, none on an unchanged save", () => {
    const a = place("Shelf A");
    const b = place("Shelf B");
    const { id } = addSpool(newProfile(), form("shelf a"));
    expect(whereIs(id)).toEqual({ locationId: a, location: "Shelf A" });
    expect(movesOf(id)).toEqual([expect.objectContaining({ fromPath: null, toPath: "Shelf A", source: "ui", reason: "move" })]);

    updateSpool(id, form("Shelf A"));
    expect(movesOf(id)).toHaveLength(1);

    updateSpool(id, form("Shelf B"));
    expect(whereIs(id)).toEqual({ locationId: b, location: "Shelf B" });
    expect(movesOf(id)).toHaveLength(2);
    expect(movesOf(id)[1]).toMatchObject({ fromLocationId: a, toLocationId: b, fromPath: "Shelf A", toPath: "Shelf B" });

    updateSpool(id, form(null));
    expect(whereIs(id)).toEqual({ locationId: null, location: null });
    expect(movesOf(id)).toHaveLength(3);
  });

  it("a spool without a place gets no row", () => {
    const { id } = addSpool(newProfile(), form(null));
    updateSpool(id, form(""));
    expect(allMoves()).toEqual([]);
  });

  it("the agent capabilities: the row names the source and the token", async () => {
    const a = place("Shelf A");
    const pid = newProfile();
    await call("spool_add", { profile_id: pid, location: "Shelf A" });
    const id = getDb().query.spools.findFirst().sync()!.id;
    expect(movesOf(id)).toEqual([expect.objectContaining({ toLocationId: a, source: "mcp", actor: "agent-a" })]);

    await call("spool_update", { spool_code: spoolRow(id).code, notes: "only a note" });
    expect(whereIs(id)).toEqual({ locationId: a, location: "Shelf A" });
    expect(movesOf(id)).toHaveLength(1);

    await call("spool_update", { spool_code: spoolRow(id).code, location: null });
    expect(movesOf(id)[1]).toMatchObject({ fromPath: "Shelf A", toPath: null, source: "mcp", actor: "agent-a" });
  });

  it("recording a purchase: one row per new spool", () => {
    const a = place("Shelf A");
    const { spoolIds } = createPurchase(order(newProfile(), "Shelf A"));
    expect(spoolIds).toHaveLength(2);
    for (const id of spoolIds) {
      expect(whereIs(id)).toEqual({ locationId: a, location: "Shelf A" });
      expect(movesOf(id)).toHaveLength(1);
    }
    expect(searchProfileIds("shelf")).toContain(spoolRow(spoolIds[0]).profileId);
  });

  it("changing a purchase: only the new spools get the place", () => {
    place("Shelf A");
    const b = place("Shelf B");
    const pid = newProfile();
    const { purchaseId, purchaseItemIds, spoolIds } = createPurchase(order(pid, "Shelf A", 1));
    const changed = order(pid, "Shelf B", 2);
    changed.items[0].id = purchaseItemIds[0];
    const { plan, input } = previewPurchaseUpdate(purchaseId, changed);
    applyPurchaseUpdate(purchaseId, input, plan.fingerprint);
    expect(movesOf(spoolIds[0])).toHaveLength(1);
    expect(whereIs(spoolIds[0]).location).toBe("Shelf A");
    const added = allMoves().filter((m) => m.spoolId !== spoolIds[0]);
    expect(added).toEqual([expect.objectContaining({ toLocationId: b, toPath: "Shelf B" })]);
  });

  it("a partial update keeps the link", () => {
    const a = place("Shelf A");
    const { id } = addSpool(newProfile(), form("Shelf A"));
    patchSpool(id, { notes: "n" });
    expect(whereIs(id)).toEqual({ locationId: a, location: "Shelf A" });
    expect(movesOf(id)).toHaveLength(1);
  });

  it("a failed write leaves no spool, no row and no audit line behind", () => {
    place("Shelf A");
    const pid = newProfile();
    const audits = () => getDb().query.auditEvents.findMany().sync();
    const before = audits();
    // the history row takes the clock after the spool row and its place are written
    const spy = vi.spyOn(Date.prototype, "toISOString").mockImplementationOnce(() => {
      throw new Error("clock");
    });
    expect(() => addSpool(pid, form("Shelf A"))).toThrow("clock");
    spy.mockRestore();
    expect(getDb().query.spools.findMany().sync()).toEqual([]);
    expect(allMoves()).toEqual([]);
    expect(audits()).toEqual(before);
  });
});

describe("what a text means", () => {
  const setup = () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    const otherRoom = place("Other room");
    place("Box", room);
    place("Box", otherRoom);
    const { id } = addSpool(newProfile(), form(null));
    return { room, shelf, id };
  };
  const set = (id: number, text: string | null) => setSpoolLocation(getDb(), id, { text });

  it("a full path links, whatever the case and the spacing, and the stored text is the path of the tree", () => {
    const { shelf, id } = setup();
    expect(set(id, "  room/SHELF ")).toEqual({ changed: true });
    expect(whereIs(id)).toEqual({ locationId: shelf, location: "Room / Shelf" });
  });

  it("a name only one place has links to it", () => {
    const { shelf, id } = setup();
    set(id, "shelf");
    expect(whereIs(id)).toEqual({ locationId: shelf, location: "Room / Shelf" });
  });

  it.each(["Box", "Cellar", "Room // Shelf", "Shelf / Room"])("%j names no single place: the text is kept, unlinked", (text) => {
    const { id } = setup();
    set(id, text);
    expect(whereIs(id)).toEqual({ locationId: null, location: text });
    expect(movesOf(id)).toEqual([expect.objectContaining({ toLocationId: null, toPath: text })]);
  });

  it("the stored text sent back does nothing, so an unlinked text stays unlinked", () => {
    const { id } = setup();
    set(id, "Cellar");
    place("Cellar");
    expect(set(id, " Cellar ")).toEqual({ changed: false });
    expect(whereIs(id)).toEqual({ locationId: null, location: "Cellar" });
    expect(movesOf(id)).toHaveLength(1);
  });

  it("a blank text takes the spool out", () => {
    const { id } = setup();
    set(id, "Shelf");
    set(id, "   ");
    expect(whereIs(id)).toEqual({ locationId: null, location: null });
    expect(set(id, null)).toEqual({ changed: false });
  });

  it("a place given by id links an unlinked text of the same name", () => {
    const { room, id } = setup();
    getSqlite().prepare("UPDATE spools SET location = 'Room' WHERE id = ?").run(id);
    expect(setSpoolLocation(getDb(), id, { locationId: room })).toEqual({ changed: true });
    expect(whereIs(id)).toEqual({ locationId: room, location: "Room" });
    expect(setSpoolLocation(getDb(), id, { locationId: room })).toEqual({ changed: false });
  });

  it("does not touch updatedAt, and refuses an unknown spool or place", () => {
    const { id } = setup();
    const before = spoolRow(id).updatedAt;
    set(id, "Shelf");
    expect(spoolRow(id).updatedAt).toBe(before);
    expect(() => set(99, "Shelf")).toThrow("stock.error.spoolNotFound");
    expect(() => setSpoolLocation(getDb(), id, { locationId: 99 })).toThrow("location.error.notFound");
  });
});
