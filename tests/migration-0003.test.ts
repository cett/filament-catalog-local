import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";

// The additive migration 0003 (structured profile fields) on a database that was created by the migrations 0000 to 0002 and
// holds data, and on an empty one. Standalone connections in a temp directory: nothing here touches the app's own database.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const NEW_COLUMNS: Record<string, string> = {
  color_hexes: "TEXT",
  multi_color_direction: "TEXT",
  finish_kind: "TEXT",
  pattern: "TEXT",
  translucent: "INTEGER",
  glow: "INTEGER",
  transmission_distance_mm: "REAL",
  country_of_origin: "TEXT",
  eans: "TEXT",
  eans_refill: "TEXT",
  is_refill: "INTEGER",
  tags: "TEXT",
};

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0003-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the migrations folder that stops after migration `last` (the journal is cut, so the migrator never sees the rest). */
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
const columns = (db: Database.Database, table = "material_profiles") =>
  db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: string | null }[];

/** A database as the version before this change left it: migrations 0000-0002, with a profile, a spool, a note and a search row. */
function oldDatabase(name = "old.db"): Database.Database {
  const db = open(name);
  migrate(drizzle(db), { migrationsFolder: folderUpTo(2) });
  db.prepare(
    "INSERT INTO material_profiles (manufacturer, brand, product_name, material_family, color_hex, finish, transparency, effect, diameter_mm, net_weight_g) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run("OldCo", "OldBrand", "Old Silk PLA", "PLA", "#112233", "silk", "opaque", "shimmer", 1.75, 1000);
  db.prepare("INSERT INTO material_profiles (manufacturer, product_name, material_family) VALUES (?,?,?)").run(
    "BareCo",
    "Bare PETG",
    "PETG",
  );
  db.prepare("INSERT INTO spools (code, profile_id, remaining_g) VALUES (?,?,?)").run("S-1", 1, 640);
  db.prepare("INSERT INTO notes (profile_id, body, noted_at) VALUES (?,?,?)").run(1, "dried overnight", "2026-01-02");
  db.prepare("INSERT INTO search_index (profile_id, content) VALUES (?,?)").run(1, "OldCo Old Silk PLA shimmer");
  db.prepare("INSERT INTO search_index (profile_id, content) VALUES (?,?)").run(2, "BareCo Bare PETG");
  return db;
}

describe("migration 0003 on a populated 0002 database", () => {
  it("starts from a database that really lacks the new columns (the fixture is the old shape)", () => {
    const db = oldDatabase();
    const names = columns(db).map((c) => c.name);
    for (const c of Object.keys(NEW_COLUMNS)) expect(names, c).not.toContain(c);
    db.close();
  });

  it("adds exactly the 12 columns, nullable, without a default, with the intended storage types", () => {
    const db = oldDatabase();
    const before = columns(db);
    migrate(drizzle(db), { migrationsFolder: REAL });
    const added = columns(db).filter((c) => !before.some((b) => b.name === c.name));
    expect(Object.fromEntries(added.map((c) => [c.name, c.type.toUpperCase()]))).toEqual(NEW_COLUMNS);
    for (const c of added) {
      expect(c.notnull, c.name).toBe(0);
      expect(c.dflt_value, c.name).toBeNull();
    }
    db.close();
  });

  it("keeps every old column of every old row byte for byte, and the new columns are NULL in all rows", () => {
    const db = oldDatabase();
    const oldRows = db.prepare("SELECT * FROM material_profiles ORDER BY id").all() as Record<string, unknown>[];
    expect(oldRows).toHaveLength(2);
    migrate(drizzle(db), { migrationsFolder: REAL });
    const rows = db.prepare("SELECT * FROM material_profiles ORDER BY id").all() as Record<string, unknown>[];
    expect(rows).toHaveLength(2);
    rows.forEach((row, i) => {
      for (const [k, v] of Object.entries(oldRows[i])) expect(row[k], `${k} of row ${i}`).toEqual(v);
      for (const c of Object.keys(NEW_COLUMNS)) expect(row[c], `${c} of row ${i}`).toBeNull();
    });
    db.close();
  });

  it("keeps the rows that hang on a profile, and the foreign key still holds", () => {
    const db = oldDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(db.prepare("SELECT code, profile_id, remaining_g FROM spools").all()).toEqual([
      { code: "S-1", profile_id: 1, remaining_g: 640 },
    ]);
    expect(db.prepare("SELECT body FROM notes").all()).toEqual([{ body: "dried overnight" }]);
    db.pragma("foreign_keys = ON");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it("the search index still answers after the migration (the old rows are found, a miss stays a miss)", () => {
    const db = oldDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    const find = (q: string) =>
      (db.prepare("SELECT profile_id AS id FROM search_index WHERE search_index MATCH ?").all(q) as { id: number }[]).map((r) => r.id);
    expect(find('"shimmer"*')).toEqual([1]);
    expect(find('"bare"*')).toEqual([2]);
    expect(find('"nothing"*')).toEqual([]);
    db.close();
  });

  it("the new columns are usable from the ORM: an old row reads back with null markers, a new row stores and reads its values", () => {
    const db = oldDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    const orm = drizzle(db, { schema });
    const old = orm.select().from(schema.materialProfiles).all();
    expect(old.map((r) => [r.colorHexes, r.translucent, r.glow, r.isRefill, r.tags])).toEqual([
      [null, null, null, null, null],
      [null, null, null, null, null],
    ]);
    orm
      .insert(schema.materialProfiles)
      .values({
        manufacturer: "NewCo",
        productName: "New",
        materialFamily: "PLA",
        colorHexes: "#AA0000,#00AA00",
        glow: false,
        translucent: true,
        transmissionDistanceMm: 1.5,
        tags: "a,b",
      })
      .run();
    const added = orm.select().from(schema.materialProfiles).all().at(-1)!;
    expect([added.colorHexes, added.glow, added.translucent, added.transmissionDistanceMm, added.tags]).toEqual([
      "#AA0000,#00AA00",
      false,
      true,
      1.5,
      "a,b",
    ]);
    db.close();
  });

  it("running the migrations again is a no-op: the data and the column set stay", () => {
    const db = oldDatabase();
    migrate(drizzle(db), { migrationsFolder: REAL });
    const snapshot = JSON.stringify([db.prepare("SELECT * FROM material_profiles").all(), columns(db)]);
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(JSON.stringify([db.prepare("SELECT * FROM material_profiles").all(), columns(db)])).toBe(snapshot);
    const journal = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
    expect((db.prepare("SELECT COUNT(*) AS n FROM __drizzle_migrations").get() as { n: number }).n).toBe(journal.entries.length);
    db.close();
  });
});

describe("migration 0003 on an empty database", () => {
  it("a fresh database migrated in one go has the same material_profiles columns as the upgraded one", () => {
    const fresh = open("fresh.db");
    migrate(drizzle(fresh), { migrationsFolder: REAL });
    const upgraded = oldDatabase("upgraded.db");
    migrate(drizzle(upgraded), { migrationsFolder: REAL });
    const shape = (db: Database.Database) =>
      columns(db)
        .map((c) => `${c.name}:${c.type}:${c.notnull}:${c.dflt_value}`)
        .sort();
    expect(shape(fresh)).toEqual(shape(upgraded));
    expect(fresh.prepare("SELECT COUNT(*) AS n FROM material_profiles").get()).toEqual({ n: 0 });
    fresh.close();
    upgraded.close();
  });

  it("an empty 0002 database (tables, no rows) upgrades too", () => {
    const db = open("empty-old.db");
    migrate(drizzle(db), { migrationsFolder: folderUpTo(2) });
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(columns(db).map((c) => c.name)).toEqual(expect.arrayContaining(Object.keys(NEW_COLUMNS)));
    db.close();
  });
});

describe("the migration files", () => {
  it("the journal lists 0003 as the fourth migration, with a unique tag and an increasing timestamp, and its snapshot exists", () => {
    const journal = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string; when: number }[];
    };
    const e = journal.entries;
    expect(e.map((x) => x.idx)).toEqual(e.map((_, i) => i));
    expect(new Set(e.map((x) => x.tag)).size).toBe(e.length);
    expect(e[3].tag.startsWith("0003_")).toBe(true);
    for (let i = 1; i < e.length; i++) expect(e[i].when, e[i].tag).toBeGreaterThan(e[i - 1].when);
    expect(fs.existsSync(path.join(REAL, "meta", "0003_snapshot.json"))).toBe(true);
  });

  it("the SQL is additive only: ADD COLUMN statements, no drop, no rename, no data statement", () => {
    // migration 0003 is the fourth entry of the journal (0004 came later and has its own test)
    const tag = (JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] }).entries[3]
      .tag;
    const sql = fs.readFileSync(path.join(REAL, `${tag}.sql`), "utf8");
    const statements = sql.split("--> statement-breakpoint").map((s) => s.trim().replace(/;$/, ""));
    expect(statements).toHaveLength(12);
    for (const s of statements) expect(s, s).toMatch(/^ALTER TABLE `material_profiles` ADD `\w+` (text|integer|real)$/);
    expect(sql).not.toMatch(/\b(DROP|RENAME|UPDATE|DELETE|INSERT)\b/i);
  });
});
