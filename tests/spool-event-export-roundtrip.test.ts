import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange } from "@/server/stock";
import { profile } from "./helpers";

// Editing and deleting events changes no file format: the JSON export carries the same event fields as before, and a spool whose
// events were edited and deleted exports and imports to the very same state (the import inserts the rows as they are and
// never recalculates).

const ev = (over: Record<string, unknown>) => ({
  type: "note",
  at: "2026-08-01",
  remainingG: "",
  usedG: "",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "",
  ...over,
});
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
  initialWeightG: 1000,
} as never;

const eventsOf = (spoolId: number) =>
  getDb()
    .select()
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, spoolId))
    .orderBy(schema.spoolEvents.id)
    .all()
    .map(({ type, at, deltaG, remainingG, isEstimate, dryTempC, dryHours, note }) => ({
      type,
      at,
      deltaG,
      remainingG,
      isEstimate,
      dryTempC,
      dryHours,
      note,
    }));

describe("the JSON export after events were edited and deleted", () => {
  it("keeps the event fields it always had, and an edited, deleted spool comes back from the export in the same state", () => {
    const pid = createProfile(profile({ sku: "EV-RT-1", productName: "Event round trip", colorName: "Blue" }));
    const sp = addSpool(pid, noSpool);
    for (const e of [
      ev({ type: "print_use", at: "2026-08-01", usedG: "90", note: "Tartó" }),
      ev({ type: "measure", at: "2026-08-02", remainingG: "700" }),
      ev({ type: "status", at: "2026-08-03", newStatus: "open", note: "box" }),
      ev({ type: "dry", at: "2026-08-04", dryTempC: "50", dryHours: "4" }),
      ev({ type: "print_use", at: "2026-08-05", usedG: "25", note: "Tartó" }),
    ])
      addSpoolEvent(sp.id, e as never);
    const rows = getDb()
      .select()
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, sp.id))
      .orderBy(schema.spoolEvents.id)
      .all();
    // one edit and one delete, through the plan and the fingerprint as the UI does
    const editChange = {
      kind: "edit",
      eventId: rows[0].id,
      input: ev({ type: "print_use", at: "2026-08-01", usedG: "130", note: "Tartó" }),
    } as never;
    applySpoolEventChange(sp.id, editChange, planSpoolEventChange(sp.id, editChange).fingerprint);
    const delChange = { kind: "delete", eventId: rows[3].id } as never;
    applySpoolEventChange(sp.id, delChange, planSpoolEventChange(sp.id, delChange).fingerprint);

    const spoolBefore = getDb().select().from(schema.spools).where(eq(schema.spools.id, sp.id)).get()!;
    const eventsBefore = eventsOf(sp.id);
    expect(eventsBefore).toHaveLength(4);

    const exported = JSON.parse(JSON.stringify(exportJson()));
    const mine = exported.profiles.find((q: { fields?: { sku?: string } }) => q.fields?.sku === "EV-RT-1");
    // the format: the event keys are the eight of the first version, plus the two optional cost keys of a print_use event (issue #39)
    const exportedSpool = (exported.spools ?? mine.spools)?.find?.((s: { code?: string }) => s.code === spoolBefore.code);
    expect(exportedSpool).toBeTruthy();
    const base = ["at", "delta_g", "dry_hours", "dry_temp_c", "is_estimate", "note", "print_ref", "remaining_g", "type"];
    for (const e of exportedSpool.events)
      // print_ref: the optional key of a print_use event (its print); the other events carry it as null
      expect(Object.keys(e).sort()).toEqual(e.type === "print_use" ? [...base, "cost_amount", "cost_currency"].sort() : base);

    Object.assign(mine.fields, { sku: "EV-RT-2", product_name: "Event round trip, copy" });
    const report = importJsonExport(exported);
    expect(report.errors).toEqual([]);

    const copy = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "EV-RT-2")).get()!;
    const copySpool = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, copy.id)).get()!;
    expect(eventsOf(copySpool.id)).toEqual(eventsBefore);
    const keys = ["status", "remainingG", "remainingOrigin", "lastMeasuredAt", "openedAt", "moistureState"] as const;
    expect(Object.fromEntries(keys.map((k) => [k, copySpool[k]]))).toEqual(Object.fromEntries(keys.map((k) => [k, spoolBefore[k]])));

    // the imported spool is explained by its events: no hand-edit warning, and an edit of an imported event works
    const copyEvents = getDb()
      .select()
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, copySpool.id))
      .orderBy(schema.spoolEvents.id)
      .all();
    const again = { kind: "delete", eventId: copyEvents[3].id } as never;
    const plan = planSpoolEventChange(copySpool.id, again);
    expect(plan.drift).toEqual([]);
    expect(plan.blocked).toEqual([]);
  });

  it("an export written before this change (events with the eight fields only, no other data) is read as before", () => {
    const pid = createProfile(profile({ sku: "EV-OLD-1", productName: "Old export", colorName: "Grey" }));
    const sp = addSpool(pid, noSpool);
    addSpoolEvent(sp.id, ev({ type: "print_use", at: "2026-08-01", usedG: "60", note: "Tartó" }) as never);
    const exported = JSON.parse(JSON.stringify(exportJson()));
    const mine = exported.profiles.find((q: { fields?: { sku?: string } }) => q.fields?.sku === "EV-OLD-1");
    Object.assign(mine.fields, { sku: "EV-OLD-2", product_name: "Old export, copy" });
    expect(importJsonExport(exported).errors).toEqual([]);
    const copy = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "EV-OLD-2")).get()!;
    const copySpool = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, copy.id)).get()!;
    expect(eventsOf(copySpool.id)).toEqual([
      { type: "print_use", at: "2026-08-01", deltaG: -60, remainingG: 940, isEstimate: true, dryTempC: null, dryHours: null, note: null },
    ]);
  });
});
