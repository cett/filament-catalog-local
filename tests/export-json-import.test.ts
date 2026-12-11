import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { addNote, createProfile, savePrintProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";

const spoolValues = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: 800,
  remainingOrigin: "measured",
  receivedAt: null,
  openedAt: null,
  location: "Shelf 2",
  storageMethod: "box",
  code: null,
  notes: null,
} as never;

describe("importJsonExport: an export read back in restores a profile with its children", () => {
  it("a profile under a new SKU and name comes back with its note, print profile, spool and spool event", () => {
    const pid = createProfile(profile({ sku: "ROUND-1", productName: "Round trip", colorName: "Teal" }));
    addNote(pid, { body: "dried four hours before printing", notedAt: "2026-03-01T10:00" });
    savePrintProfile(pid, { name: "Standard", nozzleDiameterMm: "0.4", settings: { layer: 0.2 } } as never);
    const spool = addSpool(pid, spoolValues);
    addSpoolEvent(spool.id, {
      remainingG: null,
      usedG: 120,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
      note: "Tartó",
      type: "print_use",
      at: "2026-03-02",
    } as never);

    // the import matches an existing profile by SKU and name: a copy must differ in both to be created
    const exported = JSON.parse(JSON.stringify(exportJson()));
    for (const q of exported.profiles)
      if (q.fields?.sku === "ROUND-1") Object.assign(q.fields, { sku: "ROUND-2", product_name: "Round trip, copy" });
    const report = importJsonExport(exported);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    expect(report.spools).toBe(1);

    const db = getDb();
    const copy = db.select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "ROUND-2")).all();
    expect(copy).toHaveLength(1);
    const cid = copy[0].id;
    expect(
      db
        .select()
        .from(schema.notes)
        .where(eq(schema.notes.profileId, cid))
        .all()
        .map((n) => n.body),
    ).toEqual(["dried four hours before printing"]);
    expect(
      db
        .select()
        .from(schema.printProfiles)
        .where(eq(schema.printProfiles.profileId, cid))
        .all()
        .map((p) => p.name),
    ).toEqual(["Standard"]);
    const spools = db.select().from(schema.spools).where(eq(schema.spools.profileId, cid)).all();
    expect(spools).toHaveLength(1);
    const events = db.select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spools[0].id)).all();
    expect(events.map((e) => e.type)).toEqual(["print_use"]);
    expect(events.map((e) => Math.abs(e.deltaG ?? 0))).toEqual([120]);
  });
});
