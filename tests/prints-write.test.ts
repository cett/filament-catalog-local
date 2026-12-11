import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { deleteSpool } from "@/server/stock/spools";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange } from "@/server/stock";
import { pruneEmptyPrints, renamePrint, withPrintNames } from "@/server/stock/prints";
import type { SpoolEventChange } from "@/server/stock/spool-event-update";
import { readEventInput } from "@/server/spool-event-form";
import { profile } from "./helpers";

// A print_use event is one spool's share of a print. These cells pin the write paths: the print is created with the
// event, a rename keeps the print, and every deletion leaves no print without events.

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

// one database for the whole file: each cell starts with no spool, event or print left from the cell before
beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
});
const printsAll = () => db().select().from(schema.prints).orderBy(schema.prints.id).all();
const eventsOf = (spoolId: number) =>
  db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();

function spoolWith(sku: string) {
  const pid = createProfile(profile({ sku }));
  return addSpool(pid, { ...noSpool }).id;
}

const edit = (eventId: number, input: Record<string, unknown>): SpoolEventChange => ({ kind: "edit", eventId, input: input as never });
const del = (eventId: number): SpoolEventChange => ({ kind: "delete", eventId });
const run = (spoolId: number, change: SpoolEventChange) =>
  applySpoolEventChange(spoolId, change, planSpoolEventChange(spoolId, change).fingerprint);
const printUse = (over: Record<string, unknown>) => ({ ...noEv, type: "print_use", at: "2026-08-01", usedG: "40", ...over });

describe("a new print_use event creates its print", () => {
  it("writes the print with the name, the note and the failed flag, and the event points at it without a note", () => {
    const sp = spoolWith("PW-1");
    addSpoolEvent(sp, printUse({ usedG: 40, note: "Tartó v2", printNote: "PETG, 0.4", printFailed: true }) as never);
    expect(printsAll()).toEqual([expect.objectContaining({ name: "Tartó v2", note: "PETG, 0.4", failed: true })]);
    const [e] = eventsOf(sp);
    expect(e.printId).toBe(printsAll()[0].id);
    expect(e.note).toBeNull();
  });

  it("refuses a print without a name and writes nothing: no print, no event, no spool change", () => {
    const sp = spoolWith("PW-2");
    const before = eventsOf(sp).length;
    expect(() => addSpoolEvent(sp, printUse({ usedG: 40, note: null }) as never)).toThrow();
    expect(printsAll()).toEqual([]);
    expect(eventsOf(sp).length).toBe(before);
  });

  it("does not keep a print note or a failed flag on the other event types", () => {
    const sp = spoolWith("PW-3");
    addSpoolEvent(sp, { ...noEv, type: "note", at: "2026-08-02", note: "tiszta", printNote: "nem kell", printFailed: true } as never);
    expect(printsAll()).toEqual([]);
    expect(eventsOf(sp)[0].note).toBe("tiszta");
  });
});

describe("the used form: its name field is the print's name, its note and failed box are the print's own", () => {
  const usedForm = (fields: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ type: "print_use", at: "2026-08-03", usedG: "12", newStatus: "", ...fields })) fd.append(k, v);
    return readEventInput(fd, "2026-08-03");
  };

  it("a checked box and a note make a failed print with that note", () => {
    const sp = spoolWith("PW-11");
    addSpoolEvent(sp, usedForm({ note: "Csavarkulcs", printNote: "három", printFailed: "on" }) as never);
    expect(printsAll()).toEqual([expect.objectContaining({ name: "Csavarkulcs", note: "három", failed: true })]);
  });

  it("an empty box and no note make a print that did not fail, with no note", () => {
    const sp = spoolWith("PW-12");
    addSpoolEvent(sp, usedForm({ note: "Csavarkulcs" }) as never);
    expect(printsAll()).toEqual([expect.objectContaining({ name: "Csavarkulcs", note: null, failed: false })]);
  });
});

describe("the event apply: a rename keeps the print, a deletion removes the print it leaves empty", () => {
  it("renaming a print_use event renames its print and leaves the note and failed flag as they are", () => {
    const sp = spoolWith("PW-4");
    addSpoolEvent(sp, printUse({ note: "Régi név", printNote: "megjegyzés", printFailed: true }) as never);
    const [e] = eventsOf(sp);
    run(sp, edit(e.id, printUse({ note: "Új név" })));
    expect(printsAll()).toEqual([expect.objectContaining({ name: "Új név", note: "megjegyzés", failed: true })]);
    expect(eventsOf(sp)[0].printId).toBe(printsAll()[0].id);
  });

  it("deleting the only event of a print removes the print", () => {
    const sp = spoolWith("PW-5");
    addSpoolEvent(sp, printUse({ note: "Egy" }) as never);
    run(sp, del(eventsOf(sp)[0].id));
    expect(printsAll()).toEqual([]);
  });

  it("changing a print_use event to another type removes its print, and keeps the note on the new type", () => {
    const sp = spoolWith("PW-6");
    addSpoolEvent(sp, printUse({ note: "Átíródik" }) as never);
    const [e] = eventsOf(sp);
    run(sp, edit(e.id, { ...noEv, type: "note", at: "2026-08-01", note: "megjegyzés lett" }));
    expect(printsAll()).toEqual([]);
    expect(eventsOf(sp)[0]).toMatchObject({ type: "note", printId: null, note: "megjegyzés lett" });
  });

  it("changing a measurement into a print_use event creates its print with the name typed", () => {
    const sp = spoolWith("PW-7");
    addSpoolEvent(sp, { ...noEv, type: "measure", at: "2026-08-01", remainingG: 800 } as never);
    const [e] = eventsOf(sp);
    run(sp, edit(e.id, printUse({ note: "Lett nyomtatás", usedG: "20" })));
    expect(printsAll()).toEqual([expect.objectContaining({ name: "Lett nyomtatás" })]);
    expect(eventsOf(sp)[0]).toMatchObject({ type: "print_use", printId: printsAll()[0].id, note: null });
  });
});

// Rick C1 (report/verdict-filament-40-q1): a print stored without a name (an event from before the prints, or an emptied name) must
// stay editable, so an edit of its date goes through with the name still empty. An ADD of an unnamed print is still refused.
describe("an unnamed print: its event can be edited, a new one cannot be added without a name", () => {
  it("editing the date of a print_use event whose print has no name keeps the print unnamed", () => {
    const sp = spoolWith("PW-20");
    addSpoolEvent(sp, printUse({ note: "Eredeti" }) as never);
    const [e] = eventsOf(sp);
    renamePrint(db(), printsAll()[0].id, "");
    run(sp, edit(e.id, printUse({ note: "", at: "2026-08-03" })));
    expect(printsAll()).toEqual([expect.objectContaining({ name: "" })]);
    const [after] = eventsOf(sp);
    expect(after.at.slice(0, 10)).toBe("2026-08-03");
    expect(after).toMatchObject({ type: "print_use", printId: printsAll()[0].id });
  });

  it("the plan of an ADD with no print name is refused, and the plan of an edit with none is not", () => {
    const sp = spoolWith("PW-21");
    expect(() => planSpoolEventChange(sp, { kind: "add", input: printUse({ note: "" }) } as never)).toThrow();
    addSpoolEvent(sp, printUse({ note: "Van" }) as never);
    const [e] = eventsOf(sp);
    expect(() => planSpoolEventChange(sp, edit(e.id, printUse({ note: "" })))).not.toThrow();
  });

  it("an edit that makes a NEW print (a measurement turned into print_use) refuses an empty name and writes nothing", () => {
    const sp = spoolWith("PW-22");
    addSpoolEvent(sp, { ...noEv, type: "measure", at: "2026-08-01", remainingG: 800 } as never);
    const [e] = eventsOf(sp);
    expect(() => planSpoolEventChange(sp, edit(e.id, printUse({ note: "" })))).toThrow();
    expect(printsAll()).toEqual([]);
    expect(eventsOf(sp)[0].type).toBe("measure");
  });
});

describe("the prints left without events are removed by every deletion path", () => {
  it("deleting a spool removes the prints of its events", () => {
    const sp = spoolWith("PW-8");
    addSpoolEvent(sp, printUse({ note: "A" }) as never);
    addSpoolEvent(sp, printUse({ note: "B", at: "2026-08-02" }) as never);
    expect(printsAll()).toHaveLength(2);
    deleteSpool(sp);
    expect(printsAll()).toEqual([]);
  });

  it("pruneEmptyPrints keeps the prints that still have an event", () => {
    const sp = spoolWith("PW-9");
    addSpoolEvent(sp, printUse({ note: "Marad" }) as never);
    addSpoolEvent(sp, printUse({ note: "Ősz", at: "2026-08-02" }) as never);
    const [gone] = eventsOf(sp).slice(1);
    db().delete(schema.spoolEvents).where(eq(schema.spoolEvents.id, gone.id)).run();
    pruneEmptyPrints(db());
    expect(printsAll().map((p) => p.name)).toEqual(["Marad"]);
  });
});

describe("the read view: a print_use event shows its print's name as its note", () => {
  it("returns the name for print_use rows and leaves the other rows alone", () => {
    const sp = spoolWith("PW-10");
    addSpoolEvent(sp, printUse({ note: "Kulcstartó" }) as never);
    addSpoolEvent(sp, { ...noEv, type: "note", at: "2026-08-02", note: "szöveg" } as never);
    const rows = withPrintNames(db(), eventsOf(sp));
    expect(rows.map((r) => r.note)).toEqual(["Kulcstartó", "szöveg"]);
    // the stored row keeps no note on the print_use event
    expect(eventsOf(sp)[0].note).toBeNull();
  });
});
