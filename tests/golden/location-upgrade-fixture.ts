// Rows of a 0.7.0 database (schema up to migration 0013), written as raw SQL so that exactly the same rows can be loaded
// before and after a later migration. Not a test file. Neutral names only; every timestamp is given, so an export of these
// rows is stable. The location texts cover what users have stored: a path-like text, one with stray spaces, an empty
// string, a repeated one and no place at all.
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";

const T = "2026-05-01T10:00:00.000Z";

export const UPGRADE_FIXTURE_SQL = `
INSERT INTO printer_profiles (id, active, name, created_at, updated_at) VALUES (1, 1, 'Printer A', '${T}', '${T}');
INSERT INTO dryer_profiles (id, active, name, created_at, updated_at) VALUES (1, 1, 'Dryer A', '${T}', '${T}');
INSERT INTO material_profiles (id, manufacturer, brand, product_name, material_family, color_name, diameter_mm, net_weight_g, created_at, updated_at)
  VALUES (1, 'MakerA', 'BrandA', 'Part PLA', 'PLA', 'Black', 1.75, 1000, '${T}', '${T}');
INSERT INTO material_profiles (id, manufacturer, brand, product_name, material_family, color_name, diameter_mm, net_weight_g, created_at, updated_at)
  VALUES (2, 'MakerB', 'BrandB', 'Part PETG', 'PETG', 'Blue', 1.75, 750, '${T}', '${T}');
INSERT INTO purchases (id, purchased_at, seller, currency, order_total, source_kind, created_at, updated_at)
  VALUES (1, '2026-04-01', 'Shop A', 'HUF', 100, 'manual', '${T}', '${T}');
INSERT INTO purchase_items (id, purchase_id, profile_id, quantity, unit_price, created_at) VALUES (1, 1, 1, 2, 50, '${T}');
INSERT INTO spools (id, code, profile_id, purchase_item_id, status, initial_weight_g, location, storage_method, created_at, updated_at)
  VALUES (1, 'FC-0001', 1, 1, 'open', 1000, 'Shelf A / Box 1', 'Box', '${T}', '${T}');
INSERT INTO spools (id, code, profile_id, purchase_item_id, status, initial_weight_g, location, created_at, updated_at)
  VALUES (2, 'FC-0002', 1, 1, 'sealed', 1000, '  Dry box 2  ', '${T}', '${T}');
INSERT INTO spools (id, code, profile_id, status, initial_weight_g, location, created_at, updated_at)
  VALUES (3, 'FC-0003', 2, 'sealed', 750, '', '${T}', '${T}');
INSERT INTO spools (id, code, profile_id, status, initial_weight_g, location, created_at, updated_at)
  VALUES (4, 'FC-0004', 2, 'open', 750, 'Shelf A / Box 1', '${T}', '${T}');
INSERT INTO spools (id, code, profile_id, status, initial_weight_g, location, created_at, updated_at)
  VALUES (5, 'FC-0005', 2, 'empty', 750, NULL, '${T}', '${T}');
INSERT INTO prints (id, name, failed, created_at) VALUES (1, 'Holder', 0, '${T}');
INSERT INTO spool_events (id, spool_id, type, at, delta_g, remaining_g, is_estimate, print_id, created_at)
  VALUES (1, 1, 'measure', '2026-04-10', NULL, 900, 0, NULL, '${T}');
INSERT INTO spool_events (id, spool_id, type, at, delta_g, remaining_g, is_estimate, print_id, created_at)
  VALUES (2, 1, 'print_use', '2026-04-11', -25, 875, 1, 1, '${T}');
INSERT INTO spool_events (id, spool_id, type, at, is_estimate, note, created_at)
  VALUES (3, 4, 'note', '2026-04-12', 0, 'a note', '${T}');
`;

const REAL = path.resolve(import.meta.dirname, "..", "..", "drizzle");
type Journal = { entries: { idx: number; tag: string }[] };

/** A copy of the migrations folder under `dir` that stops after the entry with index `last`. */
export function migrationsUpTo(dir: string, last: number): string {
  const journal = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as Journal;
  journal.entries = journal.entries.filter((e) => e.idx <= last);
  const out = path.join(dir, `migrations-to-${last}`);
  fs.mkdirSync(path.join(out, "meta"), { recursive: true });
  fs.writeFileSync(path.join(out, "meta", "_journal.json"), JSON.stringify(journal));
  for (const e of journal.entries) fs.copyFileSync(path.join(REAL, `${e.tag}.sql`), path.join(out, `${e.tag}.sql`));
  return out;
}

/** A new database file at `file` as 0.7.0 left it: migrated to 0013 and filled with the rows above. */
export function createDatabase070(dir: string, file: string): void {
  const db = new Database(file);
  try {
    db.pragma("foreign_keys = ON");
    migrate(drizzle(db), { migrationsFolder: migrationsUpTo(dir, 13) });
    db.exec(UPGRADE_FIXTURE_SQL);
  } finally {
    db.close();
  }
}
