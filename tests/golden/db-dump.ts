// Support for the pins of the server modules (stock, demo, export): a dump of the whole database as plain data, plus the
// compare-with-a-stored-JSON used by the pins. Not a test file (no `.test.`), so the runner does not collect it.
import fs from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { getSqlite } from "@/db/client";

export type Row = Record<string, unknown>;

/** The fixed clock of the pins; a value equal to it stays visible in a dump, every other UTC instant is masked. */
export const FIXED_CLOCK = "2026-03-04T05:06:07.000Z";

/**
 * SQL default timestamps (created_at, audit `at`) come from SQLite's own clock and cannot be faked, so a value of that form
 * (a UTC instant with fractional seconds) that is not the fixed clock is rewritten to "<sql-now>". Dates the fixtures write
 * themselves have no fractional seconds and stay as they are.
 */
export const maskRow = (row: Row): Row => {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z$/.test(v) && v !== FIXED_CLOCK ? "<sql-now>" : v;
  }
  return out;
};

/** Every user table (the search index included, its shadow tables and the migration journal excluded), each in rowid order. */
export function dumpAll(skip: string[] = []): { counts: Record<string, number>; tables: Record<string, Row[]> } {
  const sqlite = getSqlite();
  const names = (
    sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_index_%' AND name NOT LIKE '%drizzle%' ORDER BY name",
      )
      .all() as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => !skip.includes(n));
  const counts: Record<string, number> = {};
  const tables: Record<string, Row[]> = {};
  for (const name of names) {
    const rows = (sqlite.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all() as Row[]).map(maskRow);
    counts[name] = rows.length;
    tables[name] = rows;
  }
  return { counts, tables };
}

/** Byte compare with the stored JSON (`<dir>/<name>.json`); UPDATE_GOLDEN=1 writes it. On a difference the message shows where. */
export function pinJson(dir: string, name: string, value: unknown): void {
  const text = JSON.stringify(value, null, 1) + "\n";
  const file = path.join(dir, `${name}.json`);
  if (process.env.UPDATE_GOLDEN === "1") {
    fs.writeFileSync(file, text, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (text === expected) return;
  let i = 0;
  while (i < text.length && i < expected.length && text[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 120), i + 160));
  expect.fail(
    `${name}: differs from its golden at offset ${i} (lengths ${text.length} vs ${expected.length})\n actual: ${around(text)}\n golden: ${around(expected)}`,
  );
}
