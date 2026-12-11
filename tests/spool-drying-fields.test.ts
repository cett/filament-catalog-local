import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange, type SpoolEventChange } from "@/server/stock";
import { profile } from "./helpers";

// The drying fields (dry_temp_c, dry_hours) are kept only on dry events. The form prefills them from the profile for every event
// type, so the server empties them for any other type, both when an event is added and when it is edited. These cells pin that,
// and that the drying cache (last_dry_*) still follows dry events only.

const ev = (over: Record<string, unknown>) => ({
  type: "note",
  at: "2026-07-01",
  remainingG: "",
  usedG: "",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "",
  ...over,
});
const dry = (at: string, dryTempC: string, dryHours: string) => ev({ type: "dry", at, dryTempC, dryHours });

const noSpool = {
  status: "sealed",
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  moistureState: null,
  notes: null,
} as const;

let counter = 0;
/** A fresh spool (its own profile) with the given events recorded in order. */
function spoolWith(events: Record<string, unknown>[]) {
  const pid = createProfile(profile({ sku: `DRYF-${++counter}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  for (const e of events) addSpoolEvent(sp.id, e as never);
  return sp;
}

const eventRows = (spoolId: number) =>
  getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();
const cache = (id: number) => {
  const r = getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;
  return { lastDriedAt: r.lastDriedAt, lastDryTempC: r.lastDryTempC, lastDryHours: r.lastDryHours };
};
/** The drying fields of the stored rows, as they are kept. */
const driedFields = (spoolId: number) => eventRows(spoolId).map((r) => ({ type: r.type, dryTempC: r.dryTempC, dryHours: r.dryHours }));

/** Plans and applies one change the way the summary and the confirmation do. */
function change(spoolId: number, c: SpoolEventChange) {
  const plan = planSpoolEventChange(spoolId, c);
  applySpoolEventChange(spoolId, c, plan.fingerprint);
}

describe("the drying fields are stored on dry events only", () => {
  it("a measure event with prefilled drying values stores them empty", () => {
    const sp = spoolWith([ev({ type: "measure", at: "2026-07-05", remainingG: "800", dryTempC: "60", dryHours: "6" })]);
    expect(driedFields(sp.id)).toEqual([{ type: "measure", dryTempC: null, dryHours: null }]);
  });

  it("a print use, a status and a note with prefilled drying values store them empty", () => {
    const sp = spoolWith([
      ev({ type: "print_use", at: "2026-07-05", usedG: "20", note: "Tartó", dryTempC: "60", dryHours: "6" }),
      ev({ type: "status", at: "2026-07-06", newStatus: "open", dryTempC: "60", dryHours: "6" }),
      ev({ type: "note", at: "2026-07-07", note: "x", dryTempC: "60", dryHours: "6" }),
    ]);
    expect(driedFields(sp.id)).toEqual([
      { type: "print_use", dryTempC: null, dryHours: null },
      { type: "status", dryTempC: null, dryHours: null },
      { type: "note", dryTempC: null, dryHours: null },
    ]);
  });

  it("a dry event keeps its drying values", () => {
    const sp = spoolWith([dry("2026-07-05", "55", "4")]);
    expect(driedFields(sp.id)).toEqual([{ type: "dry", dryTempC: 55, dryHours: 4 }]);
  });

  it("a non-dry event does not move the drying cache", () => {
    const sp = spoolWith([
      dry("2026-07-05", "50", "4"),
      ev({ type: "measure", at: "2026-07-10", remainingG: "800", dryTempC: "70", dryHours: "2" }),
    ]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 50, lastDryHours: 4 });
  });

  it("editing a dry event into a measure empties its drying values", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4")]);
    const row = eventRows(sp.id)[0];
    change(sp.id, {
      kind: "edit",
      eventId: row.id,
      input: ev({ type: "measure", at: "2026-07-05", remainingG: "800", dryTempC: "50", dryHours: "4" }) as never,
    });
    expect(driedFields(sp.id)).toEqual([{ type: "measure", dryTempC: null, dryHours: null }]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: null, lastDryTempC: null, lastDryHours: null });
  });

  it("editing a measure into a dry event keeps the values entered in the form", () => {
    const sp = spoolWith([ev({ type: "measure", at: "2026-07-05", remainingG: "800" })]);
    const row = eventRows(sp.id)[0];
    change(sp.id, { kind: "edit", eventId: row.id, input: dry("2026-07-05", "60", "6") as never });
    expect(driedFields(sp.id)).toEqual([{ type: "dry", dryTempC: 60, dryHours: 6 }]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 60, lastDryHours: 6 });
  });

  it("editing a non-dry event with prefilled values leaves them empty", () => {
    const sp = spoolWith([ev({ type: "measure", at: "2026-07-05", remainingG: "800" })]);
    const row = eventRows(sp.id)[0];
    change(sp.id, {
      kind: "edit",
      eventId: row.id,
      input: ev({ type: "measure", at: "2026-07-05", remainingG: "790", dryTempC: "60", dryHours: "6" }) as never,
    });
    expect(driedFields(sp.id)).toEqual([{ type: "measure", dryTempC: null, dryHours: null }]);
  });
});
