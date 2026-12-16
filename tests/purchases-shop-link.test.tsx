// @vitest-environment jsdom
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import PurchasesPage from "@/app/purchases/page";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The shop address on the Purchases list: a link next to the seller for an http(s) address only, with the host as its text.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", () => ({ deletePurchaseAction: async () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/purchases",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const db = () => getDb();
let profileId = 0;
let n = 0;

/** One purchase of one item; the seller carries the test's own name. */
function buy(seller: string, purchasedAt: string, sellerUrl: string | null): number {
  if (!profileId) profileId = createProfile({ manufacturer: "LstCo", productName: "Lst PLA", materialFamily: "PLA" });
  return createPurchase({
    purchasedAt,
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
    items: [{ profileId, variant: null, quantity: 1, unitPrice: 100, shippingShare: null, discountShare: null }],
  } as Parameters<typeof createPurchase>[0]).purchaseId;
}

/** The article of one seller in the rendered list (the cards carry the seller name in their heading). */
function cardOf(doc: Document, seller: string): HTMLElement {
  const heading = Array.from(doc.querySelectorAll("article h2")).find((h) => h.textContent?.includes(seller));
  if (!heading) throw new Error(`no card for ${seller}`);
  return heading.closest("article") as HTMLElement;
}

/** The rendered list as a document (parsed only: nothing in it runs). */
const render = async (sp: { page?: string; size?: string } = {}): Promise<Document> => {
  const html = await renderPage(PurchasesPage({ searchParams: Promise.resolve(sp) }));
  return new DOMParser().parseFromString(html, "text/html");
};

beforeAll(() => setSetting("language", "en"));

describe("the Purchases list: the shop link", () => {
  it("an https address is a link next to the seller, with the host as its text", async () => {
    const seller = `LstShop ${++n}`;
    buy(seller, "2026-03-01", "https://shop.example/a/b?c=1");
    const doc = await render();
    const a = cardOf(doc, seller).querySelector<HTMLAnchorElement>("h2 a")!;
    expect(a).not.toBeNull();
    expect(a.getAttribute("href")).toBe("https://shop.example/a/b?c=1");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a.textContent).toBe("shop.example");
    expect(a.getAttribute("title")).toBe("https://shop.example/a/b?c=1");
    // no aria-label: the accessible name is the visible host (the title carries the full address), so it never disagrees with the text
    expect(a.hasAttribute("aria-label")).toBe(false);
  });

  it("an http address is a link too", async () => {
    const seller = `LstPlain ${++n}`;
    buy(seller, "2026-03-02", "http://plain.example/");
    const doc = await render();
    expect(cardOf(doc, seller).querySelector<HTMLAnchorElement>("h2 a")!.getAttribute("href")).toBe("http://plain.example/");
  });

  it("a stored address that is not http(s) renders no link (written straight into the database)", async () => {
    const seller = `LstBad ${++n}`;
    const id = buy(seller, "2026-03-03", null);
    db().update(schema.purchases).set({ sellerUrl: "javascript:alert(1)" }).where(eq(schema.purchases.id, id)).run();
    const doc = await render();
    const card = cardOf(doc, seller);
    expect(card.querySelector("h2 a")).toBeNull();
    expect(card.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(card.querySelector("h2")!.textContent).toContain(seller);
  });

  it("no address, no link", async () => {
    const seller = `LstNone ${++n}`;
    buy(seller, "2026-03-04", null);
    const doc = await render();
    expect(cardOf(doc, seller).querySelector("h2 a")).toBeNull();
  });

  it("paging: the link of a purchase on the second page is on the second page", async () => {
    const seller = `LstOld ${++n}`;
    buy(seller, "2019-12-31", "https://old.example/shop");
    for (let i = 0; i < 10; i++) buy(`LstFill ${n}-${i}`, `2026-04-${String(10 + i).padStart(2, "0")}`, null);
    // the oldest purchase of the database is the last one: with a page of ten it is on page two
    const first = await render({ page: "1", size: "10" });
    expect(Array.from(first.querySelectorAll("article h2")).some((h) => h.textContent?.includes(seller))).toBe(false);
    const second = await render({ page: "2", size: "10" });
    expect(cardOf(second, seller).querySelector<HTMLAnchorElement>("h2 a")!.getAttribute("href")).toBe("https://old.example/shop");
  });
});
