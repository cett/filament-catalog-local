import { beforeAll, describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { tFor } from "@/i18n/core";
import { loadDemo } from "@/server/demo";
import { setSetting } from "@/server/settings";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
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

const t = tFor("en");
const page = (sp: Record<string, string> = {}) => renderPage(CatalogPage({ searchParams: Promise.resolve(sp) }));
// the table column header; the same word is also a sort option in the filter bar, so the header cell is matched
const nozzleHeader = `<th>${t("catalog.col.nozzle")}</th>`;
const rowsOf = (html: string) => (html.match(/<tr[ >]/g) ?? []).length;

describe("the catalog with an empty database", () => {
  it("shows the first-start panel instead of an empty table", async () => {
    setSetting("language", "en");
    const html = await page();
    expect(html).toContain(t("catalog.empty.none"));
    expect(html).not.toContain(nozzleHeader);
  });
});

describe("the catalog with the demo data", () => {
  beforeAll(() => {
    setSetting("language", "en");
    loadDemo();
  });

  it("lists every demo filament as a card by default", async () => {
    const html = await page();
    expect(html).toContain("DEMO PLA Basic");
    expect(html).toContain("DEMO PETG");
    expect(html).toContain("DEMO TPU 95A");
    expect(html).not.toContain(nozzleHeader);
  });

  it("the table view has the column headers and still lists the filaments", async () => {
    const html = await page({ view: "table" });
    expect(html).toContain(nozzleHeader);
    expect(html).toContain(`<th>${t("catalog.col.bed")}</th>`);
    expect(html).toContain("DEMO ASA");
  });

  it("the spools view lists the spools with their codes and remaining weight", async () => {
    const html = await page({ view: "spools" });
    expect(html).toContain(`<th>${t("catalog.spools.code")}</th>`);
    expect(html).toContain(`<th>${t("catalog.spools.remaining")}</th>`);
  });

  it("an unknown view falls back to the cards", async () => {
    const html = await page({ view: "bogus" });
    expect(html).not.toContain(nozzleHeader);
    expect(html).toContain("DEMO PLA Basic");
  });

  it("the search narrows the list to the matching filaments", async () => {
    const html = await page({ q: "PETG" });
    expect(html).toContain("DEMO PETG");
    expect(html).not.toContain("DEMO ASA");
    expect(html).not.toContain("DEMO TPU 95A");
  });

  it("a search that matches nothing shows the empty result message", async () => {
    const html = await page({ q: "no-such-filament-zzz" });
    expect(html).toContain(t("catalog.empty.title"));
    expect(html).not.toContain("DEMO PETG");
  });

  it("the status filter keeps only the spools in that state: fewer spool rows than without it", async () => {
    const all = rowsOf(await page({ view: "spools" }));
    const sealed = rowsOf(await page({ view: "spools", status: "sealed" }));
    expect(sealed).toBeGreaterThan(1);
    expect(sealed).toBeLessThan(all);
  });

  // Known product bug, issue #7: the catalog page passes ok="" when the query has no ok parameter, and
  // Flash renders `err ?? ok`; the empty string is not nullish, so the success message is hidden. Change to a plain
  // it() once the page or Flash is fixed.
  it.fails("a success message in the query is shown as a status (KNOWN BUG: an empty err hides ok)", async () => {
    const html = await page({ ok: "Saved the profile" });
    expect(html).toContain('role="status"');
    expect(html).toContain("Saved the profile");
  });

  it("an error message in the query is shown as an alert", async () => {
    const html = await page({ err: "Something failed" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Something failed");
  });

  it("the sort and the filter bar keep the selected values", async () => {
    const html = await page({ q: "DEMO", sort: "name", status: "instock" });
    expect(html).toContain("DEMO PLA Basic");
    expect(html).toContain('value="instock" selected');
  });
});
