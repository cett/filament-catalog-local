import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0012 (the waste grams and the failure reason of a print) on a database that was migrated to 0011 and holds prints.
// The upgrade only adds two nullable columns: every print that was there keeps its values and has neither. Standalone
// connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
type Journal = { entries: { idx: number; tag: string }[] };
const readJournal = () => JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as Journal;
const TAG_0012 = readJournal().entries[12].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0012-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the migrations folder that stops after the entry with index `last` (the journal is cut, the rest is not seen). */
function folderUpTo(last: number): string {
  const out = path.join(dir, `migrations-to-${last}`);
  fs.mkdirSync(path.join(out, "meta"), { recursive: true });
  const journal = readJournal();
  journal.entries = journal.entries.filter((e) => e.idx <= last);
  fs.writeFileSync(path.join(out, "meta", "_journal.json"), JSON.stringify(journal));
  for (const e of journal.entries) fs.copyFileSync(path.join(REAL, `${e.tag}.sql`), path.join(out, `${e.tag}.sql`));
  return out;
}

describe("migration 0012: the waste grams and the failure reason of a print", () => {
  it("only adds two columns", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0012}.sql`), "utf8");
    const statements = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toEqual(["ALTER TABLE `prints` ADD `waste_g` real;", "ALTER TABLE `prints` ADD `fail_reason` text;"]);
  });

  it("leaves the prints that were there as they were, with neither value", () => {
    const db = new Database(path.join(dir, "old.db"));
    db.pragma("foreign_keys = ON");
    migrate(drizzle(db), { migrationsFolder: folderUpTo(11) });
    db.prepare("INSERT INTO prints (name, note, failed) VALUES ('Part A', 'first', 0)").run();
    db.prepare("INSERT INTO prints (name, note, failed) VALUES ('Part B', NULL, 1)").run();
    const before = db.prepare("SELECT * FROM prints ORDER BY id").all() as Record<string, unknown>[];

    migrate(drizzle(db), { migrationsFolder: folderUpTo(12) });

    expect(db.prepare("SELECT * FROM prints ORDER BY id").all()).toEqual(
      before.map((row) => ({ ...row, waste_g: null, fail_reason: null })),
    );
    db.close();
  });
});
