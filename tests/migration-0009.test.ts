import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0009 (the source and the actor of an audit row, `audit_events.source` and `.actor`) on a database that was migrated
// to 0008 and holds audit rows. The upgrade is additive: every row stays as it was, reads as `ui` and has no actor. The source
// is limited to the three surfaces by a CHECK, and the index of the source exists. Standalone connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const JOURNAL = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const TAG_0009 = JOURNAL.entries[9].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0009-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the migrations folder that stops after the entry with index `last` (the journal is cut, the rest is not seen). */
function folderUpTo(last: number): string {
  const out = path.join(dir, `migrations-to-${last}`);
  fs.mkdirSync(path.join(out, "meta"), { recursive: true });
  const journal = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  journal.entries = journal.entries.filter((e) => e.idx <= last);
  fs.writeFileSync(path.join(out, "meta", "_journal.json"), JSON.stringify(journal));
  for (const e of journal.entries) fs.copyFileSync(path.join(REAL, `${e.tag}.sql`), path.join(out, `${e.tag}.sql`));
  return out;
}

const open = (name: string) => new Database(path.join(dir, name));
type Col = { name: string; type: string; notnull: number; dflt_value: string | null };
const columns = (db: Database.Database) => db.prepare("PRAGMA table_info(audit_events)").all() as Col[];

/** A 0008 database with two audit rows, written the way the 0008 code wrote them (no source, no actor). */
function oldDatabase(): Database.Database {
  const db = open("old.db");
  migrate(drizzle(db), { migrationsFolder: folderUpTo(8) });
  const ins = db.prepare("INSERT INTO audit_events (entity, entity_id, action, summary, at) VALUES (?,?,?,?,?)");
  ins.run("profile", 1, "create", "Created a profile", "2026-03-01T10:00:00.000Z");
  ins.run("system", null, "csv-import", "Imported a file", "2026-03-02T11:30:00.000Z");
  return db;
}

describe("migration 0009: the source and the actor of an audit row", () => {
  it("is additive: two ADD COLUMN and an index, no table rebuild and no data change", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0009}.sql`), "utf8");
    expect(sql).toMatch(/ALTER TABLE `audit_events` ADD `source` text DEFAULT 'ui' NOT NULL/);
    expect(sql).toMatch(/ALTER TABLE `audit_events` ADD `actor` text;/);
    expect(sql).toMatch(/CREATE INDEX `ae_source_idx` ON `audit_events` \(`source`,`id`\);/);
    expect(sql).not.toMatch(/DROP TABLE|INSERT INTO|UPDATE |DELETE FROM/i);
  });

  it("upgrades a 0008 database: every old row is kept, reads as ui and has no actor", () => {
    const db = oldDatabase();
    const before = db.prepare("SELECT id, entity, entity_id, action, summary, at FROM audit_events ORDER BY id").all();
    expect(columns(db).map((c) => c.name)).not.toContain("source");

    migrate(drizzle(db), { migrationsFolder: REAL });

    expect(db.prepare("SELECT id, entity, entity_id, action, summary, at FROM audit_events ORDER BY id").all()).toEqual(before);
    expect(db.prepare("SELECT source, actor FROM audit_events ORDER BY id").all()).toEqual([
      { source: "ui", actor: null },
      { source: "ui", actor: null },
    ]);
    db.close();
  });

  it("a fresh database ends with the same columns: source is text, not null, default ui; actor is a nullable text", () => {
    const db = open("fresh.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const cols = columns(db);
    const source = cols.find((c) => c.name === "source")!;
    expect(source.type.toLowerCase()).toBe("text");
    expect(source.notnull).toBe(1);
    expect(source.dflt_value).toBe("'ui'");
    const actor = cols.find((c) => c.name === "actor")!;
    expect(actor.type.toLowerCase()).toBe("text");
    expect(actor.notnull).toBe(0);
    expect(actor.dflt_value).toBeNull();
    db.close();
  });

  it("accepts the three surfaces and refuses any other source", () => {
    const db = open("check.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const ins = db.prepare("INSERT INTO audit_events (entity, action, summary, source, actor) VALUES ('system','x','s',?,?)");
    for (const s of ["ui", "mcp", "rest"]) expect(() => ins.run(s, s === "ui" ? null : "agent-a")).not.toThrow();
    for (const bad of ["web", "UI", "", "mcp "]) expect(() => ins.run(bad, null)).toThrow(/CHECK constraint failed/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM audit_events").get()).toEqual({ n: 3 });
    db.close();
  });

  it("indexes the source together with the id", () => {
    const db = open("index.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const idx = db.prepare("PRAGMA index_info(ae_source_idx)").all() as { name: string }[];
    expect(idx.map((i) => i.name)).toEqual(["source", "id"]);
    db.close();
  });
});
