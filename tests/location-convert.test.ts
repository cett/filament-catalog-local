import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { execute, getCapability } from "@/server/capabilities";
import { applyLocationConvert, planLocationConvert, unlinkedSpoolCount, type ConvertInput } from "@/server/location-convert";
import { locationTree } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { lastUsedLocationId } from "@/server/stock/purchase-suggestions";
import { setSpoolLocation } from "@/server/stock/spool-location";
import { noSpool } from "./capabilities-helpers";
import { dump } from "./capabilities-read-helpers";
import { profile } from "./helpers";
import { freshDb, movesOf, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { spoolIdLeaks } from "./spool-id-leaks";

// Taking over the location texts: what the preview offers, what the apply writes, and that a refused apply writes nothing.

let pid: number;
beforeEach(() => {
  freshDb();
  setSetting("language", "en");
  pid = createProfile(profile());
});
afterAll(() => removeDbs());

type Status = "sealed" | "open" | "empty" | "discarded";
const spool = (location: string | null, status: Status = "open", over: { storageMethod?: string; isDemo?: boolean } = {}) => {
  const { id } = addSpool(pid, { ...noSpool, status, location, storageMethod: over.storageMethod ?? null });
  if (over.isDemo) getDb().update(schema.spools).set({ isDemo: true }).where(eq(schema.spools.id, id)).run();
  return id;
};
const codeOf = (id: number) => spoolRow(id).code;
const paths = () => locationTree().map((n) => `${n.path} [${n.kind}]`);
const pathOf = (id: number) => locationTree().find((n) => n.id === id)!.path;
const idOf = (path: string) => locationTree().find((n) => n.path === path)!.id;
/** Preview, then apply with its fingerprint. */
const convert = (input: ConvertInput) => applyLocationConvert(input, planLocationConvert(input).fingerprint);
/** The apply is refused with `key`, and not a byte of the database changed. */
const refused = (input: ConvertInput, key: string, fingerprint = planLocationConvert(input).fingerprint) => {
  const before = dump();
  expect(() => applyLocationConvert(input, fingerprint)).toThrow(expect.objectContaining({ key }));
  expect(dump(), "a refused apply wrote something").toBe(before);
};
const STALE = "location.convert.error.stale";
const PROBLEMS = "location.convert.error.problems";

describe("the preview", () => {
  it("groups the spellings of a text, counts every status, leaves demo and linked spools out, and writes nothing", () => {
    const shed = place("Shed");
    spool("Attic");
    spool("Attic", "empty");
    spool("attic ", "discarded");
    spool("Attic/Box");
    spool("Attic / Box", "sealed");
    spool("Shed");
    spool("Cellar", "open", { isDemo: true });
    spool(null);
    expect(shed).toBeGreaterThan(0);

    const before = dump();
    const plan = planLocationConvert();
    expect(dump()).toBe(before);
    expect(plan.texts).toEqual([
      { text: "Attic", spools: 3, suggestion: { action: "new_root", locationId: null } },
      { text: "Attic / Box", spools: 2, suggestion: { action: "path", locationId: null } },
    ]);
    expect(plan.counts).toEqual({ newPlaces: 0, linkedSpools: 0, bags: 0, keptSpools: 5 });
    expect(unlinkedSpoolCount()).toBe(5);
  });

  it("suggests an existing place, and keeps a text that can be no name", () => {
    const room = place("Room");
    const box = place("Box", room);
    // added as texts first: a spool added now would be linked at once
    const a = spool("x1");
    const b = spool("x2");
    const c = spool("x3");
    const d = spool("x4");
    for (const [id, text] of [
      [a, "box"],
      [b, "Room / Box"],
      [c, "Room//Box"],
      [d, "n".repeat(61)],
    ] as const)
      getDb().update(schema.spools).set({ location: text }).where(eq(schema.spools.id, id)).run();
    const by = new Map(planLocationConvert().texts.map((t) => [t.text, t.suggestion]));
    expect(by.get("box")).toEqual({ action: "existing", locationId: box });
    expect(by.get("Room / Box")).toEqual({ action: "existing", locationId: box });
    expect(by.get("Room//Box")).toEqual({ action: "keep", locationId: null });
    expect(by.get("n".repeat(61))).toEqual({ action: "keep", locationId: null });
  });

  it("refuses an unknown or a repeated text and an unknown storage method", () => {
    spool("Attic / Box", "open", { storageMethod: "Vacuum" });
    const items = [{ text: "Nowhere", action: "new_root" as const }];
    expect(() => planLocationConvert({ items })).toThrow(expect.objectContaining({ key: "location.convert.error.unknown" }));
    expect(() => planLocationConvert({ bagStorageMethods: ["Dry box"] })).toThrow(
      expect.objectContaining({ key: "location.convert.error.unknown" }),
    );
    expect(() =>
      planLocationConvert({
        items: [
          { text: "Attic/Box", action: "path" },
          { text: "attic / box", action: "keep" },
        ],
      }),
    ).toThrow(expect.objectContaining({ key: "location.convert.error.duplicate" }));
  });
});

describe("the apply", () => {
  it("makes a room of one text and fills four slots from four others", () => {
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slots = [1, 2, 3, 4].map((n) => place(`S${n}`, unit, "slot"));
    const shop = spool("Workshop");
    const loaded = [1, 2, 3, 4].map((n) => spool(`ACE-${n}`));
    convert({
      items: [
        { text: "Workshop", action: "new_root" },
        ...[0, 1, 2, 3].map((i) => ({ text: `ACE-${i + 1}`, action: "existing" as const, locationId: slots[i]! })),
      ],
    });
    expect(whereIs(shop)).toEqual({ locationId: idOf("Workshop"), location: "Workshop" });
    expect(locationTree().find((n) => n.path === "Workshop")!.kind).toBe("room");
    loaded.forEach((id, i) => expect(whereIs(id)).toEqual({ locationId: slots[i], location: `Printer / Unit / S${i + 1}` }));
  });

  it("splits a path into levels, reuses what is there and makes a shared level once", () => {
    const room = place("Room", null, "room");
    const a = spool("x1");
    const b = spool("x2");
    const c = spool("x3");
    for (const [id, text] of [
      [a, "room / Shelf / Box"],
      [b, "Room / Shelf"],
      [c, "ROOM"],
    ] as const)
      getDb().update(schema.spools).set({ location: text }).where(eq(schema.spools.id, id)).run();
    const plan = convert({
      items: [
        { text: "room / Shelf / Box", action: "path" },
        { text: "Room / Shelf", action: "path" },
        { text: "ROOM", action: "new_root" },
      ],
    });
    expect(paths()).toEqual(["Room [room]", "Room / Shelf [other]", "Room / Shelf / Box [other]"]);
    expect(plan.counts.newPlaces).toBe(2);
    expect(whereIs(c)).toEqual({ locationId: room, location: "Room" });
    expect(pathOf(spoolRow(a).locationId!)).toBe("Room / Shelf / Box");
    expect(pathOf(spoolRow(b).locationId!)).toBe("Room / Shelf");
  });

  it("writes one history row per spool from the old text, leaves kept and demo spools alone, and logs one line", () => {
    const linked = spool("Attic", "empty", { storageMethod: "Vacuum" });
    const bagged = spool("Attic", "open", { storageMethod: "Vacuum" });
    const kept = spool("Cellar");
    const demo = spool("Attic", "open", { isDemo: true, storageMethod: "Vacuum" });
    const untouched = [spoolRow(kept), spoolRow(demo)];
    const audits = () => getDb().select().from(schema.auditEvents).all().length;
    const before = audits();

    convert({ items: [{ text: "Attic", action: "new_root" }], bagStorageMethods: ["Vacuum"] });

    for (const id of [linked, bagged]) {
      const moves = movesOf(id).filter((m) => m.toLocationId !== null);
      expect(moves).toHaveLength(1);
      expect(moves[0]).toMatchObject({ fromPath: "Attic", fromLocationId: null, reason: "move" });
    }
    // the empty spool gets no bag
    expect(spoolRow(linked).location).toBe("Attic");
    expect(spoolRow(bagged).location).toBe("Attic / Bag 0001");
    expect(spoolRow(bagged).storageMethod).toBe("Vacuum");
    expect([spoolRow(kept), spoolRow(demo)]).toEqual(untouched);
    expect(audits()).toBe(before + 1);
  });

  it("puts a second run on the places of the first: no duplicate place or bag, and the bagged spool is skipped", () => {
    const first = spool("Attic", "open", { storageMethod: "Vacuum" });
    const input: ConvertInput = { items: [{ text: "Attic", action: "new_root" }], bagStorageMethods: ["Vacuum"] };
    convert(input);
    const later = spool("x");
    getDb().update(schema.spools).set({ location: "attic" }).where(eq(schema.spools.id, later)).run();

    const plan = convert({ items: [{ text: "attic", action: "new_root" }], bagStorageMethods: ["Vacuum"] });
    expect(plan.counts).toMatchObject({ newPlaces: 0, linkedSpools: 1, bags: 0 });
    expect(plan.bagsSkipped).toEqual([{ spoolCode: codeOf(first), reason: "already_bagged" }]);
    expect(paths()).toEqual(["Attic [room]", "Attic / Bag 0001 [vacbag]"]);
  });

  it("bags a linked, a newly linked and a placeless spool, names them past a taken number, and says why it skips others", () => {
    const shelf = place("Shelf", null, "shelf");
    place("Bag 0001", shelf, "vacbag");
    const printer = place("Printer", null, "printer");
    const slot = place("Slot", printer, "slot");
    const over = { storageMethod: "Vacuum" };
    const linked = spool("Shelf", "sealed", over);
    const fresh = spool("Attic", "open", over);
    const nowhere = spool(null, "open", over);
    const inSlot = spool("Printer / Slot", "open", over);
    const textual = spool("Cellar", "open", over);
    const gone = spool(null, "discarded", over);
    expect(spoolRow(inSlot).locationId).toBe(slot);

    const plan = convert({ items: [{ text: "Attic", action: "new_root" }], bagStorageMethods: ["vacuum"] });

    expect(plan.bags.map((b) => [b.spoolCode, b.path])).toEqual([
      [codeOf(linked), "Shelf / Bag 0002"],
      [codeOf(fresh), "Attic / Bag 0003"],
      [codeOf(nowhere), "Bag 0004"],
    ]);
    expect(plan.bagsSkipped).toEqual([
      { spoolCode: codeOf(inSlot), reason: "in_slot" },
      { spoolCode: codeOf(textual), reason: "text_kept" },
    ]);
    expect(spoolRow(nowhere).location).toBe("Bag 0004");
    expect(spoolRow(textual).location).toBe("Cellar");
    expect(spoolRow(gone).locationId).toBeNull();
  });

  it("gives the search the new path, and never offers a bag as the place of a new purchase", () => {
    // the spools are written in code order: the bagged one comes second, so its move is the newest
    const other = spool("Cellar");
    spool("Attic", "open", { storageMethod: "Vacuum" });
    convert({
      items: [
        { text: "Attic", action: "new_root" },
        { text: "Cellar", action: "new_root" },
      ],
      bagStorageMethods: ["Vacuum"],
    });
    expect(lastUsedLocationId()).toBe(spoolRow(other).locationId);
    const found = getSqlite().prepare("SELECT content FROM search_index WHERE profile_id = ?").get(pid) as { content: string };
    expect(found.content).toContain("Attic / Bag 0001");
  });

  it("marks every spool it writes as changed, and no other", () => {
    const old = "2000-01-01T00:00:00.000Z";
    const linked = spool("Attic");
    const kept = spool("Cellar");
    getDb().update(schema.spools).set({ updatedAt: old }).run();

    convert({ items: [{ text: "Attic", action: "new_root" }] });

    expect(spoolRow(linked).updatedAt > old).toBe(true);
    expect(spoolRow(kept).updatedAt).toBe(old);
  });
});

describe("a refused apply writes nothing", () => {
  const attic: ConvertInput = { items: [{ text: "Attic", action: "new_root" }] };

  it("after a spool, the tree or the choice changed, and on a repeated call", () => {
    const id = spool("Attic");
    const { fingerprint } = planLocationConvert(attic);
    getDb().update(schema.spools).set({ status: "empty" }).where(eq(schema.spools.id, id)).run();
    refused(attic, STALE, fingerprint);

    const second = planLocationConvert(attic).fingerprint;
    place("Shed");
    refused(attic, STALE, second);

    const third = planLocationConvert(attic).fingerprint;
    refused({ items: [{ text: "Attic", action: "keep" }] }, STALE, third);

    applyLocationConvert(attic, third);
    // the text is gone by now: still a stale preview, not an unknown text
    refused(attic, STALE, third);
  });

  it("when two texts, or a text and a spool already there, would share a slot", () => {
    const printer = place("Printer", null, "printer");
    const slot = place("Slot", printer, "slot");
    spool("one");
    spool("two");
    const two: ConvertInput = {
      items: [
        { text: "one", action: "existing", locationId: slot },
        { text: "two", action: "existing", locationId: slot },
      ],
    };
    expect(planLocationConvert(two).problems.map((p) => p.code)).toEqual(["slot_taken"]);
    refused(two, PROBLEMS);

    spool("Printer / Slot");
    const one: ConvertInput = { items: [{ text: "one", action: "existing", locationId: slot }] };
    expect(planLocationConvert(one).problems.map((p) => p.code)).toEqual(["slot_taken"]);
    refused(one, PROBLEMS);
  });

  it("when the slot is held by a demo spool", () => {
    const printer = place("Printer", null, "printer");
    const slot = place("Slot", printer, "slot");
    spool("Printer / Slot", "open", { isDemo: true });
    spool("one");
    const one: ConvertInput = { items: [{ text: "one", action: "existing", locationId: slot }] };
    expect(planLocationConvert(one).problems.map((p) => p.code)).toEqual(["slot_taken"]);
    refused(one, PROBLEMS);
  });

  it("when the path of a bag would be longer than 200", () => {
    const names = ["a".repeat(60), "b".repeat(60), "c".repeat(60), "d".repeat(10)];
    const deep = names.reduce<number | null>((parent, name) => place(name, parent), null)!;
    spool(pathOf(deep), "open", { storageMethod: "Vacuum" });
    const input: ConvertInput = { bagStorageMethods: ["Vacuum"] };
    expect(pathOf(deep).length).toBeLessThanOrEqual(200);
    expect(planLocationConvert(input).problems).toMatchObject([{ code: "path_too_long", text: null }]);
    refused(input, PROBLEMS);
  });

  it("when a write fails half way: the whole run is one transaction", () => {
    spool("Attic", "open", { storageMethod: "Vacuum" });
    spool("Cellar");
    const input: ConvertInput = {
      items: [
        { text: "Attic", action: "new_root" },
        { text: "Cellar", action: "new_root" },
      ],
      bagStorageMethods: ["Vacuum"],
    };
    const { fingerprint } = planLocationConvert(input);
    const before = dump();
    // the log line is the last write: the places, the links and the bag are written by then
    getSqlite().exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'audit down'); END;");
    expect(() => applyLocationConvert(input, fingerprint)).toThrow(/audit down/);
    getSqlite().exec("DROP TRIGGER fail_audit");
    expect(dump(), "a failed apply left something behind").toBe(before);
  });

  it("when an empty spool joins a held slot it is no problem: it does not hold the slot", () => {
    const printer = place("Printer", null, "printer");
    const slot = place("Slot", printer, "slot");
    spool("Printer / Slot");
    const used = spool("old", "empty");
    convert({ items: [{ text: "old", action: "existing", locationId: slot }] });
    expect(spoolRow(used).locationId).toBe(slot);
  });

  const long = Array.from({ length: 4 }, (_, i) => `${i}`.repeat(55)).join(" / ");
  it.each([
    ["a place below a slot", "Printer / Slot / Tray", "path", "under_slot"],
    ["a level longer than 60", `Attic / ${"n".repeat(61)}`, "path", "name"],
    ["an empty level", "Attic // Box", "path", "name"],
    ["a new root with a slash", "Attic / Box", "new_root", "name"],
    ["a path longer than 200", long, "path", "path_too_long"],
    ["an unknown place", "Attic", "existing", "unknown_location"],
  ] as const)("when the plan has %s", (_name, text, action, code) => {
    const printer = place("Printer", null, "printer");
    place("Slot", printer, "slot");
    const id = spool("x");
    getDb().update(schema.spools).set({ location: text }).where(eq(schema.spools.id, id)).run();
    const input: ConvertInput = { items: [{ text, action, locationId: action === "existing" ? 9999 : null }] };
    const plan = planLocationConvert(input);
    expect(plan.problems.map((p) => p.code)).toEqual([code]);
    // the refused text adds no place, not even its good upper levels
    expect(plan.newPlaces).toEqual([]);
    refused(input, PROBLEMS);
  });
});

describe("over the capability layer", () => {
  const run = (name: string, input: unknown) => execute(getCapability(name)!, input, { source: "mcp", actor: "agent-a" });

  it("previews and applies with codes only, and refuses a repeated apply as preview_stale", async () => {
    spool("Attic", "open", { storageMethod: "Vacuum" });
    const input = { items: [{ text: "Attic", action: "new_root" }], bag_storage_methods: ["Vacuum"] };
    const shown = await run("location_convert_preview", input);
    if (!shown.ok) throw new Error(shown.error.message);
    const preview = shown.value as { fingerprint: string; counts: unknown; problems: unknown[] };
    expect(preview.counts).toEqual({ new_places: 1, linked_spools: 1, bags: 1, kept_spools: 0 });
    expect(preview.problems).toEqual([]);

    const applied = await run("location_convert_apply", { ...input, fingerprint: preview.fingerprint });
    if (!applied.ok) throw new Error(applied.error.message);
    expect(spoolIdLeaks([shown.value, applied.value])).toEqual([]);

    const again = await run("location_convert_apply", { ...input, fingerprint: preview.fingerprint });
    expect(again).toMatchObject({ ok: false, error: { code: "preview_stale" } });
  });

  it("names the sealed spools that go into a slot, and leaves them sealed", async () => {
    const printer = place("Printer", null, "printer");
    const slot = place("Slot", printer, "slot");
    const other = place("Other slot", printer, "slot");
    const sealed = spool("one", "sealed");
    spool("two", "open");
    spool("three", "sealed");
    const items = [
      { text: "one", action: "existing", location_id: slot },
      { text: "two", action: "existing", location_id: other },
      { text: "three", action: "new_root" },
    ];
    const shown = await run("location_convert_preview", { items });
    if (!shown.ok) throw new Error(shown.error.message);
    const preview = shown.value as { plan: { sealed_in_slots: unknown }; fingerprint: string };
    // the open one and the one that goes to a room are not named
    expect(preview.plan.sealed_in_slots).toEqual([{ spool_code: codeOf(sealed), path: "Printer / Slot" }]);
    const applied = await run("location_convert_apply", { items, fingerprint: preview.fingerprint });
    expect(applied.ok).toBe(true);
    expect(spoolRow(sealed)).toMatchObject({ status: "sealed", locationId: slot, openedAt: null });
  });

  it("answers rule_violation for an unknown text", async () => {
    const r = await run("location_convert_preview", { items: [{ text: "Nowhere", action: "new_root" }] });
    expect(r).toMatchObject({ ok: false, error: { code: "rule_violation" } });
  });

  it("writes the history with the source and the actor of the call", async () => {
    const id = spool("Attic");
    const input = { items: [{ text: "Attic", action: "new_root" }] };
    const shown = await run("location_convert_preview", input);
    if (!shown.ok) throw new Error(shown.error.message);
    await run("location_convert_apply", { ...input, fingerprint: (shown.value as { fingerprint: string }).fingerprint });
    expect(movesOf(id).at(-1)).toMatchObject({ source: "mcp", actor: "agent-a" });
  });

  it("a text link done by hand in the meantime is stale", async () => {
    const id = spool("Attic");
    const input = { items: [{ text: "Attic", action: "new_root" }] };
    const shown = await run("location_convert_preview", input);
    if (!shown.ok) throw new Error(shown.error.message);
    setSpoolLocation(getDb(), id, { locationId: place("Shed") });
    const r = await run("location_convert_apply", { ...input, fingerprint: (shown.value as { fingerprint: string }).fingerprint });
    expect(r).toMatchObject({ ok: false, error: { code: "preview_stale" } });
  });
});
