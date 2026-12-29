import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { exportJson, importJsonExport } from "@/server/export";
import { updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, applyPurchaseUpdate, createPurchase, patchSpool, previewPurchaseUpdate } from "@/server/stock";
import { allMoves, freshDb, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// A slot holds one sealed or open spool. The rule sits in the one writer of a spool's place, so every way of writing is here.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

const mcp: CapabilityContext = { source: "mcp", actor: "agent-a" };
const run = (name: string, input: unknown) => execute(getCapability(name)!, input, mcp);
const newProfile = () => createProfile(profile());
const spool = (pid: number, over: Partial<typeof noSpool> = {}) => addSpool(pid, { ...noSpool, ...over });

/** Everything a refused write must leave as it was. */
const snapshot = () => ({
  spools: getDb().query.spools.findMany().sync(),
  moves: allMoves(),
  audits: getDb().query.auditEvents.findMany().sync(),
  purchases: getDb().query.purchases.findMany().sync(),
});

/** A printer with one slot, and a spool that holds it. */
function takenSlot() {
  const printer = place("Printer", null, "printer");
  const slot = place("Slot A", printer, "slot");
  const pid = newProfile();
  const holder = spool(pid, { status: "open", location: "Slot A" });
  return { printer, slot, pid, holder };
}

const order = (profileId: number, location: string, quantity: number) => ({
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

describe("a taken slot refuses a second spool", () => {
  it("the spool form on add, naming the spool that is inside, and nothing is written", () => {
    const { pid, holder } = takenSlot();
    const before = snapshot();
    expect(() => spool(pid, { location: "Printer / Slot A" })).toThrow(
      expect.objectContaining({ key: "location.error.slotOccupied", params: { code: holder.code } }),
    );
    expect(snapshot()).toEqual(before);
  });

  it("the spool form on change: the other fields of the same save are not written either", () => {
    const { pid } = takenSlot();
    const other = spool(pid);
    const before = snapshot();
    expect(() => patchSpool(other.id, { location: "Slot A", notes: "not to be kept" })).toThrow("location.error.slotOccupied");
    expect(snapshot()).toEqual(before);
  });

  it("an empty spool that the same save opens again is judged by its new status", () => {
    const { pid } = takenSlot();
    const other = spool(pid, { status: "empty" });
    expect(() => patchSpool(other.id, { status: "open", location: "Slot A" })).toThrow("location.error.slotOccupied");
    expect(spoolRow(other.id).status).toBe("empty");
  });

  it("spool_add and spool_update answer rule_violation", async () => {
    const { slot, pid, holder } = takenSlot();
    const other = spool(pid);
    const before = snapshot();
    for (const [name, input] of [
      ["spool_add", { profile_id: pid, location_id: slot }],
      ["spool_update", { spool_code: other.code, location_id: slot }],
    ] as const) {
      const result = await run(name, input);
      expect(result).toMatchObject({ ok: false, error: { code: "rule_violation" } });
      expect(!result.ok && result.error.message).toContain(holder.code);
    }
    expect(snapshot()).toEqual(before);
  });

  it("a purchase of two spools into one empty slot is refused as a whole", () => {
    place("Slot B", null, "slot");
    const pid = newProfile();
    const before = snapshot();
    expect(() => createPurchase(order(pid, "Slot B", 2))).toThrow("location.error.slotOccupied");
    expect(snapshot()).toEqual(before);
    expect(createPurchase(order(pid, "Slot B", 1)).spoolIds).toHaveLength(1);
  });

  it("a changed purchase that adds a spool into the taken slot is refused", () => {
    place("Slot B", null, "slot");
    const pid = newProfile();
    const { purchaseId, purchaseItemIds } = createPurchase(order(pid, "Slot B", 1));
    const changed = order(pid, "Slot B", 2);
    changed.items[0].id = purchaseItemIds[0];
    const { plan, input } = previewPurchaseUpdate(purchaseId, changed);
    const before = snapshot();
    expect(() => applyPurchaseUpdate(purchaseId, input, plan.fingerprint)).toThrow("location.error.slotOccupied");
    expect(snapshot()).toEqual(before);
  });
});

describe("what does not take a slot", () => {
  it.each(["empty", "discarded"] as const)("a spool that is %s: a sealed one goes in beside it, and it may be saved there", (status) => {
    const slot = place("Slot A", null, "slot");
    const pid = newProfile();
    const used = spool(pid, { status, location: "Slot A" });
    const next = spool(pid, { location: "Slot A" });
    expect(whereIs(next.id).locationId).toBe(slot);
    const late = spool(pid, { status, location: "Slot A" });
    expect(whereIs(late.id).locationId).toBe(slot);
    expect(whereIs(used.id).locationId).toBe(slot);
  });

  it("a place that is no slot holds any number of spools", () => {
    place("Shelf");
    const pid = newProfile();
    spool(pid, { location: "Shelf" });
    expect(() => spool(pid, { location: "Shelf" })).not.toThrow();
  });
});

describe("a spool that stays where it is", () => {
  /** Two spools in one slot, the way an undone "empty" leaves them. */
  function shared() {
    const taken = takenSlot();
    const second = spool(taken.pid, { status: "empty", location: "Slot A" });
    patchSpool(second.id, { status: "open" });
    return { ...taken, second };
  }

  it("may share the slot: a save and a rename of the printer pass", () => {
    const { printer, slot, second } = shared();
    patchSpool(second.id, { notes: "saved" });
    patchSpool(second.id, { location: "printer / slot a" });
    updateLocation(printer, { name: "Printer B" });
    expect(whereIs(second.id)).toEqual({ locationId: slot, location: "Printer B / Slot A" });
  });

  it("an import restores both", () => {
    const { holder, second } = shared();
    const data = JSON.parse(JSON.stringify(exportJson())) as unknown;
    freshDb();
    setSetting("language", "en");
    importJsonExport(data);
    const rows = getDb().query.spools.findMany().sync();
    expect(rows.map((r) => r.code).sort()).toEqual([holder.code, second.code].sort());
    expect(new Set(rows.map((r) => r.location))).toEqual(new Set(["Printer / Slot A"]));
    expect(new Set(rows.map((r) => r.locationId)).size).toBe(1);
  });
});

describe("turning a place into a slot", () => {
  it("is refused while it holds two sealed or open spools", () => {
    const shelf = place("Shelf");
    const pid = newProfile();
    spool(pid, { location: "Shelf" });
    spool(pid, { status: "open", location: "Shelf" });
    expect(() => updateLocation(shelf, { kind: "slot" })).toThrow("location.error.slotCrowded");
  });

  it("passes with one, whatever the number of empty and discarded ones", () => {
    const shelf = place("Shelf");
    const pid = newProfile();
    spool(pid, { location: "Shelf" });
    spool(pid, { status: "empty", location: "Shelf" });
    spool(pid, { status: "discarded", location: "Shelf" });
    expect(() => updateLocation(shelf, { kind: "slot" })).not.toThrow();
  });
});
