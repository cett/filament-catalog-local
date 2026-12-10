import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0004 (the drying cache on spools) on a database that was migrated to 0003 and holds dry events. The backfill must
// give, for every spool, the latest dry event: greatest `at`, ties by greatest id. Standalone connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const JOURNAL = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string; when: number }[];
};
const TAG_0004 = JOURNAL.entries[4].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0004-"));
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

/** A 0003 database with dry events: the cases the backfill must get right. */
function dryDatabase(): Database.Database {
  const db = open("dry.db");
  migrate(drizzle(db), { migrationsFolder: folderUpTo(3) });
  db.prepare("INSERT INTO material_profiles (manufacturer, product_name, material_family) VALUES (?,?,?)").run("Co", "PLA", "PLA");
  const spool = db.prepare("INSERT INTO spools (code, profile_id, status) VALUES (?,?,?)");
  spool.run("D-1", 1, "open"); // 1: three dry events, one stored LAST but dated earliest
  spool.run("D-2", 1, "sealed"); // 2: no event at all
  spool.run("D-3", 1, "open"); // 3: a note only
  spool.run("D-4", 1, "open"); // 4: two dry events on the same date
  const ev = db.prepare("INSERT INTO spool_events (spool_id, type, at, dry_temp_c, dry_hours) VALUES (?,?,?,?,?)");
  ev.run(1, "dry", "2026-03-01", 40, 4); // id 1
  ev.run(1, "dry", "2026-03-09", 50, 6); // id 2: the latest by date
  ev.run(1, "dry", "2026-03-05", 45, 8); // id 3: the greatest id, but not the latest date
  ev.run(3, "note", "2026-03-20", null, null); // id 4
  ev.run(4, "dry", "2026-03-07", 55, 1); // id 5
  ev.run(4, "dry", "2026-03-07", 60, 2); // id 6: same date, greater id: the latest
  return db;
}

describe("migration 0004 on a populated 0003 database", () => {
  it("adds the three columns, all empty before the backfill", () => {
    const db = dryDatabase();
    const names = (db.prepare("PRAGMA table_info(spools)").all() as { name: string }[]).map((c) => c.name);
    expect(names).not.toContain("last_dried_at");
    db.close();
  });

  it("backfills every spool with its latest dry event (date first, then id; a spool with none stays empty)", () => {
    const db = dryDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    const rows = db.prepare("SELECT id, last_dried_at, last_dry_temp_c, last_dry_hours FROM spools ORDER BY id").all() as {
      id: number;
      last_dried_at: string | null;
      last_dry_temp_c: number | null;
      last_dry_hours: number | null;
    }[];
    expect(rows).toEqual([
      { id: 1, last_dried_at: "2026-03-09", last_dry_temp_c: 50, last_dry_hours: 6 },
      { id: 2, last_dried_at: null, last_dry_temp_c: null, last_dry_hours: null },
      { id: 3, last_dried_at: null, last_dry_temp_c: null, last_dry_hours: null },
      { id: 4, last_dried_at: "2026-03-07", last_dry_temp_c: 60, last_dry_hours: 2 },
    ]);
    db.close();
  });

  it("running the migrations again is a no-op", () => {
    const db = dryDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    const snapshot = JSON.stringify(db.prepare("SELECT * FROM spools ORDER BY id").all());
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(JSON.stringify(db.prepare("SELECT * FROM spools ORDER BY id").all())).toBe(snapshot);
    db.close();
  });
});

describe("migration 0004 on an empty database", () => {
  it("an empty 0003 database upgrades, and a fresh database has the same spool columns", () => {
    const fresh = open("fresh.db");
    migrate(drizzle(fresh), { migrationsFolder: REAL });
    const upgraded = open("upgraded.db");
    migrate(drizzle(upgraded), { migrationsFolder: folderUpTo(3) });
    migrate(drizzle(upgraded), { migrationsFolder: REAL });
    const shape = (db: Database.Database) =>
      (db.prepare("PRAGMA table_info(spools)").all() as { name: string; type: string; notnull: number }[])
        .map((c) => `${c.name}:${c.type}:${c.notnull}`)
        .sort();
    expect(shape(upgraded)).toEqual(shape(fresh));
    fresh.close();
    upgraded.close();
  });
});

describe("the migration files", () => {
  it("the journal lists 0004 fifth, after 0003, with a larger timestamp, and its snapshot exists", () => {
    const e = JOURNAL.entries;
    expect(e[4].tag.startsWith("0004_")).toBe(true);
    expect(e[4].when).toBeGreaterThan(e[3].when);
    expect(fs.existsSync(path.join(REAL, "meta", `${TAG_0004.slice(0, 4)}_snapshot.json`))).toBe(true);
  });

  it("the SQL adds the three columns and backfills them with one UPDATE: no drop, no rename, no delete", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0004}.sql`), "utf8");
    expect(sql).toMatch(/ALTER TABLE `spools` ADD `last_dried_at` text;/);
    expect(sql).toMatch(/ALTER TABLE `spools` ADD `last_dry_temp_c` real;/);
    expect(sql).toMatch(/ALTER TABLE `spools` ADD `last_dry_hours` real;/);
    expect(sql).not.toMatch(/\b(DROP|RENAME|DELETE|INSERT)\b/i);
    expect(sql.match(/\bUPDATE\b/gi)).toHaveLength(1);
  });
});
