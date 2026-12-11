import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

// Migration 0005 (the prints table): every existing print_use event becomes its own print. The migration is run on a
// raw database that stands at 0004, with the SQL files of the drizzle folder, so the old rows are the real old shape.

const DRIZZLE = path.resolve(import.meta.dirname, "..", "drizzle");

function statements(file: string): string[] {
  return fs
    .readFileSync(path.join(DRIZZLE, file), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
}

function runFile(db: Database.Database, file: string) {
  for (const sql of statements(file)) db.exec(sql);
}

/** A database standing at 0004, with spool events of the old shape. The foreign keys are off: only the event table matters here. */
function atOld(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = OFF");
  for (const f of [
    "0000_init.sql",
    "0001_fts.sql",
    "0002_mean_agent_brand.sql",
    "0003_structured_profile_fields.sql",
    "0004_good_cardiac.sql",
  ])
    runFile(db, f);
  return db;
}

function insertEvent(db: Database.Database, row: { id: number; spoolId: number; type: string; at: string; note: string | null }) {
  db.prepare("INSERT INTO spool_events (id, spool_id, type, at, note, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    row.id,
    row.spoolId,
    row.type,
    row.at,
    row.note,
    `${row.at}T10:00:00.000Z`,
  );
}

describe("migration 0005: prints", () => {
  it("makes every print_use event its own print, named by the old event note, and clears the note on the event", () => {
    const db = atOld();
    insertEvent(db, { id: 1, spoolId: 1, type: "print_use", at: "2026-01-05", note: "Tartó v2" });
    insertEvent(db, { id: 2, spoolId: 1, type: "print_use", at: "2026-01-06", note: null });
    runFile(db, "0005_prints_table.sql");

    const prints = db.prepare("SELECT id, name, note, failed FROM prints ORDER BY id").all();
    expect(prints).toEqual([
      { id: 1, name: "Tartó v2", note: null, failed: 0 },
      { id: 2, name: "", note: null, failed: 0 },
    ]);
    const events = db.prepare("SELECT id, print_id, note FROM spool_events ORDER BY id").all();
    expect(events).toEqual([
      { id: 1, print_id: 1, note: null },
      { id: 2, print_id: 2, note: null },
    ]);
  });

  it("leaves the other event types as they were: no print, the note kept", () => {
    const db = atOld();
    insertEvent(db, { id: 1, spoolId: 1, type: "measure", at: "2026-01-02", note: "mérés" });
    insertEvent(db, { id: 2, spoolId: 1, type: "print_use", at: "2026-01-03", note: "Kulcstartó" });
    runFile(db, "0005_prints_table.sql");

    const other = db.prepare("SELECT print_id, note FROM spool_events WHERE id = 1").get();
    expect(other).toEqual({ print_id: null, note: "mérés" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM prints").get()).toEqual({ n: 1 });
  });

  it("gives the next print an id above the backfilled ones (no collision with a later insert)", () => {
    const db = atOld();
    insertEvent(db, { id: 7, spoolId: 1, type: "print_use", at: "2026-01-05", note: "A" });
    runFile(db, "0005_prints_table.sql");
    const next = db.prepare("INSERT INTO prints (name) VALUES ('B')").run();
    expect(Number(next.lastInsertRowid)).toBeGreaterThan(7);
  });
});
