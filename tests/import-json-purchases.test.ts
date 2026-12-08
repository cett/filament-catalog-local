import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile, deleteProfile, getProfileFull } from "@/server/profiles";
import { createPurchase, deletePurchase, deleteSpool } from "@/server/stock";
import { profile } from "./helpers";

const counts = () => {
  const db = getDb();
  return {
    profiles: db.select().from(schema.materialProfiles).all().length,
    purchases: db.select().from(schema.purchases).all().length,
    items: db.select().from(schema.purchaseItems).all().length,
    spools: db.select().from(schema.spools).all().length,
  };
};

const item = (profileId: number, unitPrice: number) => ({
  profileId,
  quantity: 1,
  unitPrice,
  variant: null,
  shippingShare: null,
  discountShare: null,
});
const order = (ref: string, items: ReturnType<typeof item>[]) => ({
  purchasedAt: "2026-12-01",
  seller: "Bolt",
  orderReference: ref,
  currency: "HUF",
  shippingTotal: 1000,
  discountTotal: null,
  orderTotal: 11000,
  sourceKind: "manual" as const,
  sourceReference: null,
  notes: null,
  receivedAt: "2026-12-02",
  location: null,
  items,
});

/** Törli a profilt a tekercseivel együtt. */
function dropProfile(id: number) {
  const db = getDb();
  for (const s of getProfileFull(id, db)?.spools ?? []) deleteSpool(s.id, db);
  deleteProfile(id, db);
}

describe("JSON-import: rendelések meglévő és új profillal", () => {
  it("vegyes rendelés: minden tétel és tekercs bekerül, a meglévő profil a meglévő azonosítóval", () => {
    const a = createProfile(profile({ sku: "MIX-A", colorName: "Piros" }));
    const b = createProfile(profile({ sku: "MIX-B", colorName: "Kék" }));
    createPurchase(order("MIX-1", [item(a, 5000), item(b, 5000)]));
    const json = JSON.parse(JSON.stringify(exportJson()));
    const pu = json.purchases.find((p: { order_reference: string }) => p.order_reference === "MIX-1");

    // "másik gép": az A profil megvan, a B és a rendelés nincs
    deletePurchase(pu.ref, getDb());
    for (const s of getProfileFull(a)?.spools ?? []) deleteSpool(s.id, getDb());
    dropProfile(b);
    const before = counts();

    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    const db = getDb();
    const imported = db
      .select()
      .from(schema.purchases)
      .all()
      .filter((p) => p.orderReference === "MIX-1");
    expect(imported).toHaveLength(1);
    expect(imported[0].orderTotal).toBe(11000);
    const items = db
      .select()
      .from(schema.purchaseItems)
      .all()
      .filter((i) => i.purchaseId === imported[0].id);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.profileId)).toContain(a); // a meglévő profilhoz kötve, nem új másolathoz
    const itemIds = new Set(items.map((i) => i.id));
    expect(
      db
        .select()
        .from(schema.spools)
        .all()
        .filter((s) => s.purchaseItemId !== null && itemIds.has(s.purchaseItemId)),
    ).toHaveLength(2);
    expect(counts().profiles).toBe(before.profiles + 1); // csak B jött létre újra
  });

  it("a saját export visszatöltése nem duplikál rendelést, tételt, tekercset vagy profilt", () => {
    const c = createProfile(profile({ sku: "SELF-C", colorName: "Zöld" }));
    createPurchase(order("SELF-1", [item(c, 4000)]));
    const json = JSON.parse(JSON.stringify(exportJson()));
    const before = counts();
    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    expect(rep.created).toBe(0);
    expect(rep.purchases).toBe(0);
    expect(rep.spools).toBe(0);
    expect(counts()).toEqual(before);
  });

  it("ha egy tétel profilja nem olvasható be, a rendelés egészben kimarad, hibaüzenettel (nem részösszeggel)", () => {
    const d = createProfile(profile({ sku: "BAD-D", colorName: "Sárga" }));
    const e = createProfile(profile({ sku: "BAD-E", colorName: "Lila" }));
    createPurchase(order("BAD-1", [item(d, 5000), item(e, 5000)]));
    const json = JSON.parse(JSON.stringify(exportJson()));
    const pu = json.purchases.find((p: { order_reference: string }) => p.order_reference === "BAD-1");
    deletePurchase(pu.ref, getDb());
    dropProfile(d);
    dropProfile(e);
    // az egyik profil érvénytelen (kötelező mező hiányzik)
    const bad = json.profiles.find((p: { ref: number }) => p.ref === d);
    bad.fields.product_name = "";

    const rep = importJsonExport(json);
    expect(rep.errors.some((m) => m.includes(`#${pu.ref}`))).toBe(true);
    expect(
      getDb()
        .select()
        .from(schema.purchases)
        .all()
        .filter((p) => p.orderReference === "BAD-1"),
    ).toHaveLength(0);
  });
});
