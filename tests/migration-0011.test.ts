import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0011 (the idempotency references of the agent's writes, the `api_client_refs` table) on a database that was migrated to
// 0010 and holds data. The upgrade only adds one table: nothing that was there changes. A reference is unique per token, 1 to 128
// characters, and belongs to a token that exists. Standalone connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const JOURNAL = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const TAG_0011 = JOURNAL.entries[11].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0011-"));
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

const open = (name: string) => {
  const db = new Database(path.join(dir, name));
  db.pragma("foreign_keys = ON");
  return db;
};
const token = (db: Database.Database, name: string, hash: string) =>
  Number(db.prepare("INSERT INTO api_tokens (name, prefix, hash) VALUES (?, 'fil_abcdefgh', ?)").run(name, hash).lastInsertRowid);
const ref = (db: Database.Database, tokenId: number, clientRef: string) =>
  db
    .prepare(
      "INSERT INTO api_client_refs (token_id, client_ref, capability, input_hash, result_json) VALUES (?, ?, 'print_add', 'h', 'null')",
    )
    .run(tokenId, clientRef);

describe("migration 0011: the idempotency references of the agent's writes", () => {
  it("only adds: one table and one unique index, no change to anything else", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0011}.sql`), "utf8");
    expect(sql).toMatch(/CREATE TABLE `api_client_refs`/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX `acr_token_ref_uq`/);
    // the foreign key clause says "ON UPDATE no action": that is not a statement that changes rows
    expect(sql.replace(/ON (UPDATE|DELETE) no action/gi, "")).not.toMatch(/DROP TABLE|INSERT INTO|UPDATE |DELETE FROM|ALTER TABLE/i);
  });

  it("upgrades a 0010 database that holds data: the old rows are kept and the new table starts empty", () => {
    const db = open("old.db");
    migrate(drizzle(db), { migrationsFolder: folderUpTo(10) });
    token(db, "agent-a", "a".repeat(64));
    db.prepare("INSERT INTO settings (key, value) VALUES ('language', 'hu')").run();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'api_client_refs'").get()).toBeUndefined();

    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(db.prepare("SELECT name FROM api_tokens").all()).toEqual([{ name: "agent-a" }]);
    expect(db.prepare("SELECT value FROM settings WHERE key = 'language'").get()).toEqual({ value: "hu" });
    expect(db.prepare("SELECT count(*) AS n FROM api_client_refs").get()).toEqual({ n: 0 });
    // running the migrations again changes nothing (they are recorded as applied)
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(db.prepare("SELECT count(*) AS n FROM api_tokens").get()).toEqual({ n: 1 });
    db.close();
  });

  it("a reference is unique per token: the same text twice for one token is refused, for two tokens it is not", () => {
    const db = open("new.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const a = token(db, "agent-a", "a".repeat(64));
    const b = token(db, "agent-b", "b".repeat(64));
    ref(db, a, "r-1");
    expect(() => ref(db, a, "r-1")).toThrow(/UNIQUE/);
    expect(() => ref(db, b, "r-1")).not.toThrow();
    db.close();
  });

  it("a reference is 1 to 128 characters and needs a token that exists", () => {
    const db = open("check.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    const a = token(db, "agent-a", "a".repeat(64));
    expect(() => ref(db, a, "")).toThrow(/CHECK/);
    expect(() => ref(db, a, "x".repeat(129))).toThrow(/CHECK/);
    expect(() => ref(db, a, "x".repeat(128))).not.toThrow();
    expect(() => ref(db, 424242, "no-token")).toThrow(/FOREIGN KEY/);
    db.close();
  });
});
