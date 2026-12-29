import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Migration 0008 (the shop address of a purchase, `purchases.seller_url`) on a database that was migrated to 0007 and holds
// purchases and spools. The upgrade is additive: every row stays as it was and the new column is null. A fresh database ends
// with the same column. Standalone connections in a temp directory.

const REAL = path.resolve(import.meta.dirname, "..", "drizzle");
const JOURNAL = JSON.parse(fs.readFileSync(path.join(REAL, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const TAG_0008 = JOURNAL.entries[8].tag;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0008-"));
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
const columns = (db: Database.Database) => (db.prepare("PRAGMA table_info(purchases)").all() as { name: string }[]).map((c) => c.name);

/** A 0007 database with a purchase, its item, a spool and a demo purchase, written the way the 0007 code wrote them. */
function oldDatabase(): Database.Database {
  const db = open("old.db");
  migrate(drizzle(db), { migrationsFolder: folderUpTo(7) });
  db.prepare("INSERT INTO material_profiles (manufacturer, product_name, material_family) VALUES (?,?,?)").run("Co", "PLA", "PLA");
  db.prepare(
    "INSERT INTO purchases (purchased_at, seller, order_reference, currency, order_total, source_kind, notes, is_demo) VALUES (?,?,?,?,?,?,?,?)",
  ).run("2026-03-01", "Old Shop", "ORD-1", "HUF", 4200, "manual", "kept note", 0);
  db.prepare("INSERT INTO purchases (seller, currency, is_demo) VALUES (?,?,?)").run("Demo Shop", "HUF", 1);
  db.prepare("INSERT INTO purchase_items (purchase_id, profile_id, quantity, unit_price) VALUES (?,?,?,?)").run(1, 1, 2, 2100);
  db.prepare("INSERT INTO spools (code, profile_id, purchase_item_id, status, location) VALUES (?,?,?,?,?)").run(
    "OLD-1",
    1,
    1,
    "sealed",
    "Shelf A",
  );
  return db;
}

describe("migration 0008: the shop address of a purchase", () => {
  it("is one additive ALTER TABLE on purchases, with no data change", () => {
    const sql = fs.readFileSync(path.join(REAL, `${TAG_0008}.sql`), "utf8");
    expect(sql.trim()).toMatch(/^ALTER TABLE `purchases` ADD `seller_url` text;$/);
  });

  it("upgrades a 0007 database with every row intact and the new column null", () => {
    const db = oldDatabase();
    const before = {
      purchases: db.prepare("SELECT * FROM purchases ORDER BY id").all(),
      items: db.prepare("SELECT * FROM purchase_items ORDER BY id").all(),
      spools: db.prepare("SELECT * FROM spools ORDER BY id").all(),
    };
    expect(columns(db)).not.toContain("seller_url");

    migrate(drizzle(db), { migrationsFolder: REAL });

    expect(columns(db)).toContain("seller_url");
    const after = db.prepare("SELECT * FROM purchases ORDER BY id").all() as Record<string, unknown>[];
    expect(after.map((r) => r.seller_url)).toEqual([null, null]);
    // the old columns hold what they held before the upgrade
    const stripped = after.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "seller_url")));
    expect(stripped).toEqual(before.purchases);
    expect(db.prepare("SELECT * FROM purchase_items ORDER BY id").all()).toEqual(before.items);
    // REAL runs every later migration too: 0014 adds the (empty) link of a spool to its storage place
    expect(db.prepare("SELECT * FROM spools ORDER BY id").all()).toEqual(
      (before.spools as Record<string, unknown>[]).map((r) => ({ ...r, location_id: null })),
    );
    db.close();
  });

  it("a fresh database ends with the same column", () => {
    const db = open("fresh.db");
    migrate(drizzle(db), { migrationsFolder: REAL });
    expect(columns(db)).toContain("seller_url");
    const row = db.prepare("PRAGMA table_info(purchases)").all() as { name: string; type: string; notnull: number; dflt_value: unknown }[];
    const col = row.find((c) => c.name === "seller_url")!;
    expect(col.type.toLowerCase()).toBe("text");
    expect(col.notnull).toBe(0);
    expect(col.dflt_value).toBeNull();
    db.close();
  });
});
