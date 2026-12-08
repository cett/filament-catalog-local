import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile, deleteProfile, getProfileFull } from "@/server/profiles";
import { applyPurchaseUpdate, createPurchase, deletePurchase, deleteSpool, planPurchaseUpdate, updateSpool } from "@/server/stock";
import type { PurchaseUpdateInput } from "@/server/stock";
import { profile } from "./helpers";

// An edited purchase leaves the application in an export and comes back through an import (the own export read back, or another
// machine). The edit deletes, creates and moves spools, so these cells prove that the round trip neither duplicates the purchase,
// its items or its spools, nor leaves a spool behind without its purchase, and that a purchase that is left out takes its spools along.
let n = 0;
const db = () => getDb();
const fresh = (netWeightG = 1000) => {
  const b = `RtBrand${++n}`;
  return createProfile(profile({ brand: b, manufacturer: b, productName: `Rt ${n}`, sku: `${b}-SKU`, netWeightG }));
};
const counts = () => ({
  profiles: db().select().from(schema.materialProfiles).all().length,
  purchases: db().select().from(schema.purchases).all().length,
  items: db().select().from(schema.purchaseItems).all().length,
  spools: db().select().from(schema.spools).all().length,
});
const item = (profileId: number, quantity: number, unitPrice: number) => ({
  profileId,
  quantity,
  unitPrice,
  variant: null,
  shippingShare: null,
  discountShare: null,
});

/** A purchase with two items (3 + 2 spools), identified by its order reference. */
function seed() {
  const a = fresh();
  const b = fresh();
  const ref = `RT-${++n}`;
  const made = createPurchase({
    purchasedAt: "2026-12-01",
    seller: "Shop",
    orderReference: ref,
    currency: "HUF",
    shippingTotal: 1000,
    discountTotal: null,
    orderTotal: null,
    sourceReference: null,
    notes: null,
    receivedAt: "2026-12-02",
    location: "Shelf",
    items: [item(a, 3, 5000), item(b, 2, 6000)],
  });
  return { a, b, ref, ...made };
}

/** The stored purchase as an update input; `edit` changes it. The edit is applied exactly as the summary step does it. */
function edit(purchaseId: number, change: (i: { items: Record<string, unknown>[]; [k: string]: unknown }) => void) {
  const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, purchaseId)).get()!;
  const rows = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).all();
  const input = {
    purchasedAt: p.purchasedAt,
    seller: p.seller,
    orderReference: p.orderReference,
    currency: p.currency,
    shippingTotal: p.shippingTotal,
    discountTotal: p.discountTotal,
    orderTotal: p.orderTotal,
    sourceKind: p.sourceKind as "manual",
    sourceReference: p.sourceReference,
    notes: p.notes,
    receivedAt: "2026-12-09",
    location: "Shelf B",
    items: rows.map((r) => ({
      id: r.id,
      profileId: r.profileId,
      variant: r.variant,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      shippingShare: r.shippingShare,
      discountShare: r.discountShare,
    })),
  };
  change(input);
  const plan = planPurchaseUpdate(purchaseId, input as PurchaseUpdateInput);
  applyPurchaseUpdate(purchaseId, input as PurchaseUpdateInput, plan.fingerprint);
}
const asJson = () => JSON.parse(JSON.stringify(exportJson()));
const purchaseOf = (ref: string) =>
  db()
    .select()
    .from(schema.purchases)
    .all()
    .filter((p) => p.orderReference === ref);
const itemsOf = (purchaseId: number) =>
  db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).all();
const spoolsOfProfile = (profileId: number) => db().select().from(schema.spools).where(eq(schema.spools.profileId, profileId)).all();
/** Spools whose item is gone or that have no item at all: what an unclean edit or import would leave behind. */
const orphans = () => {
  const itemIds = new Set(
    db()
      .select()
      .from(schema.purchaseItems)
      .all()
      .map((i) => i.id),
  );
  return db()
    .select()
    .from(schema.spools)
    .all()
    .filter((s) => s.purchaseItemId !== null && !itemIds.has(s.purchaseItemId));
};
const dropProfile = (id: number) => {
  for (const s of getProfileFull(id, db())?.spools ?? []) deleteSpool(s.id, db());
  deleteProfile(id, db());
};

/** An edit that deletes spools (3 -> 1), creates spools (2 -> 4), changes a price and the header. */
const bigEdit = (i: { items: Record<string, unknown>[]; [k: string]: unknown }) => {
  i.items[0].quantity = 1;
  i.items[0].unitPrice = 5500;
  i.items[1].quantity = 4;
  i.seller = "Edited Shop";
};

describe("an edited purchase and the export", () => {
  it("the own export read back adds nothing: no purchase, item or spool is duplicated and no spool is left without its item", () => {
    const m = seed();
    edit(m.purchaseId, bigEdit);
    const before = counts();
    const rep = importJsonExport(asJson());
    expect(rep.errors).toEqual([]);
    expect(rep.created).toBe(0);
    expect(rep.purchases).toBe(0);
    expect(rep.spools).toBe(0);
    expect(counts()).toEqual(before);
    expect(purchaseOf(m.ref)).toHaveLength(1);
    expect(orphans()).toEqual([]);
  });

  it("an item added or removed by the edit is exported as it is now: the removed item's spools are not in the export", () => {
    const m = seed();
    const c = fresh();
    edit(m.purchaseId, (i) => {
      i.items.splice(0, 1); // the first item and its three spools go
      i.items.push({ id: null, profileId: c, variant: null, quantity: 2, unitPrice: 7000, shippingShare: null, discountShare: null });
    });
    const json = asJson();
    const pu = json.purchases.find((p: { order_reference: string }) => p.order_reference === m.ref);
    expect(pu.items).toHaveLength(2);
    const exportedCodes = JSON.stringify(json);
    const gone = m.spoolCodes.slice(0, 3);
    for (const code of gone) expect(exportedCodes).not.toContain(code);
    const before = counts();
    expect(importJsonExport(json).created).toBe(0);
    expect(counts()).toEqual(before);
  });

  it("another machine: the purchase comes back as edited, with one spool per piece of each item and none without its item", () => {
    const m = seed();
    edit(m.purchaseId, bigEdit);
    const json = asJson();
    const edited = itemsOf(m.purchaseId).map((i) => ({ profileId: i.profileId, quantity: i.quantity, unitPrice: i.unitPrice }));
    // the other machine does not have this purchase or its spools
    deletePurchase(m.purchaseId, db());
    expect(purchaseOf(m.ref)).toHaveLength(0);
    expect(spoolsOfProfile(m.a)).toHaveLength(0);

    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    const back = purchaseOf(m.ref);
    expect(back).toHaveLength(1);
    expect(back[0].seller).toBe("Edited Shop");
    const items = itemsOf(back[0].id);
    expect(items.map((i) => ({ profileId: i.profileId, quantity: i.quantity, unitPrice: i.unitPrice }))).toEqual(edited);
    // exactly the edited quantities, as spools of the right item
    for (const it of items)
      expect(db().select().from(schema.spools).where(eq(schema.spools.purchaseItemId, it.id)).all()).toHaveLength(it.quantity);
    expect(spoolsOfProfile(m.a)).toHaveLength(1);
    expect(spoolsOfProfile(m.b)).toHaveLength(4);
    expect(orphans()).toEqual([]);
  });

  it("a started spool of an edited purchase keeps its data through the export and the read back", () => {
    const m = seed();
    updateSpool(m.spoolIds[0], { status: "open", remainingG: 420, remainingOrigin: "measured", notes: "mine" } as never);
    edit(m.purchaseId, (i) => {
      i.items[0].unitPrice = 5100; // a price edit with a started spool in the item
      i.items[0].quantity = 5;
    });
    const before = counts();
    expect(importJsonExport(asJson()).created).toBe(0);
    expect(counts()).toEqual(before);
    const started = db().select().from(schema.spools).where(eq(schema.spools.id, m.spoolIds[0])).get()!;
    expect([started.status, started.remainingG, started.notes]).toEqual(["open", 420, "mine"]);
  });

  it("a purchase that is left out (an unreadable profile) takes its spools along, also after an edit", () => {
    const m = seed();
    edit(m.purchaseId, bigEdit);
    const json = asJson();
    const codes = db()
      .select()
      .from(schema.spools)
      .all()
      .filter((s) => s.profileId === m.a || s.profileId === m.b)
      .map((s) => s.code);
    expect(codes).toHaveLength(5);
    deletePurchase(m.purchaseId, db());
    dropProfile(m.a);
    dropProfile(m.b);
    const bad = json.profiles.find((p: { ref: number }) => p.ref === m.a);
    bad.fields.product_name = ""; // one profile of the order cannot be read
    const rep = importJsonExport(json);
    expect(rep.errors.length).toBeGreaterThan(0);
    expect(purchaseOf(m.ref)).toHaveLength(0);
    // the other profile of the order may come back, but not a single spool of the purchase that stayed out
    const left = new Set(
      db()
        .select()
        .from(schema.spools)
        .all()
        .map((s) => s.code),
    );
    for (const code of codes) expect(left.has(code)).toBe(false);
    expect(orphans()).toEqual([]);
  });
});
