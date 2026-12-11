import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import EditPurchasePage, { generateMetadata } from "@/app/purchases/[id]/edit/page";
import { getDb, schema } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase, loadPurchaseEdit, updateSpool } from "@/server/stock";
import { profile } from "./helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The edit page and the facts it shows: what the spools behind an item close (product change, removal, the lowest quantity) and
// which fields only exist while new spools will be created. Every cell seeds its own purchase.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const t = tFor("en");
beforeAll(() => setSetting("language", "en"));

let n = 0;
function seed(qty: number, seller = `EditShop${++n}`) {
  const b = `EditPg${++n}`;
  const profileId = createProfile(profile({ brand: b, manufacturer: b, productName: `Page ${n}`, sku: `${b}-SKU` }));
  const made = createPurchase({
    purchasedAt: "2026-12-01",
    seller,
    orderReference: `PG-${n}`,
    currency: "EUR",
    shippingTotal: 5,
    discountTotal: null,
    orderTotal: null,
    sourceReference: null,
    notes: "a note",
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: "matte", quantity: qty, unitPrice: 20, shippingShare: null, discountShare: null }],
  });
  return { seller, profileId, ...made, itemId: made.purchaseItemIds[0] };
}
const render = async (id: string) =>
  renderPage(<I18nProvider locale="en">{await EditPurchasePage({ params: Promise.resolve({ id }) })}</I18nProvider>);
/** A second item under the purchase, with one sealed spool of its own that nobody touched. */
function addUntouchedItem(purchaseId: number) {
  const b = `EditPg${++n}`;
  const other = createProfile(profile({ brand: b, manufacturer: b, productName: `Other ${n}`, sku: `${b}-SKU` }));
  const row = getDb()
    .insert(schema.purchaseItems)
    .values({ purchaseId, profileId: other, variant: null, quantity: 1, unitPrice: 9, shippingShare: null, discountShare: null })
    .returning({ id: schema.purchaseItems.id })
    .get();
  getDb()
    .insert(schema.spools)
    .values({ profileId: other, purchaseItemId: row.id, code: `ZZ-${n}`, status: "sealed" } as never)
    .run();
}
/** The opening tags of one element kind, in page order. */
const tagsOf = (html: string, tag: string) => html.match(new RegExp(`<${tag}\\b[^>]*>`, "g")) ?? [];
const start = (spoolId: number) => updateSpool(spoolId, { status: "open", remainingG: 400, remainingOrigin: "measured" } as never);

describe("loadPurchaseEdit", () => {
  it("an unknown purchase is null", () => {
    expect(loadPurchaseEdit(999999)).toBeNull();
  });

  it("untouched spools close nothing: no codes, the quantity can go down to 1", () => {
    const m = seed(3);
    const view = loadPurchaseEdit(m.purchaseId)!;
    expect(view.purchase.id).toBe(m.purchaseId);
    expect(view.items).toHaveLength(1);
    expect(view.items[0].touchedCodes).toEqual([]);
    expect(view.items[0].minQuantity).toBe(1);
  });

  it("every way a spool becomes touched is listed with its code, and the lowest quantity is the number of touched spools", () => {
    const m = seed(5);
    start(m.spoolIds[0]); // in use
    // only an event, nothing else on the spool row
    getDb().insert(schema.spoolEvents).values({ spoolId: m.spoolIds[1], type: "note", at: "2026-12-03", note: "looked at it" }).run();
    getDb().update(schema.spools).set({ notes: "mine" }).where(eq(schema.spools.id, m.spoolIds[2])).run(); // only an own note
    const item = loadPurchaseEdit(m.purchaseId)!.items[0];
    expect(item.touchedCodes).toEqual(m.spoolCodes.slice(0, 3));
    expect(item.minQuantity).toBe(3);
  });

  it("all spools touched: the quantity cannot go below the stored one", () => {
    const m = seed(2);
    m.spoolIds.forEach(start);
    expect(loadPurchaseEdit(m.purchaseId)!.items[0].minQuantity).toBe(2);
  });
});

describe("the edit page", () => {
  it("has a title", async () => {
    expect((await generateMetadata()).title).toBe(t("purchases.edit.title"));
  });

  it("an id that is not a stored purchase is a not-found page", async () => {
    for (const id of ["999999", "abc", "-1", "1e3", "1.5", ""]) await expect(render(id)).rejects.toThrow("NOT_FOUND");
  });

  it("is prefilled: the header, the item with its stored id, the id of the purchase and the review button", async () => {
    const m = seed(2, "Prefill Shop");
    const html = await render(String(m.purchaseId));
    expect(html).toContain(`name="id" value="${m.purchaseId}"`);
    expect(html).toContain('value="Prefill Shop"');
    expect(html).toContain('value="2026-12-01"');
    expect(html).toContain('value="EUR"');
    expect(html).toContain('value="5"'); // the shipping total
    expect(html).toContain('value="a note"');
    // the item the form will post back: the stored row id, the product, the variant, the quantity and the price
    const items = /name="items" value="([^"]*)"/.exec(html)![1].replaceAll("&quot;", '"');
    expect(JSON.parse(items)).toEqual([
      {
        id: String(m.itemId),
        profileId: String(m.profileId),
        variant: "matte",
        quantity: "2",
        unitPrice: "20",
        shippingShare: "",
        discountShare: "",
      },
    ]);
    expect(html).toContain(t("purchase.edit.toReview"));
    expect(html).not.toContain(t("purchase.form.submit"));
  });

  it("untouched spools: no closing reasons, no disabled product, and no received date or location (no new spools yet)", async () => {
    const m = seed(2);
    addUntouchedItem(m.purchaseId);
    const html = await render(String(m.purchaseId));
    expect(html).not.toContain("purchase-item-locks");
    // with two items nothing is closed: both products can be changed and both items removed
    expect(tagsOf(html, "select").filter((s) => s.includes("disabled"))).toEqual([]);
    expect(tagsOf(html, "button").filter((s) => s.includes('aria-label="Delete item') && s.includes("disabled"))).toEqual([]);
    expect(html).not.toContain('name="receivedAt"');
    expect(html).not.toContain('name="location"');
  });

  it("touched spools: the reasons name the codes and the lowest quantity, the product and the removal are closed", async () => {
    const m = seed(3);
    // a second, untouched item: with one item the removal button is disabled anyway, which would prove nothing
    addUntouchedItem(m.purchaseId);
    start(m.spoolIds[0]);
    start(m.spoolIds[1]);
    const codes = m.spoolCodes.slice(0, 2).join(", ");
    const html = await render(String(m.purchaseId));
    expect(html).toContain("purchase-item-locks");
    expect(html).toContain(t("purchase.edit.lock.product", { count: 2, codes }));
    expect(html).toContain(t("purchase.edit.lock.remove", { count: 2, codes }));
    expect(html).toContain(t("purchase.edit.lock.quantity", { min: 2, count: 2 }));
    expect(html).toContain('min="2"');
    // the product select and the removal of the touched item (the first) are closed; the untouched item (the second) stays open
    const selects = tagsOf(html, "select");
    expect(selects).toHaveLength(2);
    expect(selects.map((s) => s.includes("disabled"))).toEqual([true, false]);
    const removals = tagsOf(html, "button").filter((s) => s.includes('aria-label="Delete item'));
    expect(removals.map((s) => s.includes("disabled"))).toEqual([true, false]);
  });

  it("the closing reasons belong to the item whose spools are touched, not to the others", async () => {
    const m = seed(2);
    addUntouchedItem(m.purchaseId);
    start(m.spoolIds[0]);
    const view = loadPurchaseEdit(m.purchaseId)!;
    expect(view.items.map((i) => i.touchedCodes)).toEqual([[m.spoolCodes[0]], []]);
    const html = await render(String(m.purchaseId));
    expect(html.match(/purchase-item-locks/g)).toHaveLength(1);
  });
});
