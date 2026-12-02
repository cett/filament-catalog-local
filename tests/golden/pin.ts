// Shared mechanics of the golden pins written for R6 (catalog, purchases, data). The R5 pin
// (tests/golden/filament-page.test.ts) keeps its own copy of these helpers and is NOT edited.
//
// A pin renders a page to HTML and compares it BYTE FOR BYTE with tests/golden/<name>.html. The files are produced once, on
// the old code, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/<file>.test.ts`, and are never edited by hand.
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { getDb } from "@/db/client";

const GOLDEN_DIR = import.meta.dirname;
const UPDATE = process.env.UPDATE_GOLDEN === "1";

/** Byte compare with the stored file; on a difference the message shows where, not a 100 kB diff. */
export function pin(name: string, html: string): void {
  const file = path.join(GOLDEN_DIR, `${name}.html`);
  if (UPDATE) {
    fs.writeFileSync(file, html, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (html === expected) return;
  let i = 0;
  while (i < html.length && i < expected.length && html[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 80), i + 120));
  expect.fail(
    `${name}: the page differs from its golden at offset ${i} (lengths ${html.length} vs ${expected.length})\n actual: ${around(html)}\n golden: ${around(expected)}`,
  );
}

/**
 * Every timestamp the SQL defaults took from the real clock, replaced by a fixed value distinct per row (derived from the row
 * id): created_at, updated_at and audit_events.at. Called once, after the fixtures are built.
 */
export function fixTimestamps(): void {
  const db = getDb();
  const tables = db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`);
  for (const { name } of tables) {
    const cols = db.all<{ name: string }>(sql.raw(`pragma table_info("${name}")`)).map((c) => c.name);
    if (!cols.includes("id")) continue;
    const when = (shift: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', '2026-03-10 09:00:00', '+' || (id + ${shift}) || ' minutes')`;
    if (cols.includes("created_at")) db.run(sql.raw(`update "${name}" set created_at = ${when("0")}`));
    if (cols.includes("updated_at")) db.run(sql.raw(`update "${name}" set updated_at = ${when("90")}`));
    if (name === "audit_events") db.run(sql.raw(`update "${name}" set at = ${when("30")}`));
  }
}
