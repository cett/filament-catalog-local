import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyPurchaseUpdateAction, createPurchaseAction, previewPurchaseUpdateAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase, updateSpool } from "@/server/stock";
import { getSystemCurrency } from "@/server/system-currency";
import { profile } from "./helpers";

// The two actions of a purchase edit: the preview writes nothing and hands the plan back, the apply writes only the plan the user
// confirmed. Every cell seeds its own purchase, because all cells of this file share one database.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const t = tFor("en");
beforeAll(() => setSetting("language", "en"));

let n = 0;
const db = () => getDb();
const fresh = (netWeightG = 1000) => {
  const b = `EditAct${++n}`;
  return createProfile(profile({ brand: b, manufacturer: b, productName: `Edit ${n}`, sku: `${b}-SKU`, netWeightG }));
};

/** A stored purchase from a web source (so a form that wrongly rewrites the source is caught) with one item of `qty` spools. */
function seed(qty: number) {
  const profileId = fresh();
  const made = createPurchase({
    purchasedAt: "2026-12-01",
    seller: `Shop${++n}`,
    orderReference: `ORD-${n}`,
    currency: "HUF",
    shippingTotal: 600,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "web",
    sourceReference: `https://shop.invalid/${n}`,
    notes: null,
    receivedAt: "2026-12-02",
    location: "Shelf A",
    items: [{ profileId, variant: null, quantity: qty, unitPrice: 5000, shippingShare: null, discountShare: 40 }],
  });
  return { profileId, qty, purchaseId: made.purchaseId, itemId: made.purchaseItemIds[0], spoolIds: made.spoolIds };
}

interface FormItem {
  id: string;
  profileId: string;
  variant: string;
  quantity: string;
  unitPrice: string;
  shippingShare: string;
  discountShare: string;
}
/** The form the editor posts for a stored purchase; `tweak` is what the user changed. */
function formOf(m: ReturnType<typeof seed>, tweak: (f: Record<string, string>, items: FormItem[]) => void = () => {}): FormData {
  const f: Record<string, string> = {
    id: String(m.purchaseId),
    purchasedAt: "2026-12-01",
    seller: storedPurchase(m.purchaseId).seller ?? "",
    orderReference: storedPurchase(m.purchaseId).orderReference ?? "",
    currency: "HUF",
    shippingTotal: "600",
    discountTotal: "",
    orderTotal: "",
    notes: "",
    receivedAt: "2026-12-09",
    location: "Shelf B",
  };
  const items: FormItem[] = [
    {
      id: String(m.itemId),
      profileId: String(m.profileId),
      variant: "",
      quantity: String(m.qty),
      unitPrice: "5000",
      shippingShare: "",
      discountShare: "40",
    },
  ];
  tweak(f, items);
  const fd = new FormData();
  for (const [k, v] of Object.entries(f)) fd.append(k, v);
  fd.append("items", JSON.stringify(items));
  return fd;
}
const storedPurchase = (id: number) => db().select().from(schema.purchases).where(eq(schema.purchases.id, id)).get()!;
const spoolsOfItem = (itemId: number) => db().select().from(schema.spools).where(eq(schema.spools.purchaseItemId, itemId)).all();
const redirectOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  throw new Error("expected a redirect");
};

describe("previewPurchaseUpdateAction", () => {
  it("returns the plan and the exact input, and writes nothing", async () => {
    const m = seed(3);
    const before = JSON.stringify([storedPurchase(m.purchaseId), spoolsOfItem(m.itemId)]);
    const auditBefore = db().select().from(schema.auditEvents).all().length;
    const state = await previewPurchaseUpdateAction(
      { errors: [] },
      formOf(m, (f, items) => {
        f.seller = "Renamed";
        items[0].quantity = "5";
      }),
    );
    expect(state.errors).toEqual([]);
    expect(state.review?.plan.header.map((h) => h.field)).toEqual(["seller"]);
    expect(state.review?.plan.spoolsToCreate).toEqual([{ index: 0, itemId: m.itemId, profileId: m.profileId, count: 2 }]);
    expect(state.review?.plan.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // the input comes back as the text the apply step will post
    expect(JSON.parse(state.review!.input).items[0].id).toBe(String(m.itemId));
    // nothing was written: the purchase, the spools and the audit trail are as they were
    expect(JSON.stringify([storedPurchase(m.purchaseId), spoolsOfItem(m.itemId)])).toBe(before);
    expect(db().select().from(schema.auditEvents).all()).toHaveLength(auditBefore);
  });

  it("keeps the stored source of the purchase (the form has no field for it) and the stored discount share", async () => {
    const m = seed(2);
    const state = await previewPurchaseUpdateAction(
      { errors: [] },
      formOf(m, (f) => (f.seller = "Renamed")),
    );
    const input = JSON.parse(state.review!.input);
    expect(input.sourceKind).toBe("web");
    expect(input.sourceReference).toBe(storedPurchase(m.purchaseId).sourceReference);
    // an unchanged item must not show up as changed: its discount share of 40 came back through the form
    expect(state.review?.plan.items).toEqual([]);
    expect(state.review?.plan.header.map((h) => h.field)).toEqual(["seller"]);
  });

  it("an item that carries its stored id is a change of that item, not a new one", async () => {
    const m = seed(2);
    const state = await previewPurchaseUpdateAction(
      { errors: [] },
      formOf(m, (_f, items) => (items[0].unitPrice = "6000")),
    );
    expect(state.review?.plan.items.map((i) => i.kind)).toEqual(["changed"]);
    expect(state.review?.plan.spoolsToCreate).toEqual([]);
    expect(state.review?.plan.spoolsToDelete).toEqual([]);
  });

  it("an item without an id is a new item with its own spools", async () => {
    const m = seed(1);
    const state = await previewPurchaseUpdateAction(
      { errors: [] },
      formOf(m, (_f, items) => items.push({ ...items[0], id: "", quantity: "2" })),
    );
    expect(state.review?.plan.items.map((i) => i.kind)).toEqual(["added"]);
    expect(state.review?.plan.spoolsToCreate).toEqual([{ index: 1, itemId: null, profileId: m.profileId, count: 2 }]);
  });

  it("a closed change (reducing below the spools in use) is an error with the typed values, not a summary", async () => {
    const m = seed(3);
    updateSpool(m.spoolIds[0], { status: "open", remainingG: 400, remainingOrigin: "measured" } as never);
    updateSpool(m.spoolIds[1], { status: "open", remainingG: 300, remainingOrigin: "measured" } as never);
    const fd = formOf(m, (_f, items) => (items[0].quantity = "1"));
    const state = await previewPurchaseUpdateAction({ errors: [] }, fd);
    expect(state.review).toBeUndefined();
    expect(state.errors).toEqual([t("stock.error.updateBlocked")]);
    expect(state.values?.seller).toBe(storedPurchase(m.purchaseId).seller);
  });

  it("an unknown purchase id, a missing id and broken items are errors, never a summary", async () => {
    const m = seed(1);
    const unknown = formOf(m, (f) => (f.id = "999999"));
    expect((await previewPurchaseUpdateAction({ errors: [] }, unknown)).errors).toEqual([t("stock.error.unknownPurchase", { id: 999999 })]);
    const noId = formOf(m, (f) => delete f.id);
    expect((await previewPurchaseUpdateAction({ errors: [] }, noId)).errors).toEqual([t("error.invalidId")]);
    const broken = formOf(m);
    broken.set("items", "not json");
    const state = await previewPurchaseUpdateAction({ errors: [] }, broken);
    expect(state.review).toBeUndefined();
    expect(state.errors.length).toBeGreaterThan(0);
    expect(state.values?.items).toBe("not json");
  });

  it("an item of another purchase is refused", async () => {
    const m = seed(1);
    const other = seed(1);
    const state = await previewPurchaseUpdateAction(
      { errors: [] },
      formOf(m, (_f, items) => (items[0].id = String(other.itemId))),
    );
    expect(state.review).toBeUndefined();
    expect(state.errors).toEqual([t("stock.error.unknownItem", { id: other.itemId })]);
  });

  it("the create action still ignores an item id", async () => {
    const profileId = fresh();
    const fd = new FormData();
    fd.append("seller", "NoIdShop");
    fd.append("currency", "HUF");
    fd.append(
      "items",
      JSON.stringify([{ id: "77", profileId, variant: "", quantity: "1", unitPrice: "100", shippingShare: "", discountShare: "" }]),
    );
    const to = await redirectOf(createPurchaseAction({ errors: [] }, fd));
    expect(to.startsWith("/purchases?ok=")).toBe(true);
    const row = db().select().from(schema.purchases).where(eq(schema.purchases.seller, "NoIdShop")).get()!;
    expect(row.sourceKind).toBe("manual");
  });

  it("the create action writes the system currency: a submitted currency is not read", async () => {
    const profileId = fresh();
    const fd = new FormData();
    fd.append("seller", "CurrencyFormShop");
    fd.append("currency", "GBP"); // a value the form never shows: the row must not take it
    fd.append("items", JSON.stringify([{ profileId, variant: "", quantity: "1", unitPrice: "100", shippingShare: "", discountShare: "" }]));
    const to = await redirectOf(createPurchaseAction({ errors: [] }, fd));
    expect(to.startsWith("/purchases?ok=")).toBe(true);
    const row = db().select().from(schema.purchases).where(eq(schema.purchases.seller, "CurrencyFormShop")).get()!;
    expect(row.currency).toBe(getSystemCurrency());
  });
});

describe("applyPurchaseUpdateAction", () => {
  const confirmed = async (m: ReturnType<typeof seed>, tweak: Parameters<typeof formOf>[1]) => {
    const { review } = await previewPurchaseUpdateAction({ errors: [] }, formOf(m, tweak));
    const fd = new FormData();
    fd.append("id", String(m.purchaseId));
    fd.append("input", review!.input);
    fd.append("fingerprint", review!.plan.fingerprint);
    return fd;
  };

  it("writes the confirmed plan, keeps the source and redirects to the purchases list with the success message", async () => {
    const m = seed(3);
    const fd = await confirmed(m, (f, items) => {
      f.seller = "Renamed";
      items[0].quantity = "1";
    });
    const to = await redirectOf(applyPurchaseUpdateAction({ errors: [] }, fd));
    expect(to).toBe(`/purchases?ok=${encodeURIComponent(t("purchase.updated"))}`);
    const row = storedPurchase(m.purchaseId);
    expect(row.seller).toBe("Renamed");
    expect(row.sourceKind).toBe("web");
    expect(spoolsOfItem(m.itemId)).toHaveLength(1);
  });

  it("new spools get the received date and the location of the form; the old ones keep theirs", async () => {
    const m = seed(1);
    const fd = await confirmed(m, (_f, items) => (items[0].quantity = "2"));
    await redirectOf(applyPurchaseUpdateAction({ errors: [] }, fd));
    const spools = spoolsOfItem(m.itemId).sort((a, b) => a.id - b.id);
    expect(spools.map((s) => [s.receivedAt, s.location])).toEqual([
      ["2026-12-02", "Shelf A"],
      ["2026-12-09", "Shelf B"],
    ]);
  });

  it("a spool opened after the summary changes what would be deleted: the apply stops, nothing is written, a fresh summary comes back", async () => {
    const m = seed(3);
    const fd = await confirmed(m, (_f, items) => (items[0].quantity = "1"));
    const stale = fd.get("fingerprint");
    // another tab starts the newest spool: the two newest UNTOUCHED ones are different spools now
    updateSpool(m.spoolIds[2], { status: "open", remainingG: 400, remainingOrigin: "measured" } as never);
    const state = await applyPurchaseUpdateAction({ errors: [] }, fd);
    expect(state.errors).toEqual([t("stock.error.planChanged")]);
    expect(spoolsOfItem(m.itemId)).toHaveLength(3);
    // the summary is rebuilt from the current state: a new fingerprint, and the opened spool is not among the deleted ones
    expect(state.review?.plan.fingerprint).not.toBe(stale);
    expect(state.review?.plan.blocked).toEqual([]);
    expect(state.review?.plan.spoolsToDelete.map((d) => d.id).sort()).toEqual([m.spoolIds[0], m.spoolIds[1]].sort());
    expect(state.review?.input).toBe(fd.get("input"));
  });

  it("when the situation turned into a closed one, the message says so and the fresh summary carries the block", async () => {
    const m = seed(3);
    const fd = await confirmed(m, (_f, items) => (items[0].quantity = "1"));
    // another tab starts two spools: only one untouched spool is left, the reduction by two is closed now
    updateSpool(m.spoolIds[1], { status: "open", remainingG: 300, remainingOrigin: "measured" } as never);
    updateSpool(m.spoolIds[2], { status: "open", remainingG: 400, remainingOrigin: "measured" } as never);
    const state = await applyPurchaseUpdateAction({ errors: [] }, fd);
    expect(state.errors).toEqual([t("stock.error.updateBlocked")]);
    expect(spoolsOfItem(m.itemId)).toHaveLength(3);
    expect(state.review?.plan.blocked.map((b) => b.reason)).toEqual(["quantity"]);
  });

  it("a wrong fingerprint is refused and writes nothing", async () => {
    const m = seed(2);
    const fd = await confirmed(m, (f) => (f.seller = "Renamed"));
    fd.set("fingerprint", "0".repeat(64));
    const state = await applyPurchaseUpdateAction({ errors: [] }, fd);
    expect(state.errors).toEqual([t("stock.error.planChanged")]);
    expect(storedPurchase(m.purchaseId).seller).not.toBe("Renamed");
  });

  it("a broken input text or a missing id is an error, never a write", async () => {
    const m = seed(1);
    const fd = await confirmed(m, (f) => (f.seller = "Renamed"));
    const broken = new FormData();
    broken.append("id", String(m.purchaseId));
    broken.append("input", "{");
    broken.append("fingerprint", String(fd.get("fingerprint")));
    const state = await applyPurchaseUpdateAction({ errors: [] }, broken);
    expect(state.errors.length).toBeGreaterThan(0);
    expect(state.review).toBeUndefined();
    fd.delete("id");
    expect((await applyPurchaseUpdateAction({ errors: [] }, fd)).errors).toEqual([t("error.invalidId")]);
    expect(storedPurchase(m.purchaseId).seller).not.toBe("Renamed");
  });
});
