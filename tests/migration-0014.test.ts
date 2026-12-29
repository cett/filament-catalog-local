import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrationsUpTo, UPGRADE_FIXTURE_SQL } from "./golden/location-upgrade-fixture";

// Migration 0014 (storage places) on a filled 0.7.0 database. It only adds: two tables, one nullable column and indexes. A
// rebuild of `spools` would cascade to the event history, so the statements themselves are pinned. Standalone connections.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const journal = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const statements = fs
  .readFileSync(path.join(REAL, `${journal.entries[14].tag}.sql`), "utf8")
  .split("--> statement-breakpoint")
  .map((s) => s.trim())
  .filter(Boolean);

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0014-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("migration 0014: storage places", () => {
  it("only creates the two tables, adds one column to spools and creates indexes", () => {
    const allowed = [
      /^CREATE TABLE `locations` \(/,
      /^CREATE TABLE `spool_moves` \(/,
      /^ALTER TABLE `spools` ADD `location_id` integer REFERENCES locations\(id\);$/,
      /^CREATE (UNIQUE )?INDEX `(loc|sp|sm)_[a-z_]+` ON `(locations|spools|spool_moves)` \(/,
    ];
    for (const s of statements)
      expect(
        allowed.some((re) => re.test(s)),
        s,
      ).toBe(true);
    const all = statements.join("\n");
    expect(all).not.toMatch(/DROP |__new_|PRAGMA|RENAME /i);
    expect(all).toMatch(/CREATE UNIQUE INDEX `loc_sibling_uq` ON `locations` \(coalesce\("?`?parent_id`?"?, 0\),`name_key`\)/);
  });

  it("keeps every row and every location text; no spool has a place and no history is made up", () => {
    const db = new Database(path.join(dir, "old.db"));
    db.pragma("foreign_keys = ON");
    migrate(drizzle(db), { migrationsFolder: migrationsUpTo(dir, 13) });
    db.exec(UPGRADE_FIXTURE_SQL);
    const rows = (table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as Record<string, unknown>[];
    const tables = ["spools", "spool_events", "prints", "purchases", "purchase_items", "material_profiles"];
    const before = Object.fromEntries(tables.map((t) => [t, rows(t)]));
    expect(before.spool_events).toHaveLength(3);

    migrate(drizzle(db), { migrationsFolder: migrationsUpTo(dir, 14) });

    for (const t of tables) expect(rows(t), t).toEqual(t === "spools" ? before[t].map((r) => ({ ...r, location_id: null })) : before[t]);
    expect(rows("locations")).toEqual([]);
    expect(rows("spool_moves")).toEqual([]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    db.close();
  });

  it("refuses two places with one name under one parent, the root included", () => {
    const db = new Database(path.join(dir, "new.db"));
    db.pragma("foreign_keys = ON");
    migrate(drizzle(db), { migrationsFolder: migrationsUpTo(dir, 14) });
    const insert = db.prepare("INSERT INTO locations (parent_id, name, name_key, kind, code) VALUES (?, 'A', 'a', 'room', ?)");
    insert.run(null, "22222222");
    expect(() => insert.run(null, "33333333")).toThrow(/UNIQUE/);
    insert.run(1, "44444444");
    expect(() => insert.run(1, "55555555")).toThrow(/UNIQUE/);
    db.close();
  });
});
