import { eq } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import {
  addSpool,
  addSpoolEvent,
  applySpoolEventChange,
  deleteSpool,
  planSpoolEventChange,
  syncSpoolDrying,
  type SpoolEventChange,
} from "@/server/stock";
import { profile } from "./helpers";

// The drying cache of a spool (last_dried_at, last_dry_temp_c, last_dry_hours) is derived from its dry events by the same replay
// as every other managed field. These cells pin that: each way of writing an event keeps the cache equal to the latest dry
// event, and a static guard lists the files that may write the event table at all.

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
  const pid = createProfile(profile({ sku: `DRY-${++counter}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  for (const e of events) addSpoolEvent(sp.id, e as never);
  return { ...sp, pid };
}

const spoolRow = (id: number) => getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;
const eventRows = (spoolId: number) =>
  getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();
/** The three cache fields as stored now. */
const cache = (id: number) => {
  const r = spoolRow(id);
  return { lastDriedAt: r.lastDriedAt, lastDryTempC: r.lastDryTempC, lastDryHours: r.lastDryHours };
};

/** Plans and applies one change the way the summary and the confirmation do. */
function change(spoolId: number, c: SpoolEventChange) {
  const plan = planSpoolEventChange(spoolId, c);
  applySpoolEventChange(spoolId, c, plan.fingerprint);
}

describe("the drying cache follows the latest dry event", () => {
  it("a dry event sets it, and a later dry event replaces it", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-10", lastDryTempC: 60, lastDryHours: 6 });
  });

  it("an event of another type leaves it alone", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), ev({ type: "note", at: "2026-07-09", note: "x" })]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 50, lastDryHours: 4 });
  });

  it("a spool with no dry event has no cache", () => {
    const sp = spoolWith([ev({ type: "note", at: "2026-07-09", note: "x" })]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: null, lastDryTempC: null, lastDryHours: null });
  });

  it("on the same date the greater id is the latest", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-05", "45", "8")]);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 45, lastDryHours: 8 });
  });

  it("a back-dated dry event added through the summary does not override the later one", () => {
    const sp = spoolWith([dry("2026-07-10", "60", "6")]);
    change(sp.id, { kind: "add", input: dry("2026-07-05", "50", "4") as never });
    expect(eventRows(sp.id)).toHaveLength(2);
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-10", lastDryTempC: 60, lastDryHours: 6 });
  });

  it("editing the latest dry event's temperature re-derives the cache", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    const latest = eventRows(sp.id)[1];
    change(sp.id, { kind: "edit", eventId: latest.id, input: dry("2026-07-10", "65", "6") as never });
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-10", lastDryTempC: 65, lastDryHours: 6 });
  });

  it("changing a dry event's type away from dry falls back to the previous dry event", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    const latest = eventRows(sp.id)[1];
    change(sp.id, { kind: "edit", eventId: latest.id, input: ev({ type: "note", at: "2026-07-10", note: "not dried" }) as never });
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 50, lastDryHours: 4 });
  });

  it("changing a note into a dry event sets the cache from it", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), ev({ type: "note", at: "2026-07-12", note: "x" })]);
    const note = eventRows(sp.id)[1];
    change(sp.id, { kind: "edit", eventId: note.id, input: dry("2026-07-12", "70", "2") as never });
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-12", lastDryTempC: 70, lastDryHours: 2 });
  });

  it("changing the time of a dry event moves it in the order", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    const latest = eventRows(sp.id)[1];
    change(sp.id, { kind: "edit", eventId: latest.id, input: dry("2026-07-01", "60", "6") as never });
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 50, lastDryHours: 4 });
  });

  it("deleting the latest dry event falls back to the previous one", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    change(sp.id, { kind: "delete", eventId: eventRows(sp.id)[1].id });
    expect(cache(sp.id)).toEqual({ lastDriedAt: "2026-07-05", lastDryTempC: 50, lastDryHours: 4 });
  });

  it("deleting the only dry event empties the cache", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4")]);
    change(sp.id, { kind: "delete", eventId: eventRows(sp.id)[0].id });
    expect(cache(sp.id)).toEqual({ lastDriedAt: null, lastDryTempC: null, lastDryHours: null });
  });

  it("the cache is what the event list gives: a sync afterwards changes nothing", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6"), ev({ type: "note", at: "2026-07-11", note: "x" })]);
    const before = cache(sp.id);
    syncSpoolDrying(sp.id, getDb());
    expect(cache(sp.id)).toEqual(before);
  });

  it("deleting a spool leaves no event and no orphan behind", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4")]);
    deleteSpool(sp.id);
    const orphans = getSqlite().prepare("SELECT COUNT(*) AS n FROM spool_events WHERE spool_id = ?").get(sp.id) as { n: number };
    expect(orphans.n).toBe(0);
  });
});

describe("the JSON export and import", () => {
  it("the export carries no drying cache, and an imported copy gets the cache from its events", () => {
    const sp = spoolWith([dry("2026-07-05", "50", "4"), dry("2026-07-10", "60", "6")]);
    const exported = JSON.parse(JSON.stringify(exportJson()));
    const mine = exported.profiles.find((q: { fields?: { sku?: string } }) => q.fields?.sku === `DRY-${counter}`);
    expect(JSON.stringify(mine)).not.toMatch(/last_dried|last_dry_/);

    Object.assign(mine.fields, { sku: `DRY-COPY-${counter}`, product_name: "Drying copy" });
    expect(importJsonExport(exported).errors).toEqual([]);
    const copy = getDb()
      .select()
      .from(schema.materialProfiles)
      .where(eq(schema.materialProfiles.sku, `DRY-COPY-${counter}`))
      .get()!;
    const copySpool = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, copy.id)).get()!;
    expect(cache(copySpool.id)).toEqual(cache(sp.id));
    expect(cache(copySpool.id)).toEqual({ lastDriedAt: "2026-07-10", lastDryTempC: 60, lastDryHours: 6 });
  });
});

describe("the static guard: which files may write the event table", () => {
  const SRC = path.resolve(import.meta.dirname, "..", "src");
  // a write to the event table: insert, update or delete on it, through the schema table name or its alias in the stock modules
  const WRITE = /\.(insert|update|delete)\(\s*(schema|S)\.spoolEvents\b/;

  function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return sourceFiles(p);
      return e.name.endsWith(".ts") || e.name.endsWith(".tsx") ? [p] : [];
    });
  }

  // The merge of prints (spools.ts) re-points the printId of print_use events, and that is the only event column it writes. The
  // replay does not read printId (spool-state.ts reads the type, the date, the grams, the estimate flag, the status and the dry
  // fields), and the drying cache (lastDriedAt and the last dry values) comes from dry events only. So re-pointing a print leaves the
  // replayed spool state and the drying cache unchanged; prints-merge.test.ts pins this with a cell.
  // The two cost writers (issue #39) write only the cost columns of an existing print_use event, never a replay field: the
  // stored cost is not part of the state the replay derives, so they are listed here with that reason.
  it("only the replay writer, the event edit module, the JSON import and the two cost writers write spool events", () => {
    const writers = sourceFiles(SRC)
      .filter((f) => WRITE.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(SRC, f).split(path.sep).join("/"))
      .sort();
    expect(writers).toEqual([
      "db/print-cost-backfill.ts",
      "server/export/import-json.ts",
      "server/stock/fill-costs.ts",
      "server/stock/print-recalc.ts",
      "server/stock/spool-event-update.ts",
      "server/stock/spools.ts",
    ]);
  });
});
