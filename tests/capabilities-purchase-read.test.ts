import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { profile } from "./helpers";
import { codeOf, dump, keyOf, okOf, read } from "./capabilities-read-helpers";

// The purchase reads: the Purchases page's list one window at a time, one purchase the way its edit page loads it, and the sellers and
// locations the purchase form offers. This file seeds the only purchases, so the counts are exact. The reads must leave the database alone.

type Page<T> = { total: number; offset: number; limit: number; has_more: boolean; items: T[] };
type PurchaseRow = {
  id: number;
  seller: string | null;
  sellerUrl: string | null;
  currency: string;
  orderTotal: number | null;
  items: { id: number; quantity: number; unitPrice: number | null; effectivePrice: number | null }[];
};

let pid = 0;
const purchaseIds: number[] = [];

function buy(over: Record<string, unknown>) {
  const made = createPurchase({
    purchasedAt: "2026-08-01",
    seller: "Shop A",
    sellerUrl: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: 1000,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId: pid, variant: null, quantity: 2, unitPrice: 500, shippingShare: null, discountShare: null }],
    ...over,
  } as Parameters<typeof createPurchase>[0]);
  purchaseIds.push(made.purchaseId);
  return made.purchaseId;
}

beforeAll(() => {
  setSetting("language", "en");
  pid = createProfile(profile({ sku: "PR-R1" }));
  buy({ purchasedAt: "2026-08-01", seller: "Shop A", sellerUrl: "https://shop-a.example/", location: "Shelf 1" });
  buy({ purchasedAt: "2026-08-02", seller: "Shop B", location: "Shelf 1" });
  buy({ purchasedAt: "2026-08-03", seller: " shop a ", location: "Shelf 2", orderTotal: 3000 });
});

describe("purchase_list", () => {
  it("lists the purchases newest first, with the lines and the effective price of a spool", async () => {
    const v = await okOf<Page<PurchaseRow>>("purchase_list");
    expect(v).toMatchObject({ total: 3, offset: 0, limit: 50, has_more: false });
    expect(v.items.map((p) => p.id)).toEqual([...purchaseIds].reverse());
    const first = v.items[2]!;
    expect(first).toMatchObject({ seller: "Shop A", sellerUrl: "https://shop-a.example/", currency: "HUF", orderTotal: 1000 });
    expect(first.items).toMatchObject([{ quantity: 2, unitPrice: 500, effectivePrice: 500 }]);
    expect(JSON.stringify(v)).not.toContain("importId");
  });

  it("cuts a window: limit, offset, the total and has_more", async () => {
    const a = await okOf<Page<PurchaseRow>>("purchase_list", { limit: 2 });
    expect(a).toMatchObject({ total: 3, limit: 2, has_more: true });
    expect(a.items).toHaveLength(2);
    const b = await okOf<Page<PurchaseRow>>("purchase_list", { limit: 2, offset: 2 });
    expect(b).toMatchObject({ total: 3, offset: 2, has_more: false });
    expect(b.items.map((p) => p.id)).toEqual([purchaseIds[0]]);
    expect((await okOf<Page<PurchaseRow>>("purchase_list", { offset: 50 })).items).toEqual([]);
  });

  it("refuses a limit out of range and a negative offset", async () => {
    for (const bad of [{ limit: 0 }, { limit: 201 }, { limit: 2.5 }, { offset: -1 }])
      expect(await codeOf("purchase_list", bad)).toBe("invalid_input");
    expect((await okOf<Page<PurchaseRow>>("purchase_list", { limit: 200 })).limit).toBe(200);
  });
});

describe("purchase_get", () => {
  it("returns the header, the lines and the spools of each line", async () => {
    const v = await okOf<{
      id: number;
      seller: string;
      items: { quantity: number; minQuantity: number; touchedCodes: string[]; spools: { code: string; status: string }[] }[];
    }>("purchase_get", { purchase_id: purchaseIds[0] });
    expect(v).toMatchObject({ id: purchaseIds[0], seller: "Shop A" });
    expect(v.items).toHaveLength(1);
    expect(v.items[0]!.spools).toHaveLength(2);
    expect(v.items[0]!.spools.every((s) => s.status === "sealed" && /^\S+$/.test(s.code))).toBe(true);
    // a spool is named by its code only: the keys are exactly code and status (no database id under any name)
    expect(v.items[0]!.spools.map((s) => Object.keys(s).sort())).toEqual([
      ["code", "status"],
      ["code", "status"],
    ]);
    expect(v.items[0]).toMatchObject({ quantity: 2, minQuantity: 1, touchedCodes: [] });
  });

  it("is not_found for an unknown id and invalid_input for a bad one", async () => {
    expect(await codeOf("purchase_get", { purchase_id: 999999 })).toBe("not_found");
    expect(await keyOf("purchase_get", { purchase_id: 999999 })).toBe("stock.error.unknownPurchase");
    for (const bad of [{}, { purchase_id: 0 }, { purchase_id: -3 }, { purchase_id: 1.5 }, { purchase_id: "1" }])
      expect(await codeOf("purchase_get", bad)).toBe("invalid_input");
  });
});

describe("purchase_suggestions", () => {
  it("gives the sellers, spellings joined, each with the shop address of its latest purchase that has one", async () => {
    const v = await okOf<Page<{ value: string; shopUrl: string | null }>>("purchase_suggestions", { kind: "sellers" });
    expect(v.total).toBe(2);
    expect(v.items.map((s) => s.value.trim().toLowerCase())).toEqual(["shop a", "shop b"]);
    expect(v.items[0]!.shopUrl).toBe("https://shop-a.example/");
    expect(v.items[1]!.shopUrl).toBeNull();
  });

  it("gives the locations, most used first, and pages them", async () => {
    const v = await okOf<Page<{ value: string }>>("purchase_suggestions", { kind: "locations" });
    expect(v.items).toEqual([{ value: "Shelf 1" }, { value: "Shelf 2" }]);
    const one = await okOf<Page<{ value: string }>>("purchase_suggestions", { kind: "locations", limit: 1 });
    expect(one).toMatchObject({ total: 2, has_more: true, items: [{ value: "Shelf 1" }] });
  });

  it("refuses a missing or unknown kind and a limit out of range", async () => {
    for (const bad of [{}, { kind: "all" }, { kind: "sellers", limit: 201 }, { kind: "sellers", limit: 0 }])
      expect(await codeOf("purchase_suggestions", bad)).toBe("invalid_input");
  });
});

describe("the purchase reads write nothing", () => {
  it("the database is the same after every read, with the inputs the tests use", async () => {
    const before = dump();
    for (const [name, input] of [
      ["purchase_list", {}],
      ["purchase_list", { limit: 1, offset: 1 }],
      ["purchase_get", { purchase_id: purchaseIds[0] }],
      ["purchase_get", { purchase_id: 999999 }],
      ["purchase_suggestions", { kind: "sellers" }],
      ["purchase_suggestions", { kind: "locations", limit: 1, offset: 1 }],
    ] as const)
      await read(name, input);
    expect(dump()).toBe(before);
    void getDb;
    void schema;
  });
});
