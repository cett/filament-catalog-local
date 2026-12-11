import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile, deleteProfile, getProfileFull } from "@/server/profiles";
import { addSpool, createPurchase, deletePurchase, deleteSpool } from "@/server/stock";
import { profile } from "./helpers";

// Guards around the JSON import of purchases and spools: the whole-or-nothing rule with an uncertain (`review`) profile, the
// duplicate check of a purchase (including NULL columns) and the conservative spool rule. Every cell uses its own brand and
// order references, because all cells of this file share one database.
type Json = ReturnType<typeof exportJson>;
type Doc = {
  profiles: { ref: number; fields: Record<string, unknown> }[];
  purchases: { ref: number; order_reference: string | null; order_total: number | null; items: { profile_ref: number }[] }[];
  spools: { profile_ref: number; purchase_item_ref?: number | null }[];
};

let n = 0;
const brand = () => `GuardBrand${++n}`;
const fresh = (b: string, k: string, over: Parameters<typeof profile>[0] = {}) =>
  createProfile(profile({ brand: b, manufacturer: b, productName: `Guard ${k}`, sku: `${b}-${k}`, colorName: k, ...over }));
const item = (profileId: number, unitPrice = 5000) => ({
  profileId,
  quantity: 1,
  unitPrice,
  variant: null,
  shippingShare: null,
  discountShare: null,
});
const order = (ref: string | null, items: ReturnType<typeof item>[], over: Record<string, unknown> = {}) => ({
  purchasedAt: "2026-12-01",
  seller: "Shop",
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
  ...over,
});

/** The own export, narrowed to one brand: its profiles, the purchases of those profiles and their spools. */
const docOf = (b: string): Doc & Record<string, unknown> => {
  const full = JSON.parse(JSON.stringify(exportJson())) as Json & Doc;
  const refs = new Set(full.profiles.filter((p) => p.fields.brand === b).map((p) => p.ref));
  return {
    ...full,
    profiles: full.profiles.filter((p) => refs.has(p.ref)),
    purchases: full.purchases.filter((pu) => pu.items.some((i) => refs.has(i.profile_ref))),
    spools: full.spools.filter((s) => refs.has(s.profile_ref)),
  };
};
const ordersOf = (ref: string) =>
  getDb()
    .select()
    .from(schema.purchases)
    .all()
    .filter((p) => p.orderReference === ref);
const spoolsOf = (profileId: number) =>
  getDb()
    .select()
    .from(schema.spools)
    .all()
    .filter((s) => s.profileId === profileId);
const itemsOf = (purchaseId: number) =>
  getDb()
    .select()
    .from(schema.purchaseItems)
    .all()
    .filter((i) => i.purchaseId === purchaseId);
const totals = () => ({
  profiles: getDb().select().from(schema.materialProfiles).all().length,
  purchases: getDb().select().from(schema.purchases).all().length,
  items: getDb().select().from(schema.purchaseItems).all().length,
  spools: getDb().select().from(schema.spools).all().length,
});
/** Removes the profile with its spools (the "other machine" does not have it). */
function dropProfile(id: number) {
  for (const s of getProfileFull(id, getDb())?.spools ?? []) deleteSpool(s.id, getDb());
  deleteProfile(id, getDb());
}

describe("JSON import: the currency of a purchase", () => {
  it("a purchase in another currency than the system currency is left out, with the #ref in errors; nothing is converted", () => {
    const b = brand();
    const p = fresh(b, "Cur");
    createPurchase(order("GUARD-CUR", [item(p)]));
    const doc = docOf(b);
    const pu = doc.purchases.find((x) => x.order_reference === "GUARD-CUR")!;
    // the stored row goes away and the file carries it in EUR: the system currency is HUF (no purchase is left to change it)
    deletePurchase(pu.ref, getDb());
    Object.assign(pu, { currency: "EUR" }); // the export type of a purchase row does not name the currency: the file carries it

    const r = importJsonExport(doc);

    expect(r.errors.some((m) => m.includes(`#${pu.ref}`) && m.includes("EUR") && m.includes("HUF"))).toBe(true);
    expect(r.purchases).toBe(0);
    expect(ordersOf("GUARD-CUR")).toHaveLength(0);
  });
});

describe("JSON import: a purchase with an uncertain profile", () => {
  it("is left out as a whole, with the #ref in errors; no item, no spool of the uncertain profile, the count rises", () => {
    const b = brand();
    // no SKU: with one, the matcher would find the profile exactly
    const uncertain = fresh(b, "Unc", { sku: null });
    const ordinary = fresh(b, "Ord");
    createPurchase(order("GUARD-A", [item(uncertain), item(ordinary)]));
    const doc = docOf(b);
    const pu = doc.purchases.find((p) => p.order_reference === "GUARD-A");
    expect(pu).toBeDefined();
    // "other machine": the ordinary profile and the purchase are gone; the stored profile has a raw material name, the
    // incoming row has none (same family): the one genuinely unknown case of the matcher = `review`
    deletePurchase(pu!.ref, getDb());
    dropProfile(ordinary);
    delete doc.profiles.find((p) => p.ref === uncertain)!.fields.material_name_raw;
    // deleting the purchase took its spools with it; the file still carries the spool of the uncertain profile
    expect(doc.spools.some((s) => s.profile_ref === uncertain && s.purchase_item_ref != null)).toBe(true);
    expect(spoolsOf(uncertain)).toHaveLength(0);

    const r = importJsonExport(doc);

    expect(r.errors.some((m) => m.includes(`#${pu!.ref}`))).toBe(true);
    expect(r.uncertain?.count).toBe(1);
    expect(r.purchases).toBe(0);
    expect(ordersOf("GUARD-A")).toHaveLength(0);
    expect(
      getDb()
        .select()
        .from(schema.purchaseItems)
        .all()
        .filter((i) => i.profileId === uncertain),
    ).toHaveLength(0);
    expect(spoolsOf(uncertain)).toHaveLength(0); // no spool for the uncertain profile
  });

  it("two identical stored profiles (the `multiple` case): reloading the own export does not duplicate the order", () => {
    const b = brand();
    const twinA = fresh(b, "Twin", { sku: null });
    fresh(b, "Twin", { sku: null });
    createPurchase(order("GUARD-B", [item(twinA)]));
    const doc = docOf(b);
    const before = totals();

    for (let run = 0; run < 2; run++) {
      const r = importJsonExport(doc);
      expect(r.created).toBe(0);
      expect(r.purchases).toBe(0);
      expect(r.errors.some((m) => m.includes(`#${doc.purchases[0].ref}`))).toBe(true);
      expect(ordersOf("GUARD-B")).toHaveLength(1);
    }
    expect(totals()).toEqual(before);
  });
});

describe("JSON import: the duplicate check of a purchase", () => {
  it("recognises the same purchase when seller, order reference and date are all NULL", () => {
    const b = brand();
    const p = fresh(b, "Null");
    createPurchase(order(null, [item(p)], { seller: null, purchasedAt: null, orderTotal: 4242 }));
    const doc = docOf(b);
    const before = totals();
    for (let run = 0; run < 2; run++) {
      const r = importJsonExport(doc);
      expect(r.errors).toEqual([]);
      expect(r.purchases).toBe(0);
    }
    expect(totals()).toEqual(before);
  });

  it("a purchase that differs in the total is a different purchase: it is imported, with its spool on the existing profile", () => {
    const b = brand();
    const p = fresh(b, "Diff");
    createPurchase(order("GUARD-D", [item(p)]));
    const doc = docOf(b);
    doc.purchases[0].order_total = 99999;
    const spoolsBefore = spoolsOf(p).length;

    const r = importJsonExport(doc);

    expect(r.errors).toEqual([]);
    expect(r.purchases).toBe(1);
    expect(r.created).toBe(0);
    const orders = ordersOf("GUARD-D");
    expect(orders).toHaveLength(2);
    const added = orders.find((o) => o.orderTotal === 99999)!;
    const its = itemsOf(added.id);
    expect(its).toHaveLength(1);
    expect(its[0].profileId).toBe(p); // bound to the existing profile
    expect(spoolsOf(p)).toHaveLength(spoolsBefore + 1); // the spool came in through the new item
    expect(spoolsOf(p).some((s) => s.purchaseItemId === its[0].id)).toBe(true);
  });

  it("a purchase without currency and source kind is imported with the defaults (HUF, manual)", () => {
    const b = brand();
    const p = fresh(b, "Def");
    createPurchase(order("GUARD-DEF", [item(p)]));
    const doc = docOf(b);
    const pu = doc.purchases[0] as unknown as Record<string, unknown>;
    deletePurchase(pu.ref as number, getDb());
    delete pu.currency;
    delete pu.source_kind;

    const r = importJsonExport(doc);

    expect(r.errors).toEqual([]);
    expect(r.purchases).toBe(1);
    const row = ordersOf("GUARD-DEF")[0];
    expect(row.currency).toBe("HUF");
    expect(row.sourceKind).toBe("manual");
  });

  it("a mixed file imported twice: the second run adds no purchase, item, spool or profile", () => {
    const b = brand();
    const kept = fresh(b, "Kept");
    const gone = fresh(b, "Gone");
    createPurchase(order("GUARD-C", [item(kept), item(gone)]));
    const doc = docOf(b);
    deletePurchase(doc.purchases[0].ref, getDb());
    for (const s of spoolsOf(kept)) deleteSpool(s.id, getDb());
    dropProfile(gone);

    const first = importJsonExport(doc);
    expect(first.errors).toEqual([]);
    expect(first.purchases).toBe(1);
    expect(first.created).toBe(1);
    const afterFirst = totals();
    expect(itemsOf(ordersOf("GUARD-C")[0].id)).toHaveLength(2);

    const second = importJsonExport(doc);
    expect(second.errors).toEqual([]);
    expect(second.purchases).toBe(0);
    expect(second.created).toBe(0);
    expect(second.spools).toBe(0);
    expect(totals()).toEqual(afterFirst);
  });
});

// Identity of a purchase = header (seller, order reference, date, currency, total) AND items, compared as a count: the stored
// purchases of an identity are counted before the first insert, each purchase of the file uses one up, inserted ones do not count.
describe("JSON import: two purchases with the same header (no order reference)", () => {
  /** Two purchases that share the whole header and differ only in their items; the seller is unique to the cell. */
  const twoWithSameHeader = (b: string) => {
    const p1 = fresh(b, "One");
    const p2 = fresh(b, "Two");
    const head = { seller: b, purchasedAt: "2026-12-05", orderTotal: 31337 };
    createPurchase(order(null, [item(p1, 5000)], head));
    createPurchase(order(null, [item(p2, 6000)], head));
    return docOf(b);
  };
  const bySeller = (s: string) =>
    getDb()
      .select()
      .from(schema.purchases)
      .all()
      .filter((p) => p.seller === s);
  const wipe = (s: string, keep = 0) => {
    for (const p of bySeller(s).slice(keep)) deletePurchase(p.id, getDb());
  };

  it("both are imported into an empty database, with their items and spools (same header, different items)", () => {
    const b = brand();
    const doc = twoWithSameHeader(b);
    expect(doc.purchases).toHaveLength(2);
    wipe(b);
    expect(bySeller(b)).toHaveLength(0);

    const r = importJsonExport(doc);

    expect(r.errors).toEqual([]);
    expect(r.purchases).toBe(2);
    const rows = bySeller(b);
    expect(rows).toHaveLength(2);
    expect(rows.map((p) => itemsOf(p.id).length)).toEqual([1, 1]);
    expect(r.spools).toBe(2); // each spool followed its new item onto the existing profile
  });

  // The stored one is the first or the second of the file: the items, not the position, decide which one is "already there".
  for (const stays of ["first", "second"] as const) {
    it(`with the ${stays} of them already stored, only the other one is imported`, () => {
      const b = brand();
      const doc = twoWithSameHeader(b);
      const [one, two] = bySeller(b);
      deletePurchase((stays === "first" ? two : one).id, getDb());
      expect(bySeller(b)).toHaveLength(1);
      const keptProfile = itemsOf(bySeller(b)[0].id)[0].profileId;

      const r = importJsonExport(doc);

      expect(r.errors).toEqual([]);
      expect(r.purchases).toBe(1);
      const rows = bySeller(b);
      expect(rows).toHaveLength(2);
      const profiles = rows.flatMap((p) => itemsOf(p.id).map((i) => i.profileId));
      expect(new Set(profiles).size).toBe(2); // one purchase per profile, the stored one is not doubled
      expect(profiles.filter((id) => id === keptProfile)).toHaveLength(1);
    });
  }

  it("two identical purchases of one file are both imported; the same file again adds nothing", () => {
    const b = brand();
    const p = fresh(b, "Same");
    const head = { seller: b, purchasedAt: "2026-12-06", orderTotal: 777 };
    createPurchase(order(null, [item(p, 5000)], head));
    createPurchase(order(null, [item(p, 5000)], head));
    const doc = docOf(b);
    expect(doc.purchases).toHaveLength(2);
    wipe(b);

    const first = importJsonExport(doc);
    expect(first.purchases).toBe(2);
    expect(bySeller(b)).toHaveLength(2);

    const second = importJsonExport(doc);
    expect(second.errors).toEqual([]);
    expect(second.purchases).toBe(0);
    expect(bySeller(b)).toHaveLength(2);
  });

  it("the count decides: two identical in the file, one stored: one is imported; two stored, one in the file: none", () => {
    const b = brand();
    const p = fresh(b, "Count");
    const head = { seller: b, purchasedAt: "2026-12-07", orderTotal: 888 };
    createPurchase(order(null, [item(p, 5000)], head));
    createPurchase(order(null, [item(p, 5000)], head));
    const doc = docOf(b);
    wipe(b, 1); // one stored, the file has two

    expect(importJsonExport(doc).purchases).toBe(1);
    expect(bySeller(b)).toHaveLength(2);

    // two stored now; a file with only one of them adds nothing
    const single = { ...doc, purchases: [doc.purchases[0]] };
    expect(importJsonExport(single).purchases).toBe(0);
    expect(bySeller(b)).toHaveLength(2);
  });
});

describe("JSON import: the spools of a purchase that is left out", () => {
  /** A purchase with an uncertain profile (no SKU, stored with a raw name) and a second profile; both items have a spool. */
  const setup = (second: "new" | "existing") => {
    const b = brand();
    const uncertain = fresh(b, "Unc", { sku: null });
    const other = fresh(b, "Oth");
    createPurchase(order(`F2-${b}`, [item(uncertain), item(other)]));
    const doc = docOf(b);
    const original = JSON.parse(JSON.stringify(doc)) as typeof doc;
    const pu = doc.purchases[0];
    deletePurchase(pu.ref, getDb()); // takes the spools of its items with it
    if (second === "new") dropProfile(other);
    // the incoming row has no raw material name: against the stored one that is the `review` case
    delete doc.profiles.find((p) => p.ref === uncertain)!.fields.material_name_raw;
    return { b, doc, original, pu, other };
  };
  const profileBySku = (sku: string) =>
    getDb()
      .select()
      .from(schema.materialProfiles)
      .all()
      .find((p) => p.sku === sku);

  it("a spool of the new profile of that purchase is not imported (no orphan spool)", () => {
    const { b, doc, pu } = setup("new");
    expect(doc.spools.some((s) => s.profile_ref !== pu.items[0].profile_ref && s.purchase_item_ref != null)).toBe(true);
    const before = totals();

    const r = importJsonExport(doc);

    expect(r.errors.some((m) => m.includes(`#${pu.ref}`))).toBe(true);
    expect(r.created).toBe(1); // the new profile itself is created
    expect(r.spools).toBe(0);
    expect(r.purchases).toBe(0);
    const created = profileBySku(`${b}-Oth`)!;
    expect(spoolsOf(created.id)).toHaveLength(0);
    expect(totals()).toEqual({ ...before, profiles: before.profiles + 1 });
  });

  it("after the uncertain profile is resolved the same file imports the purchase once, with exactly one spool", () => {
    const { b, doc, original, pu } = setup("new");
    importJsonExport(doc); // the purchase is left out, the new profile exists now
    const created = profileBySku(`${b}-Oth`)!;
    expect(spoolsOf(created.id)).toHaveLength(0);

    const r = importJsonExport(original); // resolved: the stored profile is an exact match again

    expect(r.errors).toEqual([]);
    expect(r.purchases).toBe(1);
    expect(ordersOf(`F2-${b}`)).toHaveLength(1);
    expect(r.spools).toBe(2); // one per item of the purchase, as in the source
    expect(spoolsOf(created.id)).toHaveLength(1); // the spool of the new profile exists exactly once
    expect(pu.items).toHaveLength(2);
  });

  it("a spool of an existing profile in a left-out purchase is not imported either", () => {
    const { doc, pu } = setup("existing");
    const before = totals();

    const r = importJsonExport(doc);

    expect(r.errors.some((m) => m.includes(`#${pu.ref}`))).toBe(true);
    expect(r.created).toBe(0);
    expect(r.spools).toBe(0);
    expect(totals()).toEqual(before);
  });
});

describe("JSON import: spools of an existing profile", () => {
  it("a spool without a purchase item of this run is not imported", () => {
    const b = brand();
    const p = fresh(b, "Loose");
    addSpool(p, { status: "sealed", initialWeightG: 1000 } as Parameters<typeof addSpool>[1]);
    const doc = docOf(b);
    expect(doc.spools.length).toBeGreaterThan(0);
    expect(doc.purchases).toHaveLength(0);
    const before = totals();

    const r = importJsonExport(doc);

    expect(r.errors).toEqual([]);
    expect(r.spools).toBe(0);
    expect(r.purchases).toBe(0);
    expect(totals()).toEqual(before);
  });
});
