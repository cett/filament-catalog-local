import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0010 (the access tokens of the MCP endpoint, the `api_tokens` table) on a database that was migrated to 0009 and holds
// data. The upgrade only adds one table: nothing that was there changes. The name and the hash are unique, the name is trimmed and
// 1 to 64 characters by a CHECK. Standalone connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const JOURNAL = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const TAG_0010 = JOURNAL.entries[10].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0010-"));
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
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const insert = (db: Database.Database, name: string, hash: string) =>
  db.prepare("INSERT INTO api_tokens (name, prefix, hash) VALUES (?, 'fil_abcdefgh', ?)").run(name, hash);

describe("migration 0010: the access tokens of the MCP endpoint", () => {
  it("only adds: one table and two unique indexes, no change to anything else", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0010}.sql`), "utf8");
    expect(sql).toMatch(/CREATE TABLE `api_tokens`/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX `at_name_uq`/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX `at_hash_uq`/);
    expect(sql).not.toMatch(/DROP TABLE|INSERT INTO|UPDATE |DELETE FROM|ALTER TABLE/i);
  });

  it("upgrades a 0009 database: the old data is kept and the new table starts empty", () => {
    const db = open("old.db");
    migrate(drizzle(db), { migrationsFolder: folderUpTo(9) });
    db.prepare("INSERT INTO audit_events (entity, action, summary, source, actor) VALUES ('system','x','kept','mcp','agent-a')").run();
    db.prepare("INSERT INTO settings (key, value) VALUES ('language', 'hu')").run();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'api_tokens'").get()).toBeUndefined();

    migrate(drizzle(db), { migrationsFolder: REAL });

    expect(db.prepare("SELECT summary, source, actor FROM audit_events").all()).toEqual([
      { summary: "kept", source: "mcp", actor: "agent-a" },
    ]);
    expect(db.prepare("SELECT value FROM settings WHERE key = 'language'").get()).toEqual({ value: "hu" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM api_tokens").get()).toEqual({ n: 0 });
    db.close();
  });

  it("is rerunnable: a second migrate on the same database changes nothing and does not throw", () => {
    const db = open("twice.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    insert(db, "agent-a", HASH_A);
    expect(() => migrate(drizzle(db), { migrationsFolder: REAL })).not.toThrow();
    expect(db.prepare("SELECT name FROM api_tokens").all()).toEqual([{ name: "agent-a" }]);
    db.close();
  });

  it("has the columns of a token: the hash and the times, with the last use and the revocation empty at the start", () => {
    const db = open("cols.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const cols = db.prepare("PRAGMA table_info(api_tokens)").all() as { name: string; notnull: number }[];
    expect(cols.map((c) => c.name)).toEqual(["id", "name", "prefix", "hash", "created_at", "last_used_at", "revoked_at"]);
    expect(Object.fromEntries(cols.map((c) => [c.name, c.notnull]))).toMatchObject({
      name: 1,
      prefix: 1,
      hash: 1,
      created_at: 1,
      last_used_at: 0,
      revoked_at: 0,
    });
    insert(db, "agent-a", HASH_A);
    expect(db.prepare("SELECT last_used_at, revoked_at FROM api_tokens").get()).toEqual({ last_used_at: null, revoked_at: null });
    db.close();
  });

  it("keeps the name unique and the hash unique", () => {
    const db = open("unique.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    insert(db, "agent-a", HASH_A);
    expect(() => insert(db, "agent-a", HASH_B)).toThrow(/UNIQUE constraint failed: api_tokens.name/);
    expect(() => insert(db, "agent-b", HASH_A)).toThrow(/UNIQUE constraint failed: api_tokens.hash/);
    db.close();
  });

  it("refuses an empty, an untrimmed and a 65 character name, and takes a 64 character one", () => {
    const db = open("check.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    let n = 0;
    const hash = () => String(++n).padStart(64, "0");
    for (const bad of ["", " agent-a", "agent-a ", "x".repeat(65)])
      expect(() => insert(db, bad, hash())).toThrow(/CHECK constraint failed/);
    expect(() => insert(db, "x".repeat(64), hash())).not.toThrow();
    expect(() => insert(db, "a", hash())).not.toThrow();
    db.close();
  });
});
