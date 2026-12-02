// Pin of hasDemo and removeDemo (src/server/demo.ts), written on the code BEFORE the file is split into a folder. Written once
// by UPDATE_GOLDEN=1 and never edited. The load dump itself is in demo-load-pin.test.ts (a fresh database of its own).
//
// What is pinned, in one scripted sequence on one fresh database (the cells depend on each other's state, as removeDemo does):
//  1. an empty database: hasDemo is false and removeDemo changes nothing (the `ids.length` guard, the empty arm);
//  2. an own profile with a spool, a note, a source and a purchase, none of them demo rows;
//  3. exactly ONE demo profile: hasDemo is true (a list of one, `limit 1` / `> 0`), removeDemo removes it and nothing else:
//     every table except the audit log equals the state of step 2;
//  4. the full demo, then a spool flagged demo on an own profile, and a spool and a purchase item that are NOT demo rows but sit on a demo profile (removeDemo deletes
//     them with the profile: spools by profile, items by profile; the purchase row they leave stays): the dump after
//     removeDemo is the golden "demo-remove-dump.json", and every row of step 2 is still in it unchanged.
// SQL default timestamps are rewritten to "<sql-now>" (db-dump.ts), the `new Date()` sites are fixed. TZ is UTC.
//
// Not observable by any data (equivalent mutants, named): the `.limit(1)` of hasDemo (the test is "any row", a limit of one
// only saves reading rows); the `if (ids.length)` guard of removeDemo (an inArray over an empty list is an always-false filter,
// so the three deletes touch no row); the transaction around removeDemo (it only gives atomicity, and the three deletes
// remove every row that a restrict key points at, so no data makes one of them fail half way).
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { hasDemo, loadDemo, removeDemo } from "@/server/demo";
import { addNote, addSource, createProfile } from "@/server/profiles";
import { addSpool, createPurchase } from "@/server/stock";
import { profile } from "../helpers";
import { FIXED_CLOCK, dumpAll, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

const spool = (v: object) => v as Parameters<typeof addSpool>[1];
const purchase = (v: object) => createPurchase(v as Parameters<typeof createPurchase>[0]);

describe("hasDemo and removeDemo", () => {
  it("removes exactly the demo rows and the rows that hang on a demo profile", () => {
    // 1. empty
    const empty = JSON.stringify(dumpAll());
    expect(hasDemo()).toBe(false);
    removeDemo();
    expect(JSON.stringify(dumpAll())).toBe(empty);

    // 2. an own profile with its children (a name with the awkward characters, a stored empty string in a spool field)
    const own = createProfile(profile({ sku: "OWN-1", colorName: 'Own & <Mine>, "quoted"' }));
    const ownSpool = addSpool(own, spool({ initialWeightG: 1000, remainingG: 0, location: "" }));
    addNote(own, { body: "own note", notedAt: "2026-02-02" });
    addSource(own, {
      url: "https://example.test/own",
      title: "own source",
      sourceType: "manufacturer",
      retrievedAt: "2026-02-03T10:00:00Z",
      fields: [],
      excerpt: "x",
    });
    const ownPurchase = purchase({ purchasedAt: "2026-02-04", seller: "Own Shop", items: [{ profileId: own, quantity: 1, unitPrice: 0 }] });
    const stateOwn = dumpAll();

    // 3. exactly one demo profile
    createProfile(profile({ sku: "DEMO-ONE", colorName: "One" }), {}, { isDemo: true });
    expect(hasDemo()).toBe(true);
    removeDemo();
    expect(hasDemo()).toBe(false);
    const afterOne = dumpAll();
    for (const [table, rows] of Object.entries(stateOwn.tables)) {
      if (table === "audit_events") continue;
      expect(afterOne.tables[table], table).toEqual(rows);
    }

    // 4. the full demo plus two rows that are not demo rows but hang on a demo profile
    expect(loadDemo()).not.toBeNull();
    expect(hasDemo()).toBe(true);
    const demoProfile = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.isDemo, true)).all()[0].id;
    addSpool(demoProfile, spool({ initialWeightG: 500 }));
    // a spool flagged demo that sits on an OWN profile: removed by its flag alone, the own profile stays
    addSpool(own, spool({ initialWeightG: 250 }), { isDemo: true });
    purchase({ purchasedAt: "2026-02-05", seller: "Mixed Shop", items: [{ profileId: demoProfile, quantity: 2, unitPrice: 12 }] });
    removeDemo();
    expect(hasDemo()).toBe(false);
    const final = dumpAll();
    pinJson(GOLDEN_DIR, "demo-remove-dump", final);

    // the own rows survived unchanged (ids and content), the own spool and purchase among them
    for (const table of ["material_profiles", "spools", "notes", "sources", "purchases", "purchase_items"]) {
      for (const row of stateOwn.tables[table]) expect(final.tables[table], table).toContainEqual(row);
    }
    expect(final.tables.spools.some((r) => r.id === ownSpool.id)).toBe(true);
    expect(final.tables.purchases.some((r) => r.id === ownPurchase.purchaseId)).toBe(true);
  });
});
