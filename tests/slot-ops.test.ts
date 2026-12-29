import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addHolderAction, slotMoveAction, slotUndoAction, slotUsedUpAction } from "@/app/location-actions";
import { getDb } from "@/db/client";
import { todayIso } from "@/lib/format";
import type { SlotFormState } from "@/lib/location-rules";
import { addDryer } from "@/server/equipment";
import { pickerPlaces } from "@/server/location-view";
import { deleteLocation, updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { slotsView } from "@/server/slot-view";
import { homeLocationsOf } from "@/server/stock/spool-move";
import { addExternalHolder, changeSlot, undoSlotChange, useUpInSlot, type SlotChange } from "@/server/stock/slot-ops";
import { createBag, moveIntoBag } from "@/server/stock/spool-bags";
import { addSpool, addSpoolEvent, lastUsedLocationId, patchSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { allMoves, freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";

// The Slots tab's server side: each operation is one transaction that is refused when the page it came from is out of date, and
// the last one can be taken back as long as nothing has changed since.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

function rig() {
  const shelf = place("Shelf");
  const drawer = place("Drawer");
  const printer = place("Printer", null, "printer");
  const unit = place("Unit", printer, "ams");
  const one = place("1", unit, "slot");
  const two = place("2", unit, "slot");
  const pid = createProfile(profile());
  const spool = (location: string | null, status: "sealed" | "open" | "empty" | "discarded" = "open") =>
    addSpool(pid, { ...noSpool, status, location, initialWeightG: 1000, remainingG: status === "open" ? 500 : null });
  return { shelf, drawer, printer, unit, one, two, pid, spool };
}

const events = (spoolId: number) =>
  getDb()
    .query.spoolEvents.findMany()
    .sync()
    .filter((e) => e.spoolId === spoolId);
const homeOf = (spoolId: number) => homeLocationsOf([spoolId]).get(spoolId);

/** Everything of a spool that an undo has to give back: the row but its write time, and its events. */
const stateOf = (spoolId: number) => ({ row: { ...spoolRow(spoolId), updatedAt: null }, events: events(spoolId) });

const everything = () => ({
  spools: getDb().query.spools.findMany().sync(),
  moves: allMoves(),
  events: getDb().query.spoolEvents.findMany().sync(),
});

/** `run` is refused with `key` and writes nothing. */
function refused(key: string, run: () => unknown) {
  const before = everything();
  expect(run).toThrow(expect.objectContaining({ key }));
  expect(everything()).toEqual(before);
}

const load = (slotId: number, code: string, more: Partial<NonNullable<SlotChange["in"]>> = {}) =>
  changeSlot({ slotId, in: { code, ...more } });

describe("loading, swapping and unloading", () => {
  it("opens a sealed spool it loads, and says so; not when told to leave it sealed", () => {
    const { one, two, spool } = rig();
    const a = spool("Shelf", "sealed");
    const b = spool("Shelf", "sealed");
    expect(load(one, a.code).opened).toBe(true);
    expect(spoolRow(a.id).status).toBe("open");
    expect(load(two, b.code, { markOpened: false }).opened).toBe(false);
    expect(spoolRow(b.id).status).toBe("sealed");
  });

  it("puts a spool with no place on record first, so it has a place to return to", () => {
    const { shelf, one, spool } = rig();
    const a = spool(null);
    load(one, a.code, { homeLocationId: shelf });
    expect(movesOf(a.id).map((m) => m.toLocationId)).toEqual([shelf, one]);
    expect(homeOf(a.id)).toBe(shelf);
  });

  it("swaps in one step and records the weighed remaining of the one that leaves", () => {
    const { shelf, drawer, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    changeSlot({ slotId: one, out: { code: a.code, toLocationId: drawer, remainingG: "295" }, in: { code: b.code } });
    expect(whereIs(a.id).locationId).toBe(drawer);
    expect(whereIs(b.id).locationId).toBe(one);
    expect(spoolRow(a.id)).toMatchObject({ remainingG: 295, remainingOrigin: "measured" });
    expect(events(a.id)).toMatchObject([{ type: "measure", at: todayIso(), remainingG: 295 }]);
    expect(movesOf(a.id).at(-1)).toMatchObject({ reason: "swap", toLocationId: drawer });
    expect(homeOf(b.id)).toBe(shelf);
  });

  it("unloads to no place, and leaves the weight alone when none is given", () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    changeSlot({ slotId: one, out: { code: a.code, toLocationId: null, remainingG: "  " } });
    expect(whereIs(a.id)).toEqual({ locationId: null, location: null });
    expect(events(a.id)).toEqual([]);
  });

  it("refuses what a page that is out of date asks for", () => {
    const { shelf, one, two, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    // the slot was filled meanwhile: loading must not push that spool out unasked
    refused("location.error.slotChanged", () => load(one, b.code));
    // the spool to leave is not in this slot
    refused("location.error.slotChanged", () => changeSlot({ slotId: one, out: { code: b.code, toLocationId: shelf } }));
    // the spool to load went into another slot meanwhile
    refused("location.error.slotChanged", () => load(two, a.code));
    // a slot is no place to send a spool back to
    refused("location.error.slotChanged", () => changeSlot({ slotId: one, out: { code: a.code, toLocationId: two } }));
    refused("location.error.slotChanged", () => load(two, b.code, { homeLocationId: one }));
    refused("location.error.slotChanged", () => changeSlot({ slotId: one }));
    refused("location.error.notFound", () => load(shelf, b.code));
  });

  it("writes nothing when the weighing cannot be recorded, the move included", () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    addSpoolEvent(a.id, {
      type: "note",
      at: "2999-01-01",
      note: "later",
      remainingG: null,
      usedG: null,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    });
    refused("location.error.eventBackdated", () =>
      changeSlot({ slotId: one, out: { code: a.code, toLocationId: shelf, remainingG: "100" }, in: { code: b.code } }),
    );
    refused("location.error.eventBackdated", () => useUpInSlot(one, a.code));
  });

  it("marks a spool used up and leaves it in the slot, which can be loaded again", () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    useUpInSlot(one, a.code);
    expect(spoolRow(a.id)).toMatchObject({ status: "empty", remainingG: 0, locationId: one });
    refused("location.error.slotChanged", () => useUpInSlot(one, a.code));
    load(one, b.code);
    expect(whereIs(a.id).locationId).toBeNull();
    expect(whereIs(b.id).locationId).toBe(one);
  });
});

describe("undo", () => {
  it("takes a swap back: events gone, places, weight, status and opening date as they were, history kept", () => {
    const { drawer, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf", "sealed");
    load(one, a.code);
    const before = [stateOf(a.id), stateOf(b.id)];
    const rows = allMoves().length;
    const { token } = changeSlot({ slotId: one, out: { code: a.code, toLocationId: drawer, remainingG: "100" }, in: { code: b.code } });
    const change = allMoves().length;
    undoSlotChange(token);
    expect([stateOf(a.id), stateOf(b.id)]).toEqual(before);
    // both directions stay in the history
    expect(allMoves().length).toBeGreaterThan(rows + 2);
    // and the history tells the rows of the undo from those of the change
    expect(
      allMoves()
        .slice(rows, change)
        .map((m) => m.reason),
    ).toEqual(["swap", "swap"]);
    const undone = allMoves().slice(change);
    expect(undone.length).toBeGreaterThan(0);
    expect(undone.map((m) => m.reason)).toEqual(undone.map(() => "undo"));
  });

  it("keeps the home of a spool it puts back into a slot, wherever it was sent meanwhile", () => {
    const { shelf, drawer, one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    const { token } = changeSlot({ slotId: one, out: { code: a.code, toLocationId: drawer } });
    const change = movesOf(a.id).length;
    undoSlotChange(token);
    expect(whereIs(a.id).locationId).toBe(one);
    expect(homeOf(a.id)).toBe(shelf);
    // the step by way of the old home is part of the undo too
    expect(movesOf(a.id).slice(change)).toMatchObject([
      { toLocationId: shelf, reason: "undo" },
      { toLocationId: one, reason: "undo" },
    ]);
  });

  it("gives back a spool that had no place, and an unlinked text", () => {
    const { shelf, one, two, spool } = rig();
    const bare = spool(null);
    const typed = spool("grandma's cupboard");
    undoSlotChange(load(one, bare.code, { homeLocationId: shelf }).token);
    expect(whereIs(bare.id)).toEqual({ locationId: null, location: null });
    undoSlotChange(load(two, typed.code, { homeLocationId: shelf }).token);
    expect(whereIs(typed.id)).toEqual({ locationId: null, location: "grandma's cupboard" });
  });

  it("takes back a used-up mark with a hand-typed remaining weight, which a replay of the events would lose", () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    const before = stateOf(a.id);
    undoSlotChange(useUpInSlot(one, a.code).token);
    expect(stateOf(a.id)).toEqual(before);
    expect(spoolRow(a.id).remainingG).toBe(500);
  });

  it("puts the used-up spool a load took out back into the slot", () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    useUpInSlot(one, a.code);
    undoSlotChange(load(one, b.code).token);
    expect(whereIs(a.id).locationId).toBe(one);
    expect(whereIs(b.id).location).toBe("Shelf");
  });

  it("is refused once a touched spool or the slot has changed, and writes nothing", () => {
    const { one, two, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const edited = load(one, a.code);
    patchSpool(a.id, { notes: "changed" });
    refused("location.error.undoChanged", () => undoSlotChange(edited.token));

    const filled = load(two, b.code);
    const c = spool(null, "empty");
    patchSpool(c.id, { locationId: two });
    refused("location.error.undoChanged", () => undoSlotChange(filled.token));
  });

  it("takes back the last operation only, once; a refused one does not take its place", () => {
    const { one, two, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const first = load(one, a.code);
    const second = load(two, b.code);
    refused("location.error.undoChanged", () => undoSlotChange(first.token));
    refused("location.error.slotChanged", () => load(two, a.code));
    undoSlotChange(second.token);
    expect(whereIs(b.id).location).toBe("Shelf");
    refused("location.error.undoChanged", () => undoSlotChange(second.token));
  });
});

describe("external holders", () => {
  it("are slots under the printer with the first free number", () => {
    const { printer, unit } = rig();
    const nameOf = (n: number) => `Holder ${n}`;
    place("holder 1", printer, "box");
    addExternalHolder(printer, nameOf);
    addExternalHolder(printer, nameOf);
    expect(
      pickerPlaces()
        .filter((p) => p.parentId === printer && p.kind === "slot")
        .map((p) => p.name),
    ).toEqual(["Holder 2", "Holder 3"]);
    refused("location.error.notFound", () => addExternalHolder(unit, nameOf));
  });
});

describe("what the tab and the pickers are handed", () => {
  it("groups the slots by unit and printer, the slots of no printer last", () => {
    const { printer, one } = rig();
    const second = place("Second", null, "printer");
    const room = place("Room", null, "room");
    place("Desk holder", room, "slot");
    place("Holder", printer, "slot");
    expect(slotsView().groups.map((g) => [g.type, g.name, g.printerId, g.slots.map((s) => s.name)])).toEqual([
      ["unit", "Unit", null, ["1", "2"]],
      ["external", "Printer", printer, ["Holder"]],
      ["external", "Second", second, []],
      ["loose", "", null, ["Desk holder"]],
    ]);
    expect(slotsView().places.map((p) => p.id)).not.toContain(one);
  });

  it("says when the dryer of a unit is inherited, and from which place", () => {
    const { printer, unit } = rig();
    const dryer = addDryer({ name: "A" }).id;
    const dryerOfUnit = () => slotsView().groups.find((g) => g.type === "unit")!.dryer;
    expect(dryerOfUnit()).toBeNull();
    updateLocation(printer, { dryerProfileId: dryer });
    expect(dryerOfUnit()).toEqual({ placeId: printer, name: "A", inheritedFrom: "Printer" });
    // its own binding wins over the one above, and is not an inherited one
    updateLocation(unit, { dryerProfileId: dryer });
    expect(dryerOfUnit()).toEqual({ placeId: unit, name: "A", inheritedFrom: null });
  });

  it("offers the sealed and open spools that are in no slot, the open ones first", () => {
    const { one, spool } = rig();
    const sealed = spool("Shelf", "sealed");
    const open = spool(null);
    const loaded = spool("Shelf");
    spool("Shelf", "empty");
    spool("Shelf", "discarded");
    load(one, loaded.code);
    expect(slotsView().candidates.map((c) => [c.code, c.placed])).toEqual([
      [open.code, false],
      [sealed.code, true],
    ]);
  });

  it("asks where a spool returns only when it has no home: the current place does not decide", () => {
    const { shelf, drawer, one, spool } = rig();
    const s = spool("Shelf");
    const offered = () => slotsView().candidates.find((c) => c.code === s.code)!.placed;
    load(one, s.code);
    // taken out to "no place": it is nowhere now, and it still returns to the shelf
    changeSlot({ slotId: one, out: { code: s.code, toLocationId: null } });
    expect([whereIs(s.id).locationId, homeOf(s.id)]).toEqual([null, shelf]);
    expect(offered()).toBe(true);
    // loaded again without an answer, as the dialog that does not ask sends it: the home is unchanged
    load(one, s.code);
    expect(homeOf(s.id)).toBe(shelf);

    // a home that was deleted since is no home: the question comes back
    changeSlot({ slotId: one, out: { code: s.code, toLocationId: drawer } });
    changeSlot({ slotId: one, in: { code: s.code } });
    changeSlot({ slotId: one, out: { code: s.code, toLocationId: null } });
    expect([homeOf(s.id), offered()]).toEqual([drawer, true]);
    deleteLocation(drawer);
    expect([homeOf(s.id), offered()]).toEqual([null, false]);
  });

  it("gives a spool that came out of a bag the bag itself as its home, and says it is in a bag; a plain one is not", () => {
    const { shelf, one, two, spool } = rig();
    const bagged = spool("Shelf");
    const plain = spool("Shelf");
    const made = createBag({ spoolCodes: [bagged.code], parentId: shelf });
    load(one, bagged.code);
    load(two, plain.code);
    const holderIn = (slotId: number) =>
      slotsView()
        .groups.flatMap((g) => g.slots)
        .find((c) => c.id === slotId)!.holders[0]!;
    expect(whereIs(bagged.id).locationId).toBe(one);
    expect([holderIn(one).homeId, holderIn(one).homeInBag]).toEqual([made.locationId, true]);
    expect([holderIn(two).homeId, holderIn(two).homeInBag]).toEqual([shelf, false]);
  });

  it("names the spool of a taken slot, not of one with only a used-up spool in it", () => {
    const { one, two, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    load(one, a.code);
    load(two, b.code);
    useUpInSlot(two, b.code);
    const byId = new Map(pickerPlaces().map((p) => [p.id, p.holder]));
    expect(byId.get(one)).toBe(a.code);
    expect(byId.get(two)).toBeUndefined();
  });

  it("does not offer a slot as the place of a new purchase", () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    expect(lastUsedLocationId()).toBe(shelf);
  });
});

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};
const run = (action: (prev: SlotFormState, fd: FormData) => Promise<SlotFormState>, values: Record<string, string>) =>
  action({ errors: [] }, form(values));

describe("the actions", () => {
  it("say what happened and hand out the token that takes it back", async () => {
    const { drawer, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf", "sealed");
    const slotId = String(one);
    const loaded = await run(slotMoveAction, { slotId, inCode: a.code });
    expect(loaded.done?.message).toBe(`${a.code} loaded into 1.`);

    const swapped = await run(slotMoveAction, {
      slotId,
      outCode: a.code,
      outTo: String(drawer),
      grams: "",
      inCode: b.code,
      opened: "on",
    });
    expect(swapped.done?.message).toBe(`Swapped in one step: ${a.code} unloaded, now at: Drawer; ${b.code} loaded into 1, opened today.`);

    const used = await run(slotUsedUpAction, { slotId, code: b.code });
    expect(used.done?.message).toContain(`${b.code} is used up`);
    expect((await run(slotUndoAction, { token: used.done!.token! })).done).toEqual({ message: "Undone." });
    expect(spoolRow(b.id).status).toBe("open");

    const out = await run(slotMoveAction, { slotId, outCode: b.code, outTo: "" });
    expect(out.done?.message).toBe(`${b.code} unloaded, now at: No place set.`);
  });

  it("answer a refusal as a translated error, and do not read a missing destination as no place", async () => {
    const { one, spool } = rig();
    const a = spool("Shelf");
    const slotId = String(one);
    await run(slotMoveAction, { slotId, inCode: a.code });
    const before = everything();
    expect((await run(slotMoveAction, { slotId, outCode: a.code })).errors).toHaveLength(1);
    expect((await run(slotMoveAction, { slotId, inCode: a.code })).errors).toEqual([
      "What is in the slot has changed meanwhile. Reload the page and look again.",
    ]);
    expect(everything()).toEqual(before);
  });

  it("add an external holder in the language of the interface", async () => {
    const { printer } = rig();
    const made = await run(addHolderAction, { printerId: String(printer) });
    expect(made.done?.message).toBe("Created: Printer / External holder 1");
  });
});

describe("unloading into a bag", () => {
  const bagRows = () =>
    getDb()
      .query.locations.findMany()
      .sync()
      .filter((l) => l.kind === "vacbag");

  it("puts the spool into a new bag made under the place it goes to, and the undo takes the empty bag back", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    const res = changeSlot({ slotId: one, out: { code: a.code, toLocationId: shelf, bag: { mode: "new" } } });
    expect(bagRows()).toHaveLength(1);
    expect(whereIs(a.id)).toEqual({ locationId: bagRows()[0]!.id, location: "Shelf / Bag 0001" });
    undoSlotChange(res.token);
    expect(whereIs(a.id).locationId).toBe(one);
    expect(bagRows()).toHaveLength(0);
  });

  it("keeps a bag that holds another spool when the undo takes the slot's spool back", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    const other = spool("Shelf");
    load(one, a.code);
    const res = changeSlot({ slotId: one, out: { code: a.code, toLocationId: shelf, bag: { mode: "new" } } });
    const bagId = bagRows()[0]!.id;
    moveIntoBag([other.code], bagId);
    undoSlotChange(res.token);
    expect(whereIs(a.id).locationId).toBe(one);
    expect(whereIs(other.id).locationId).toBe(bagId);
    expect(bagRows()).toHaveLength(1);
  });

  it("puts a spool that came out of a bag back into that bag by default, with no new bag made", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    const bag = createBag({ spoolCodes: [a.code], parentId: shelf }).locationId;
    load(one, a.code);
    const before = bagRows().length;
    changeSlot({ slotId: one, out: { code: a.code, toLocationId: bag } });
    expect(bagRows()).toHaveLength(before);
    expect(whereIs(a.id)).toEqual({ locationId: bag, location: "Shelf / Bag 0001" });
  });

  it("refuses a new bag under a bag: the unloaded spool cannot be put into a new bag whose target is a bag", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    const bag = createBag({ spoolCodes: [spool("Shelf").code], parentId: shelf }).locationId;
    load(one, a.code);
    expect(() => changeSlot({ slotId: one, out: { code: a.code, toLocationId: bag, bag: { mode: "new" } } })).toThrow(
      expect.objectContaining({ key: "location.error.bagInBag" }),
    );
    expect(bagRows()).toHaveLength(1);
    expect(whereIs(a.id).locationId).toBe(one);
  });

  it("refuses a bag made inside a bag", () => {
    const { shelf, spool } = rig();
    const bag = createBag({ spoolCodes: [spool("Shelf").code], parentId: shelf }).locationId;
    const a = spool("Shelf");
    expect(() => createBag({ spoolCodes: [a.code], parentId: bag })).toThrow(expect.objectContaining({ key: "location.error.bagInBag" }));
    expect(bagRows()).toHaveLength(1);
  });

  it("a new bag made without a place for a spool that came out of a bag goes next to that bag", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    createBag({ spoolCodes: [a.code], parentId: shelf });
    load(one, a.code);
    createBag({ spoolCodes: [a.code] });
    expect(whereIs(a.id).location).toBe("Shelf / Bag 0002");
  });

  it("puts the spool into an existing bag, and refuses a place that is no bag", () => {
    const { one, shelf, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const bag = createBag({ spoolCodes: [b.code], name: "Bag A", parentId: shelf });
    load(one, a.code);
    refused("location.error.bagNotBag", () =>
      changeSlot({ slotId: one, out: { code: a.code, toLocationId: null, bag: { mode: "existing", bagId: shelf } } }),
    );
    changeSlot({ slotId: one, out: { code: a.code, toLocationId: null, bag: { mode: "existing", bagId: bag.locationId } } });
    expect(whereIs(a.id).locationId).toBe(bag.locationId);
  });
});

describe("the Slots form puts an unloaded spool into a new bag when asked", () => {
  it("unloads into a bag made under the chosen place when the form says so", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    const res = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      outTo: String(shelf),
      grams: "",
      outBag: "on",
      outBagMode: "new",
    });
    expect(res.errors).toEqual([]);
    expect(whereIs(a.id).location).toBe("Shelf / Bag 0001");
  });

  it("'same' puts the spool back into the bag it came from, whatever the place field says", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const bag = createBag({ spoolCodes: [b.code], name: "Bag A", parentId: shelf });
    load(one, a.code);
    const res = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      outTo: String(shelf),
      grams: "",
      outBag: "on",
      outBagMode: "same",
      outBagId: String(bag.locationId),
    });
    expect(res.errors).toEqual([]);
    expect(whereIs(a.id).location).toBe("Shelf / Bag A");
  });

  it("the Slots table sends no outTo when the bag choice locks the place: the unload still goes through, with the same and the empty bag", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const bag = createBag({ spoolCodes: [b.code], name: "Bag A", parentId: shelf });
    load(one, a.code);
    // the field list the form sends for "the same bag": the place list is disabled, so outTo is not in the form at all
    const same = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      grams: "",
      outBag: "on",
      outBagMode: "same",
      outBagId: String(bag.locationId),
    });
    expect(same.errors).toEqual([]);
    expect(whereIs(a.id).location).toBe("Shelf / Bag A");
    const empty = place("Bag Empty", shelf, "vacbag");
    const c = spool("Shelf");
    load(one, c.code);
    const emptied = await run(slotMoveAction, {
      slotId: String(one),
      outCode: c.code,
      grams: "",
      outBag: "on",
      outBagMode: "empty",
      outBagId: String(empty),
    });
    expect(emptied.errors).toEqual([]);
    expect(whereIs(c.id).location).toBe("Shelf / Bag Empty");
  });

  it("a swap whose outgoing spool goes back into its bag, sent as the form sends it (no outTo), goes through", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const b = spool("Shelf");
    const c = spool("Shelf");
    const bag = createBag({ spoolCodes: [b.code], name: "Bag A", parentId: shelf });
    load(one, a.code);
    const res = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      inCode: c.code,
      grams: "",
      outBag: "on",
      outBagMode: "same",
      outBagId: String(bag.locationId),
    });
    expect(res.errors).toEqual([]);
    expect(whereIs(a.id).location).toBe("Shelf / Bag A");
  });

  it("'empty' puts the spool into an empty bag, and refuses a bag that holds a spool or a place", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    const empty = place("Bag Empty", shelf, "vacbag");
    load(one, a.code);
    const ok = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      outTo: "",
      grams: "",
      outBag: "on",
      outBagMode: "empty",
      outBagId: String(empty),
    });
    expect(ok.errors).toEqual([]);
    expect(whereIs(a.id).location).toBe("Shelf / Bag Empty");

    const b = spool("Shelf");
    const full = createBag({ spoolCodes: [b.code], name: "Bag Full", parentId: shelf });
    const c = spool("Shelf");
    load(one, c.code);
    const refused = await run(slotMoveAction, {
      slotId: String(one),
      outCode: c.code,
      outTo: "",
      grams: "",
      outBag: "on",
      outBagMode: "empty",
      outBagId: String(full.locationId),
    });
    expect(refused.errors.length).toBeGreaterThan(0);
    expect(whereIs(c.id).location).not.toBe("Shelf / Bag Full");
  });

  it("refuses a bag choice it does not know, and does not unload the spool without the bag", async () => {
    const { shelf, one, spool } = rig();
    const a = spool("Shelf");
    load(one, a.code);
    const before = everything();
    const inSlot = whereIs(a.id);
    for (const outBagMode of ["bogus", ""]) {
      const res = await run(slotMoveAction, {
        slotId: String(one),
        outCode: a.code,
        outTo: String(shelf),
        grams: "",
        outBag: "on",
        outBagMode,
      });
      expect(res.errors.length).toBeGreaterThan(0);
    }
    expect(everything()).toEqual(before);
    expect(whereIs(a.id)).toEqual(inSlot);
  });
});

describe("the unload message names the place the spool is in afterwards", () => {
  it("names the new bag and the empty bag the spool went into, not 'no place', when the place is locked by the bag", async () => {
    const { shelf, one, spool } = rig();
    const empty = place("Bag Empty", shelf, "vacbag");
    const a = spool("Shelf");
    load(one, a.code);
    const fresh = await run(slotMoveAction, {
      slotId: String(one),
      outCode: a.code,
      outTo: String(shelf),
      grams: "",
      outBag: "on",
      outBagMode: "new",
    });
    expect(fresh.errors).toEqual([]);
    expect(fresh.done?.message).toBe(`${a.code} unloaded, now at: Shelf / Bag 0001.`);

    const b = spool("Shelf");
    load(one, b.code);
    const emptied = await run(slotMoveAction, {
      slotId: String(one),
      outCode: b.code,
      grams: "",
      outBag: "on",
      outBagMode: "empty",
      outBagId: String(empty),
    });
    expect(emptied.errors).toEqual([]);
    expect(emptied.done?.message).toBe(`${b.code} unloaded, now at: Shelf / Bag Empty.`);
  });
});
