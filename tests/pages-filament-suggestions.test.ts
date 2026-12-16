import { describe, expect, it, vi } from "vitest";
import EditFilamentPage from "@/app/filaments/[id]/edit/page";
import NewFilamentPage from "@/app/filaments/new/page";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The new and the edit page compute the suggestion lists on the server and hand them to the form: a value of the user's own
// profile shows up in the datalist of the manufacturer field on both pages.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/filaments",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const MAKER = "Maker Suggest S86";

describe("the filament pages pass the suggestion lists to the form", () => {
  it("the new page offers the maker of an earlier profile in the manufacturer datalist", async () => {
    createProfile(profile({ manufacturer: MAKER, productName: "Suggest Base S86", sku: "sug-page-new" }), {}, {});
    const html = await renderPage(NewFilamentPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('list="sug-manufacturer"');
    expect(html).toContain(`<datalist id="sug-manufacturer">`);
    expect(html).toContain(`<option value="${MAKER}"`);
  });

  it("the edit page offers the same list, and its own value is still the one stored", async () => {
    const id = createProfile(profile({ manufacturer: MAKER, productName: "Suggest Edit S86", sku: "sug-page-edit" }), {}, {});
    const html = await renderPage(EditFilamentPage({ params: Promise.resolve({ id: String(id) }) }));
    expect(html).toContain(`<option value="${MAKER}"`);
    expect(html).toContain(`value="${MAKER}"`);
  });
});
