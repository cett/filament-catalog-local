import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb, getSqlite, schema } from "@/db/client";
import { hasDemo } from "@/server/demo";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import { searchProfileIds } from "@/server/search";
import { profile } from "./helpers";
import { runScript, tempStore, useStore } from "./script-helpers";

// scripts/migrate.ts and scripts/seed.ts, run as `npm run db:migrate` and `npm run db:seed` in the test process against a store
// of their own in the temp directory.

let store: ReturnType<typeof tempStore>;
let restoreEnv: () => void;
beforeEach(() => {
  store = tempStore();
  restoreEnv = useStore(store);
});
afterEach(() => {
  restoreEnv();
  store.cleanup();
});

const migrateScript = () => import("../scripts/migrate");
const seedScript = () => import("../scripts/seed");

/** The connection the app keeps open (a global of the process): the scripts close it when they are done. */
const connectionOpen = () => (globalThis as unknown as { __filamentCatalogDb?: unknown }).__filamentCatalogDb !== undefined;
const countOf = (table: string): number => {
  const db = new Database(store.db, { readonly: true, fileMustExist: true });
  try {
    return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  } finally {
    db.close();
  }
};

describe("scripts/migrate.ts: the pending migrations and the search index", () => {
  it("on a store that does not exist yet it creates the database with every table, and reports 0 profiles", async () => {
    const r = await runScript(migrateScript);
    expect(r.thrown).toBeUndefined();
    expect(r.exit).toBeUndefined();
    expect(r.log).toEqual([`Migráció kész: ${store.db} \u2014 keresőindex újraépítve (0 profil).`]);
    const db = new Database(store.db, { readonly: true, fileMustExist: true });
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
      for (const t of ["material_profiles", "spools", "purchases", "documents", "search_index", "__drizzle_migrations"])
        expect(tables, t).toContain(t);
      expect((db.prepare("SELECT COUNT(*) AS n FROM __drizzle_migrations").get() as { n: number }).n).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  it("rebuilds the search index from the profiles: a profile whose index row is gone is found again, and the count is the profiles", async () => {
    const a = createProfile(profile({ sku: "A-1", productName: "Zebrafil Aurora" }));
    createProfile(profile({ sku: "A-2", productName: "Plainfil" }));
    expect(searchProfileIds("zebrafil")).toEqual([a]);
    getSqlite().prepare("DELETE FROM search_index").run(); // an index that was lost, or never built for rows imported from a file
    expect(searchProfileIds("zebrafil")).toEqual([]);
    const r = await runScript(migrateScript);
    expect(r.log).toEqual([`Migráció kész: ${store.db} \u2014 keresőindex újraépítve (2 profil).`]);
    getDb(); // the script closed the connection; the cell opens it again
    expect(searchProfileIds("zebrafil")).toEqual([a]);
    expect(countOf("search_index")).toBe(2);
  });

  it("leaves a stale index row of a profile that no longer exists out of the new index", async () => {
    const a = createProfile(profile({ sku: "A-1", productName: "Zebrafil" }));
    getSqlite().prepare("INSERT INTO search_index (profile_id, content) VALUES (?, ?)").run(9999, "ghostfil");
    expect(searchProfileIds("ghostfil")).toEqual([9999]);
    await runScript(migrateScript);
    getDb();
    expect(searchProfileIds("ghostfil")).toEqual([]);
    expect(searchProfileIds("zebrafil")).toEqual([a]);
  });

  it("is safe to run again: the same migrations are not applied twice, and the data stays", async () => {
    createProfile(profile());
    await runScript(migrateScript);
    const before = countOf("__drizzle_migrations");
    const second = await runScript(migrateScript);
    expect(second.log).toEqual([`Migráció kész: ${store.db} \u2014 keresőindex újraépítve (1 profil).`]);
    expect(countOf("__drizzle_migrations")).toBe(before);
    expect(countOf("material_profiles")).toBe(1);
  });

  it("closes its connection when it is done", async () => {
    await runScript(migrateScript);
    expect(connectionOpen()).toBe(false);
  });
});

describe("scripts/seed.ts: the demo records", () => {
  const demoCounts = () => ({ profiles: countOf("material_profiles"), spools: countOf("spools"), purchases: countOf("purchases") });
  const summaryOf = (line: string) => /^DEMO seed kész: (\d+) profil, (\d+) tekercs, (\d+) vásárlás\.$/.exec(line);

  it("loads the demo into an empty store and reports what it created", async () => {
    const r = await runScript(seedScript);
    expect(r.thrown).toBeUndefined();
    expect(r.log).toHaveLength(1);
    const m = summaryOf(r.log[0]!);
    expect(m, r.log[0]).not.toBeNull();
    const counts = demoCounts();
    expect(counts.profiles).toBeGreaterThan(0);
    expect([counts.profiles, counts.spools, counts.purchases]).toEqual([Number(m![1]), Number(m![2]), Number(m![3])]);
    getDb();
    expect(hasDemo()).toBe(true);
  });

  it("closes its connection when it is done", async () => {
    await runScript(seedScript);
    expect(connectionOpen()).toBe(false);
  });

  it("does not load the demo twice: the second run says it is there and changes nothing", async () => {
    await runScript(seedScript);
    const before = demoCounts();
    const r = await runScript(seedScript);
    expect(r.log).toEqual(["A DEMO adatok már be vannak töltve (újratöltés: npm run db:seed -- --reset)."]);
    expect(demoCounts()).toEqual(before);
  });

  it("--reset removes the old demo records first and loads them again, and leaves the user's own data alone", async () => {
    await runScript(seedScript);
    const own = createProfile(profile({ sku: "MINE-1", productName: "My own filament" }));
    const demoOnly = demoCounts();
    const r = await runScript(seedScript, ["--reset"]);
    expect(summaryOf(r.log[0]!), r.log[0]).not.toBeNull();
    expect(demoCounts()).toEqual(demoOnly); // the demo is back, once, next to the user's profile
    getDb();
    const mine = getDb()
      .select({ id: schema.materialProfiles.id, isDemo: schema.materialProfiles.isDemo })
      .from(schema.materialProfiles)
      .all();
    expect(mine.find((p) => p.id === own)?.isDemo).toBe(false);
    expect(mine.filter((p) => p.isDemo).length).toBe(demoOnly.profiles - 1);
  });

  it("--reset leaves the user's own purchase, its spools and its items alone, whatever the table", async () => {
    await runScript(seedScript);
    const own = createProfile(profile({ sku: "MINE-2", productName: "Another own filament" }));
    createPurchase({
      purchasedAt: "2026-11-01",
      seller: "Own shop",
      orderReference: null,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId: own, variant: null, quantity: 2, unitPrice: 5000, shippingShare: null, discountShare: null }],
    });
    closeDb();
    await runScript(seedScript, ["--reset"]);
    const db = new Database(store.db, { readonly: true, fileMustExist: true });
    try {
      const n = (sql: string, ...args: number[]) => (db.prepare(sql).get(...args) as { n: number }).n;
      expect(n("SELECT COUNT(*) AS n FROM purchases WHERE is_demo = 0")).toBe(1);
      expect(n("SELECT COUNT(*) AS n FROM spools WHERE profile_id = ? AND is_demo = 0", own)).toBe(2);
      expect(n("SELECT COUNT(*) AS n FROM purchase_items WHERE profile_id = ?", own)).toBe(1);
      expect(n("SELECT COUNT(*) AS n FROM material_profiles WHERE id = ?", own)).toBe(1);
    } finally {
      db.close();
    }
  });

  it("--reset on a store with no demo just loads it", async () => {
    const r = await runScript(seedScript, ["--reset"]);
    expect(summaryOf(r.log[0]!), r.log[0]).not.toBeNull();
    expect(demoCounts().profiles).toBeGreaterThan(0);
  });
});
