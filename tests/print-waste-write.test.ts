import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange } from "@/server/stock";
import { addPrintEntry, type PrintEntryInput } from "@/server/stock/print-entry";
import { updatePrintFacts } from "@/server/stock/prints";
import { FAIL_REASONS } from "@/server/stock/print-waste";
import type { SpoolEventChange } from "@/server/stock/spool-event-update";
import { deleteSpool, mergePrints } from "@/server/stock/spools";
import { profile } from "./helpers";

// The write paths of a print's waste grams and failure reason: every path stores what the rules allow, a refused value leaves
// nothing written, and no path loses waste that was recorded. The rules themselves are pinned in print-waste.test.ts.

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

const db = () => getDb();

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
});

const printsAll = () => db().select().from(schema.prints).orderBy(schema.prints.id).all();
const eventsAll = () => db().select().from(schema.spoolEvents).orderBy(schema.spoolEvents.id).all();
const spoolsAll = () => db().select().from(schema.spools).orderBy(schema.spools.id).all();
const factsOf = (printId: number) => {
  const p = db().select().from(schema.prints).where(eq(schema.prints.id, printId)).get();
  return { wasteG: p?.wasteG, failReason: p?.failReason };
};
const snapshot = () => ({ prints: printsAll(), events: eventsAll(), spools: spoolsAll() });

let sku = 0;
function spool() {
  sku += 1;
  return addSpool(createProfile(profile({ sku: `PWW-${sku}` })), { ...noSpool }).id;
}

const printUse = (over: Record<string, unknown>) =>
  ({ ...noEv, type: "print_use", at: "2026-08-01", usedG: "40", note: "Part", ...over }) as never;

/** One print of one event on the spool; returns the print's id. */
function print(spoolId: number, over: Record<string, unknown> = {}) {
  addSpoolEvent(spoolId, printUse(over));
  return printsAll().at(-1)?.id as number;
}

const entry = (lines: { spoolId: number; usedG: number }[], over: Partial<PrintEntryInput> = {}) =>
  addPrintEntry({ name: "Part", at: "2026-08-01", lines, ...over });

const facts = (p: Partial<Parameters<typeof updatePrintFacts>[2]> = {}) => ({ name: "Part", note: null, failed: false, ...p });

describe("a new print from a spool event", () => {
  it("keeps the waste of a successful print, up to all of its grams", () => {
    const sp = spool();
    expect(factsOf(print(sp, { printWasteG: "12,5" }))).toEqual({ wasteG: 12.5, failReason: null });
    expect(factsOf(print(sp, { printWasteG: "40" }))).toEqual({ wasteG: 40, failReason: null });
    expect(factsOf(print(sp))).toEqual({ wasteG: null, failReason: null });
  });

  it("keeps each of the known reasons of a failed print", () => {
    const sp = spool();
    for (const reason of FAIL_REASONS) {
      expect(factsOf(print(sp, { printFailed: true, printFailReason: reason }))).toEqual({ wasteG: null, failReason: reason });
    }
  });

  it.each([
    ["more waste than the print used", { printWasteG: "41" }, /prints\.error\.wasteRange/],
    ["negative waste", { printWasteG: "-1" }, /validation\.min/],
    ["waste on a failed print", { printWasteG: "5", printFailed: true }, /prints\.error\.wasteOnFailed/],
    ["a reason on a successful print", { printFailReason: "clog" }, /prints\.error\.reasonOnSuccess/],
    ["an unknown reason", { printFailReason: "gremlins", printFailed: true }, /prints\.error\.reasonUnknown/],
  ])("refuses %s and writes nothing", (_, over, message) => {
    const sp = spool();
    const before = snapshot();
    expect(() => addSpoolEvent(sp, printUse(over))).toThrow(message);
    expect(snapshot()).toEqual(before);
  });

  it("an event that is no print ignores the waste and the reason", () => {
    const sp = spool();
    addSpoolEvent(sp, { ...noEv, type: "measure", at: "2026-08-01", remainingG: "500", printWasteG: "5000", printFailReason: "clog" });
    expect(printsAll()).toEqual([]);
    expect(eventsAll()).toHaveLength(1);
  });
});

describe("a print on several spools", () => {
  it("checks the waste against the sum of the lines, whatever the last bits of the decimals say", () => {
    const [a, b] = [spool(), spool()];
    const lines = [
      { spoolId: a, usedG: 0.1 },
      { spoolId: b, usedG: 0.2 },
    ];
    expect(factsOf(entry(lines, { wasteG: "0.3" }))).toEqual({ wasteG: 0.3, failReason: null });
    // more than either line alone, within the sum
    expect(factsOf(entry(lines, { wasteG: 0.25 }))).toEqual({ wasteG: 0.25, failReason: null });
  });

  it("refuses more waste than all lines together and writes nothing", () => {
    const [a, b] = [spool(), spool()];
    const before = snapshot();
    const lines = [
      { spoolId: a, usedG: 30 },
      { spoolId: b, usedG: 20 },
    ];
    expect(() => entry(lines, { wasteG: 51 })).toThrow(/prints\.error\.wasteRange/);
    expect(snapshot()).toEqual(before);
  });

  it("keeps the reason of a failed print once, on the print", () => {
    const id = entry(
      [
        { spoolId: spool(), usedG: 30 },
        { spoolId: spool(), usedG: 20 },
      ],
      { failed: true, failReason: "adhesion" },
    );
    expect(factsOf(id)).toEqual({ wasteG: null, failReason: "adhesion" });
    expect(printsAll()).toHaveLength(1);
  });
});

describe("editing a print's facts", () => {
  it("a change that names neither keeps them, null clears them", () => {
    const id = print(spool(), { printWasteG: "10" });
    updatePrintFacts(db(), id, facts({ name: "Renamed" }));
    expect(factsOf(id)).toEqual({ wasteG: 10, failReason: null });
    updatePrintFacts(db(), id, facts({ wasteG: null }));
    expect(factsOf(id)).toEqual({ wasteG: null, failReason: null });

    const bad = print(spool(), { printFailed: true, printFailReason: "clog" });
    updatePrintFacts(db(), bad, facts({ failed: true }));
    expect(factsOf(bad)).toEqual({ wasteG: null, failReason: "clog" });
    updatePrintFacts(db(), bad, facts({ failed: true, failReason: null }));
    expect(factsOf(bad)).toEqual({ wasteG: null, failReason: null });
  });

  it("a flipped flag clears the column that no longer applies, also when the change does not name it", () => {
    const id = print(spool(), { printWasteG: "10" });
    updatePrintFacts(db(), id, facts({ failed: true }));
    expect(factsOf(id)).toEqual({ wasteG: null, failReason: null });
    updatePrintFacts(db(), id, facts({ failed: true, failReason: "design" }));
    updatePrintFacts(db(), id, facts());
    expect(factsOf(id)).toEqual({ wasteG: null, failReason: null });
  });

  it("checks a new figure against the grams of all events of the print, and leaves the print as it was when refused", () => {
    const id = entry([
      { spoolId: spool(), usedG: 30 },
      { spoolId: spool(), usedG: 20 },
    ]);
    updatePrintFacts(db(), id, facts({ wasteG: 50 }));
    const before = printsAll();
    expect(() => updatePrintFacts(db(), id, facts({ name: "Other", wasteG: 50.5 }))).toThrow(/prints\.error\.wasteRange/);
    expect(printsAll()).toEqual(before);
  });

  it("saves a stored figure that is over the total again, after a spool of the print was deleted", () => {
    const [a, b] = [spool(), spool()];
    const id = entry(
      [
        { spoolId: a, usedG: 30 },
        { spoolId: b, usedG: 20 },
      ],
      { wasteG: 45 },
    );
    deleteSpool(b);
    updatePrintFacts(db(), id, facts({ name: "Renamed", wasteG: 45 }));
    expect(factsOf(id)).toEqual({ wasteG: 45, failReason: null });
    expect(() => updatePrintFacts(db(), id, facts({ wasteG: 44 }))).toThrow(/prints\.error\.wasteRange/);
  });
});

describe("merging prints loses no waste", () => {
  it("a successful target takes all grams of a failed source, and what the others wasted", () => {
    const sp = spool();
    const target = print(sp, { usedG: "40", printWasteG: "4" });
    const failed = print(sp, { usedG: "25", printFailed: true, printFailReason: "clog" });
    const ok = print(sp, { usedG: "30", printWasteG: "3" });
    const clean = print(sp, { usedG: "100" });
    mergePrints(db(), target, [failed, ok, clean]);
    expect(printsAll().map((p) => p.id)).toEqual([target]);
    expect(factsOf(target)).toEqual({ wasteG: 32, failReason: null });
  });

  it("a successful source counts no more than its grams", () => {
    const [a, b] = [spool(), spool()];
    const target = print(a, { usedG: "10" });
    const source = entry(
      [
        { spoolId: a, usedG: 30 },
        { spoolId: b, usedG: 20 },
      ],
      { wasteG: 45 },
    );
    deleteSpool(b);
    mergePrints(db(), target, [source]);
    expect(factsOf(target)).toEqual({ wasteG: 30, failReason: null });
  });

  it("stores the sum of decimals rounded, and no figure when nothing was wasted", () => {
    const sp = spool();
    const target = print(sp, { printWasteG: "0.1" });
    mergePrints(db(), target, [print(sp, { printWasteG: "0.2" })]);
    expect(factsOf(target).wasteG).toBe(0.3);

    const clean = print(sp, { printWasteG: "0" });
    mergePrints(db(), clean, [print(sp)]);
    expect(factsOf(clean)).toEqual({ wasteG: null, failReason: null });
  });

  it("a failed target keeps its own reason and no waste figure", () => {
    const sp = spool();
    const target = print(sp, { printFailed: true, printFailReason: "design" });
    const failed = print(sp, { printFailed: true, printFailReason: "clog" });
    mergePrints(db(), target, [failed, print(sp, { printWasteG: "5" })]);
    expect(factsOf(target)).toEqual({ wasteG: null, failReason: "design" });
  });

  it("a failed target without a reason takes the first one the sources name, in the order given", () => {
    const sp = spool();
    const target = print(sp, { printFailed: true });
    const second = print(sp, { printFailed: true, printFailReason: "clog" });
    const none = print(sp, { printFailed: true });
    const first = print(sp, { printFailed: true, printFailReason: "stopped" });
    mergePrints(db(), target, [none, first, second]);
    expect(factsOf(target)).toEqual({ wasteG: null, failReason: "stopped" });
  });
});

describe("the event form's later writes", () => {
  const run = (spoolId: number, change: SpoolEventChange) =>
    applySpoolEventChange(spoolId, change, planSpoolEventChange(spoolId, change).fingerprint);
  const add = (over: Record<string, unknown>): SpoolEventChange => ({ kind: "add", input: printUse(over) });
  const edit = (eventId: number, over: Record<string, unknown>): SpoolEventChange => ({
    kind: "edit",
    eventId,
    input: printUse(over),
  });

  it("a back-dated event writes its print with the waste or the reason", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    run(sp, add({ note: "Earlier", printWasteG: "7" }));
    run(sp, add({ note: "Failed", printFailed: true, printFailReason: "spaghetti" }));
    expect(printsAll().map((p) => [p.name, p.wasteG, p.failReason])).toEqual([
      ["Part", null, null],
      ["Earlier", 7, null],
      ["Failed", null, "spaghetti"],
    ]);
  });

  it("the summary already refuses a waste or a reason the save would refuse", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    expect(() => planSpoolEventChange(sp, add({ printWasteG: "41" }))).toThrow(/prints\.error\.wasteRange/);
    expect(() => planSpoolEventChange(sp, add({ printFailReason: "clog" }))).toThrow(/prints\.error\.reasonOnSuccess/);
  });

  it("a confirmed summary does not save another waste figure than it was made for", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    const { fingerprint } = planSpoolEventChange(sp, add({ printWasteG: "7" }));
    const before = snapshot();
    expect(() => applySpoolEventChange(sp, add({ printWasteG: "8" }), fingerprint)).toThrow(/stock\.error\.eventPlanChanged/);
    expect(snapshot()).toEqual(before);
  });

  it("an event that becomes a print creates it with both", () => {
    const sp = spool();
    addSpoolEvent(sp, { ...noEv, type: "measure", at: "2026-08-01", remainingG: "500" });
    run(sp, edit(eventsAll()[0].id, { printWasteG: "6" }));
    expect(printsAll().map((p) => [p.wasteG, p.failReason])).toEqual([[6, null]]);
  });

  it("an edit of a print's event leaves the print's facts alone, also when its grams drop below the waste", () => {
    const sp = spool();
    const id = print(sp, { printWasteG: "30" });
    run(sp, edit(eventsAll()[0].id, { usedG: "10", printWasteG: "99", printFailReason: "clog" }));
    expect(eventsAll()[0].deltaG).toBe(-10);
    expect(factsOf(id)).toEqual({ wasteG: 30, failReason: null });
  });
});
