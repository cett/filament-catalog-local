import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { listSpoolChoices } from "@/server/prints";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { addPrintEntry } from "@/server/stock/print-entry";
import { profile } from "./helpers";

// The multi-spool entry (issue #40, Q4b): one print on the spools of its lines, in one transaction. All or nothing.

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

function spoolWith(sku: string) {
  const pid = createProfile(profile({ sku }));
  return addSpool(pid, { ...noSpool }).id;
}

describe("the multi-spool entry: one print, one event per line, all or nothing", () => {
  it("writes one print with the name, note and flag given, and one print_use event per line on its spool", () => {
    const a = spoolWith("EN-1");
    const b = spoolWith("EN-2");
    const id = addPrintEntry(
      {
        name: "Tartó",
        at: "2026-08-01",
        note: "részben sikerült",
        failed: true,
        lines: [
          { spoolId: a, usedG: "10" },
          { spoolId: b, usedG: 20 },
        ],
      },
      db(),
    );

    expect(printsAll()).toEqual([expect.objectContaining({ id, name: "Tartó", note: "részben sikerült", failed: true })]);
    const events = eventsAll();
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.printId)).toEqual([id, id]);
    expect(events.map((e) => e.spoolId)).toEqual([a, b]);
    expect(events.map((e) => e.deltaG)).toEqual([-10, -20]);
    expect(events.every((e) => e.note === null)).toBe(true);
  });

  it("a refused line writes nothing: the print and the lines before it are rolled back", () => {
    const a = spoolWith("EN-3");
    const b = spoolWith("EN-4");
    // a later event on b: an entry dated earlier than it is refused (it needs the summary of the edit path)
    addSpoolEvent(b, { ...noEv, type: "print_use", at: "2026-08-10", usedG: "5", note: "Korábbi" } as never, db());
    const before = printsAll().map((p) => p.id);

    expect(() =>
      addPrintEntry(
        {
          name: "Új",
          at: "2026-08-01",
          lines: [
            { spoolId: a, usedG: "10" },
            { spoolId: b, usedG: "20" },
          ],
        },
        db(),
      ),
    ).toThrow();

    expect(printsAll().map((p) => p.id)).toEqual(before);
    expect(eventsAll().filter((e) => e.spoolId === a)).toHaveLength(0);
    expect(eventsAll().filter((e) => e.spoolId === b)).toHaveLength(1);
  });

  it("an unknown spool refuses the whole entry", () => {
    const a = spoolWith("EN-5");
    expect(() =>
      addPrintEntry(
        {
          name: "Nincs",
          at: "2026-08-01",
          lines: [
            { spoolId: a, usedG: "5" },
            { spoolId: 999999, usedG: "5" },
          ],
        },
        db(),
      ),
    ).toThrow();
    expect(printsAll()).toHaveLength(0);
    expect(eventsAll()).toHaveLength(0);
  });

  it("the input is checked: a name, at least one line, grams above zero and a spool on every line", () => {
    const a = spoolWith("EN-6");
    const ok = { name: "Jó", at: "2026-08-01", lines: [{ spoolId: a, usedG: "5" }] };
    expect(() => addPrintEntry({ ...ok, name: "   " }, db())).toThrow();
    expect(() => addPrintEntry({ ...ok, lines: [] }, db())).toThrow();
    expect(() => addPrintEntry({ ...ok, lines: [{ spoolId: a, usedG: "0" }] }, db())).toThrow();
    expect(() => addPrintEntry({ ...ok, lines: [{ spoolId: 0, usedG: "5" }] }, db())).toThrow();
    expect(printsAll()).toHaveLength(0);
  });
});

describe("the spool choices of the entry", () => {
  it("lists the spools that can take a print, labelled with their profile and code, and leaves out empty and discarded ones", () => {
    const live = spoolWith("EN-7");
    const gone = spoolWith("EN-8");
    db().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, gone)).run();
    const choices = listSpoolChoices(db());
    expect(choices.map((c) => c.id)).toEqual([live]);
    expect(choices[0]?.label).toContain("(");
  });
});
