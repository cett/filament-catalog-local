// Pin of loadDemo (src/server/demo.ts), written on the code BEFORE the file is split into a folder. Written once by
// UPDATE_GOLDEN=1 and never edited.
//
// The golden "demo-load-dump.json" is the dump of EVERY table of the database after loadDemo (rows in rowid order, so the
// order of the `demos` array and of the purchase and event fixtures decides the ids and shows in the file) together with the
// row count of each table. SQL default timestamps are rewritten to "<sql-now>" (see db-dump.ts); every `new Date()` of the
// code loadDemo calls is fixed with vi.setSystemTime and stays visible. TZ is fixed to UTC.
//
// Branches NOT reachable by data (named, not left out silently):
//  - `d.prov ?? {}` in loadDemo: all seven demo profiles define `prov` although the type makes it optional, so the `{}` arm
//    cannot be reached without changing the code. A moved copy keeps the `??`.
// The cells of removeDemo and hasDemo are in demo-remove-pin.test.ts (a separate database: the ids are AUTOINCREMENT, so
// cells that delete rows cannot share a database with the dump of a fresh load).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadDemo, removeDemo } from "@/server/demo";
import { FIXED_CLOCK, dumpAll, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

describe("loadDemo", () => {
  it("fills every table with exactly the rows of the golden, in order", () => {
    const empty = dumpAll();
    expect(Object.values(empty.counts).reduce((a, b) => a + b, 0)).toBe(0);
    const summary = loadDemo();
    pinJson(GOLDEN_DIR, "demo-load-dump", { summary, ...dumpAll() });
    // a second call finds the demo rows and returns null without touching anything
    const after = JSON.stringify(dumpAll());
    expect(loadDemo()).toBeNull();
    expect(JSON.stringify(dumpAll())).toBe(after);
    // removing the demo again leaves every table as it was in the empty database; only the audit log keeps its rows
    removeDemo();
    const removed = dumpAll();
    for (const [table, rows] of Object.entries(empty.tables)) {
      if (table !== "audit_events") expect(removed.tables[table], table).toEqual(rows);
    }
    // the 16 profile rows of the load, one row for the load and one for the removal
    expect(removed.counts.audit_events).toBe(18);
  });
});
