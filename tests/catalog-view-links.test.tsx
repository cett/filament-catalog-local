import { describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The view switch of the catalogue keeps the page size of the list and drops its page: a switch from page 2 of size 10 lands on
// the first page of size 10 in the other view.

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

/** The href of every view-switch link on the page, with the HTML entities of the attribute decoded. */
function viewHrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]*view=[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

describe("the catalogue view switch keeps the size and drops the page", () => {
  it("every view link of a page 2 of size 10 keeps size=10 and has no page", async () => {
    const html = await renderPage(CatalogPage({ searchParams: Promise.resolve({ size: "10", page: "2" }) }));
    const hrefs = viewHrefs(html);
    expect(hrefs.length).toBeGreaterThanOrEqual(3);
    for (const href of hrefs) {
      expect(href, href).toContain("size=10");
      expect(href, href).not.toContain("page=");
    }
  });

  it("the default size is left out of the view links", async () => {
    const html = await renderPage(CatalogPage({ searchParams: Promise.resolve({}) }));
    for (const href of viewHrefs(html)) {
      expect(href, href).not.toContain("size=");
      expect(href, href).not.toContain("page=");
    }
  });
});
