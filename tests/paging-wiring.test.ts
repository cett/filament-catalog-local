import { beforeAll, describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import DataPage from "@/app/data/page";
import PrintsPage from "@/app/prints/page";
import PurchasesPage from "@/app/purchases/page";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, createPurchase } from "@/server/stock";
import { setSetting } from "@/server/settings";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The paging of each list, wired into its page: the rows and the range a page shows, the size kept by the links and the
// filter forms, and the bar that is not shown with one page. One shared dataset: 30 filaments, 36 spools, 25 purchases,
// 12 prints. Each assertion reads the rendered page, not the paging function.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/catalog",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const noEvent = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

beforeAll(() => {
  setSetting("language", "en");
  const profileIds: number[] = [];
  for (let i = 1; i <= 30; i++) {
    const n = String(i).padStart(2, "0");
    profileIds.push(createProfile(profile({ sku: `WP-${n}`, productName: `Wire Product ${n}`, colorName: "Same" })));
  }
  // 12 filaments with three sealed spools each: 36 spools
  for (const pid of profileIds.slice(0, 12)) {
    for (let s = 0; s < 3; s++) {
      addSpool(pid, { status: "sealed", initialWeightG: 1000, remainingG: 1000, remainingOrigin: "measured" } as Parameters<
        typeof addSpool
      >[1]);
    }
  }
  // 25 purchases, one a day in 2098, so the newest first is the day number in reverse
  for (let d = 1; d <= 25; d++) {
    createPurchase({
      purchasedAt: `2098-03-${String(d).padStart(2, "0")}`,
      seller: `WireShop ${String(d).padStart(2, "0")}`,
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
      items: [{ profileId: profileIds[0], variant: null, quantity: 1, unitPrice: 5000, shippingShare: null, discountShare: null }],
    });
  }
  // 12 prints on one spool
  const printSpool = addSpool(profileIds[12], {
    status: "sealed",
    initialWeightG: 1000,
    remainingG: 1000,
    remainingOrigin: "measured",
  } as Parameters<typeof addSpool>[1]);
  for (let p = 1; p <= 12; p++) {
    addSpoolEvent(printSpool.id, {
      ...noEvent,
      type: "print_use",
      at: "2026-08-01",
      usedG: "5",
      note: `Wire Print ${String(p).padStart(2, "0")}`,
      printFailed: false,
    } as never);
  }
});

const cat = (sp: Record<string, string>) => renderPage(CatalogPage({ searchParams: Promise.resolve(sp) }));
const prints = (sp: Record<string, string>) => renderPage(PrintsPage({ searchParams: Promise.resolve(sp) }));
const purchases = (sp: Record<string, string>) => renderPage(PurchasesPage({ searchParams: Promise.resolve(sp) }));
const data = (sp: Record<string, string>) => renderPage(DataPage({ searchParams: Promise.resolve(sp) }));

/** The href of every link on a page, with the HTML entities decoded. */
function hrefsOf(html: string): string[] {
  return [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

/** The number of rows of the first table body of a page. */
function bodyRows(html: string): number {
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
  return body ? (body[1].match(/<tr[ >]/g) ?? []).length : 0;
}

const distinctNames = (html: string, prefix: string) => new Set(html.match(new RegExp(`${prefix} \\d\\d`, "g")) ?? []).size;

describe("the catalogue wiring: the rows of each view, the spools total and return link, the size in the filter forms", () => {
  it("the cards show 25 filaments by default, and three pages of 10 give the 30 filaments once each", async () => {
    expect(distinctNames(await cat({}), "Wire Product")).toBe(25);
    // the order of the default sort is not fixed by the names here (the purchases touched some filaments), so the pages are
    // compared with each other: each holds ten filaments, and no filament is on two pages
    const pages = [1, 2, 3].map(async (page) => new Set((await cat({ size: "10", page: String(page) })).match(/Wire Product \d\d/g) ?? []));
    const [first, second, third] = await Promise.all(pages);
    expect(first.size).toBe(10);
    expect(second.size).toBe(10);
    expect(third.size).toBe(10);
    const union = new Set([...first, ...second, ...third]);
    expect(union.size).toBe(30);
  });

  it("the table shows 25 rows by default", async () => {
    expect(bodyRows(await cat({ view: "table" }))).toBe(25);
  });

  it("the spools view counts the spools and shows one page of them", async () => {
    const h = await cat({ view: "spools", size: "10", page: "2" });
    // 36 spools of the filaments, one for the print spool, and one for each of the 25 purchases
    expect(h.match(/\d+-\d+ \/ \d+/g)).toEqual(["11-20 / 62"]);
    expect(bodyRows(h)).toBe(10);
  });

  it("the spools return link carries the page and the size", async () => {
    const h = await cat({ view: "spools", size: "10", page: "3" });
    const returnTo = (h.match(/name="returnTo" value="([^"]*)"/)?.[1] ?? "").replace(/&amp;/g, "&");
    expect(returnTo).toContain("size=10");
    expect(returnTo).toContain("page=3");
  });

  it("the filter form carries a non-default size as a hidden field, and the default is left out", async () => {
    expect(await cat({ size: "10" })).toMatch(/<input type="hidden" name="size" value="10"/);
    expect(await cat({})).not.toMatch(/name="size"/);
  });

  it("the clear link of a filtered catalogue keeps the size", async () => {
    expect(hrefsOf(await cat({ q: "Wire", size: "10" }))).toContain("/catalog?view=cards&size=10");
  });

  it("a list of one page has no bar that says Page 1 of 1", async () => {
    const h = await cat({ size: "50" });
    expect(h).toContain("1-30 / 30");
    expect(h).not.toContain("Page 1 of 1");
  });
});

describe("the purchases and prints wiring: the second page of purchases and the size in the links and forms", () => {
  it("the second page of size 10 holds purchases 15 down to 06, and its links keep the size", async () => {
    const h = await purchases({ size: "10", page: "2" });
    expect(h).toContain("11-20 / 25");
    expect(h).toContain("WireShop 15");
    expect(h).toContain("WireShop 06");
    expect(h).not.toContain("WireShop 16");
    expect(h).not.toContain("WireShop 05");
    expect(hrefsOf(h)).toContain("/purchases?size=10&page=3");
  });

  it("the prints filter form carries a non-default size, and the default is left out", async () => {
    expect(await prints({ size: "10" })).toMatch(/<input type="hidden" name="size" value="10"/);
    expect(await prints({})).not.toMatch(/name="size"/);
  });

  it("the clear link of a filtered print list keeps the size", async () => {
    expect(hrefsOf(await prints({ q: "Wire", size: "10" }))).toContain("/prints?size=10");
  });

  it("the print list's next link keeps the size", async () => {
    expect(hrefsOf(await prints({ size: "10" }))).toContain("/prints?size=10&page=2");
  });
});

describe("the change log wiring: its links keep the size and land on the log", () => {
  it("the page links of the change log keep the size and point at the log", async () => {
    const h = await data({ size: "10", page: "2" });
    // the pager's links carry a query; the anchor on its own (/data#data-audit) is not a pager link
    // the previous and the next page keep the size of the list; the size switch links show their own size on purpose
    const hrefs = hrefsOf(h);
    expect(hrefs).toContain("/data?size=10#data-audit");
    expect(hrefs).toContain("/data?size=10&page=3#data-audit");
  });
});
