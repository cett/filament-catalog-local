import { describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import { profile } from "./helpers";

// A backup restored into an empty database must not lose a purchase when the file holds two DIFFERENT profiles with one SKU (the
// fixture shaped like a real backup: the second profile differs in the colour name and has no raw material name, so the matcher
// is unsure about it).
// Those two rows are two products of the file itself: a `review` whose every candidate was created by the same import is created.
// A candidate stored before the import still makes the row a skip, so an edited stored profile is never doubled.

const counts = () => {
  const db = getDb();
  return {
    profiles: db.select().from(schema.materialProfiles).all().length,
    purchases: db.select().from(schema.purchases).all().length,
    items: db.select().from(schema.purchaseItems).all().length,
    spools: db.select().from(schema.spools).all().length,
    events: db.select().from(schema.spoolEvents).all().length,
  };
};

/** An empty database, as after a fresh install: every user table is emptied, the settings stay. */
const emptyDb = () => {
  const sqlite = getSqlite();
  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite.exec(
      [
        "spool_events",
        "spools",
        "purchase_items",
        "purchases",
        "technical_specs",
        "sources",
        "field_provenance",
        "notes",
        "print_profiles",
        "prints",
        "documents",
        "imports",
        "audit_events",
        "material_profiles",
      ]
        .map((t) => `DELETE FROM ${t};`)
        .join(" "),
    );
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
};

const item = (profileId: number) => ({
  profileId,
  quantity: 1,
  unitPrice: 5000,
  variant: null,
  shippingShare: null,
  discountShare: null,
});
const order = (ref: string, profileId: number) => ({
  purchasedAt: "2026-12-01",
  seller: "Bolt",
  orderReference: ref,
  currency: "HUF",
  shippingTotal: 1000,
  discountTotal: null,
  orderTotal: 6000,
  sourceKind: "manual" as const,
  sourceReference: null,
  notes: null,
  receivedAt: "2026-12-02",
  location: null,
  items: [item(profileId)],
});

/** Two profiles with one SKU: the second one another colour name and no raw material name (a fixture, no real data). */
const twins = () => {
  const a = createProfile(
    profile({ brand: "Restore", manufacturer: "Restore", productName: "Restore PLA", sku: "FIXTURE-SKU-1", colorName: "Grey" }),
  );
  const b = createProfile(
    profile({
      brand: "Restore",
      manufacturer: "Restore",
      productName: "Restore PLA",
      sku: "FIXTURE-SKU-1",
      colorName: "Texture Grey",
      materialNameRaw: null,
    }),
  );
  createPurchase(order("RST-A", a));
  createPurchase(order("RST-B", b));
  return { a, b };
};

describe("the JSON restore into an empty database keeps every profile, purchase and spool", () => {
  it("two profiles with one SKU and different colours: both come back with their purchases and spools, nothing reported lost", () => {
    emptyDb();
    twins();
    const doc = JSON.parse(JSON.stringify(exportJson()));
    const before = counts();
    expect(before.profiles).toBe(2);
    expect(before.spools).toBeGreaterThan(0);

    emptyDb();
    const r = importJsonExport(doc);
    expect(r.errors).toEqual([]);
    expect(r.uncertain).toBeUndefined();
    expect(r.created).toBe(2);
    expect(counts()).toEqual(before);
  });

  it("the same file again into the same database adds nothing", () => {
    emptyDb();
    twins();
    const doc = JSON.parse(JSON.stringify(exportJson()));
    const before = counts();
    emptyDb();
    importJsonExport(doc);
    const again = importJsonExport(doc);
    expect(again.created).toBe(0);
    expect(again.errors).toEqual([]);
    expect(counts()).toEqual(before);
  });

  it("three identical profiles in the file: one profile is created, the others match it and nothing is doubled", () => {
    emptyDb();
    for (let k = 0; k < 3; k++) {
      createProfile(profile({ brand: "Triple", manufacturer: "Triple", productName: "Triple PLA", sku: null }));
    }
    const doc = JSON.parse(JSON.stringify(exportJson()));
    expect(doc.profiles.length).toBe(3);

    emptyDb();
    const r = importJsonExport(doc);
    expect(r.created).toBe(1);
    expect(r.skipped).toBe(2);
    expect(r.uncertain).toBeUndefined();
    expect(counts().profiles).toBe(1);
  });

  it("a stored profile is a candidate too: the row stays skipped, its purchase is reported with the lost spool count", () => {
    // the file: C (another colour, created by the import) and Q (no colour, no raw name): Q is unsure against BOTH C and the stored S
    emptyDb();
    const c = createProfile(profile({ brand: "Mix", manufacturer: "Mix", productName: "Mix PLA", sku: null, colorName: "Blue" }));
    const q = createProfile(
      profile({ brand: "Mix", manufacturer: "Mix", productName: "Mix PLA", sku: null, colorName: null, materialNameRaw: null }),
    );
    createPurchase(order("MIX-C", c));
    createPurchase(order("MIX-Q", q));
    const doc = JSON.parse(JSON.stringify(exportJson()));

    // the database of the restore already holds S (the same product, a stored edited profile); the file is imported into it
    emptyDb();
    createProfile(profile({ brand: "Mix", manufacturer: "Mix", productName: "Mix PLA", sku: null, colorName: "Red" }));
    const r = importJsonExport(doc);

    expect(r.created).toBe(1); // C: its only candidate is the stored S with another colour, so C is a different product
    expect(r.uncertain?.count).toBe(1); // Q stays out: S is a candidate that was NOT created by this import
    const lost = r.errors.filter((e) => /1 spools were not restored|1 tekercs nem lett visszaállítva/.test(e));
    expect(lost).toHaveLength(1);
    expect(counts().profiles).toBe(2); // S and C; Q is not doubled
  });
});
