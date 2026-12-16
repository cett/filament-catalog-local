import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createPurchaseAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { setSetting } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { applyPurchaseUpdate, createPurchase, planPurchaseUpdate, type PurchaseInput, type PurchaseUpdateInput } from "@/server/stock";
import { profile } from "./helpers";

// The shop address (sellerUrl) of a purchase: the validation through createPurchase and through the form action, and the update
// that has to carry the address (the update writes an explicit field list, so a missing field would silently keep or lose it).
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const db = () => getDb();
let n = 0;
const PID = createProfile(profile({ brand: "UrlFil", manufacturer: "UrlFil", productName: "Url PLA", sku: "URL-PLA-1" }));

function input(sellerUrl: string | null, seller = `UrlShop ${++n}`): PurchaseInput {
  return {
    purchasedAt: "2026-07-01",
    seller,
    sellerUrl,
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
    items: [{ profileId: PID, variant: null, quantity: 1, unitPrice: null, shippingShare: null, discountShare: null }],
  } as PurchaseInput;
}

const countPurchases = () => db().select().from(schema.purchases).all().length;

describe("the shop address: validation through createPurchase", () => {
  const accepted: [string, string | null][] = [
    ["http://a.hu", "http://a.hu"],
    ["https://a.hu/x?y=1", "https://a.hu/x?y=1"],
    ["HTTPS://A.HU", "HTTPS://A.HU"],
    ["  https://a.hu  ", "https://a.hu"],
    ["https://példa.hu", "https://példa.hu"],
    // the same rule as the profile URL fields: these two are pinned as they are today
    ["HTTP://x", "HTTP://x"],
    ["https://user:pw@a.hu", "https://user:pw@a.hu"],
    ["https://a.hu/" + "a".repeat(2048 - 13), "https://a.hu/" + "a".repeat(2048 - 13)],
    ["", null],
    ["   ", null],
  ];
  for (const [given, stored] of accepted) {
    it(`accepts ${JSON.stringify(given.length > 40 ? given.slice(0, 40) + "..." : given)} and stores ${JSON.stringify(stored === null ? null : stored.slice(0, 40))}`, () => {
      const { purchaseId } = createPurchase(input(given));
      const row = db().select().from(schema.purchases).where(eq(schema.purchases.id, purchaseId)).get()!;
      expect(row.sellerUrl).toBe(stored);
    });
  }

  const refused = [
    "ftp://a.hu",
    "javascript:alert(1)",
    "data:text/html,x",
    "mailto:a@b.hu",
    "//a.hu",
    "a.hu",
    "https://a.hu/" + "a".repeat(2048 - 12),
  ];
  for (const given of refused) {
    it(`refuses ${JSON.stringify(given.length > 40 ? given.slice(0, 40) + "..." : given)} and writes nothing`, () => {
      const before = countPurchases();
      expect(() => createPurchase(input(given))).toThrow();
      expect(countPurchases()).toBe(before);
    });
  }

  it("the limit is 2048 characters: 2048 is accepted, 2049 is refused", () => {
    const at = "https://a.hu/" + "a".repeat(2048 - 13);
    expect(at.length).toBe(2048);
    expect(() => createPurchase(input(at))).not.toThrow();
    const before = countPurchases();
    expect(() => createPurchase(input(at + "a"))).toThrow();
    expect(countPurchases()).toBe(before);
  });
});

describe("the shop address: the form action", () => {
  const item = JSON.stringify([{ profileId: PID, variant: "", quantity: "1", unitPrice: "100", shippingShare: "", discountShare: "" }]);
  const form = (sellerUrl: string, seller: string) => {
    const fd = new FormData();
    fd.append("seller", seller);
    fd.append("sellerUrl", sellerUrl);
    fd.append("items", item);
    return fd;
  };

  it("writes a valid address the form submitted", async () => {
    const seller = `ActUrl ${++n}`;
    await expect(createPurchaseAction({ errors: [] }, form("https://act.example/shop", seller))).rejects.toThrow(
      /^REDIRECT:\/purchases\?ok=/,
    );
    const row = db().select().from(schema.purchases).where(eq(schema.purchases.seller, seller)).get()!;
    expect(row.sellerUrl).toBe("https://act.example/shop");
  });

  for (const bad of ["javascript:alert(1)", "ftp://a.hu", "a.hu"]) {
    it(`refuses ${bad}: the error names the field, nothing is written, the typed values stay in the form`, async () => {
      const seller = `ActBad ${++n}`;
      const before = countPurchases();
      const state = await createPurchaseAction({ errors: [] }, form(bad, seller));
      expect(state.errors.join(" ")).toContain("Shop URL");
      expect(state.values?.sellerUrl).toBe(bad);
      expect(state.values?.seller).toBe(seller);
      expect(countPurchases()).toBe(before);
    });
  }

  it("an address of 2049 characters: the error names the field and the limit, nothing is written", async () => {
    const seller = `ActLong ${++n}`;
    const tooLong = "https://a.hu/" + "a".repeat(2048 - 12);
    expect(tooLong.length).toBe(2049);
    const before = countPurchases();
    const state = await createPurchaseAction({ errors: [] }, form(tooLong, seller));
    expect(state.errors).toEqual(["Shop URL: at most 2048"]);
    expect(state.values?.sellerUrl).toBe(tooLong);
    expect(countPurchases()).toBe(before);
  });
});

describe("the shop address: the purchase update", () => {
  /** The update input the edit form sends for the stored purchase: every header field as stored, the items as stored. */
  function inputOf(id: number, over: Partial<Record<string, unknown>> = {}): PurchaseUpdateInput {
    const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, id)).get()!;
    const items = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, id)).all();
    return {
      purchasedAt: p.purchasedAt,
      seller: p.seller,
      sellerUrl: p.sellerUrl,
      orderReference: p.orderReference,
      currency: p.currency,
      shippingTotal: p.shippingTotal,
      discountTotal: p.discountTotal,
      orderTotal: p.orderTotal,
      sourceKind: p.sourceKind,
      sourceReference: p.sourceReference,
      notes: p.notes,
      receivedAt: null,
      location: null,
      items: items.map((i) => ({
        id: i.id,
        profileId: i.profileId,
        variant: i.variant,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        shippingShare: i.shippingShare,
        discountShare: i.discountShare,
      })),
      ...over,
    } as PurchaseUpdateInput;
  }
  const stored = (id: number) => db().select().from(schema.purchases).where(eq(schema.purchases.id, id)).get()!.sellerUrl;
  const apply = (id: number, inp: PurchaseUpdateInput) => applyPurchaseUpdate(id, inp, planPurchaseUpdate(id, inp).fingerprint);

  it("an update that does not touch the address keeps it, and the plan has no address row", () => {
    const { purchaseId } = createPurchase(input("https://keep.example/x"));
    const inp = inputOf(purchaseId, { notes: "changed only the note" });
    const plan = planPurchaseUpdate(purchaseId, inp);
    expect(plan.header.map((h) => h.field)).toEqual(["notes"]);
    apply(purchaseId, inp);
    expect(stored(purchaseId)).toBe("https://keep.example/x");
  });

  it("changing the address writes it, and the plan lists a sellerUrl row", () => {
    const { purchaseId } = createPurchase(input("https://before.example/"));
    const inp = inputOf(purchaseId, { sellerUrl: "https://after.example/" });
    const plan = planPurchaseUpdate(purchaseId, inp);
    expect(plan.header).toEqual([{ field: "sellerUrl", before: "https://before.example/", after: "https://after.example/" }]);
    apply(purchaseId, inp);
    expect(stored(purchaseId)).toBe("https://after.example/");
  });

  it("clearing the address writes null", () => {
    const { purchaseId } = createPurchase(input("https://clear.example/"));
    const inp = inputOf(purchaseId, { sellerUrl: "" });
    apply(purchaseId, inp);
    expect(stored(purchaseId)).toBeNull();
  });

  it("an update of a purchase with no address does not invent one", () => {
    const { purchaseId } = createPurchase(input(null));
    const inp = inputOf(purchaseId, { notes: "no url here" });
    expect(planPurchaseUpdate(purchaseId, inp).header.map((h) => h.field)).toEqual(["notes"]);
    apply(purchaseId, inp);
    expect(stored(purchaseId)).toBeNull();
  });
});
