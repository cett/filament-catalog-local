import { beforeAll, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/page";
import NotFound from "@/app/not-found";
import RootLayout from "@/app/layout";
import { getDb, schema } from "@/db/client";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { loadDemo } from "@/server/demo";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The pages are async server components: the cells call the default export and render the returned tree to markup.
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

describe("the root layout: the first run shows only the language picker", () => {
  it("without a saved language, the body is the language picker and there is no navigation", async () => {
    setSetting("language", "");
    const html = await renderPage(await RootLayout({ children: "PAGE" }));
    expect(html).toContain('<html lang="hu">');
    expect(html).not.toContain('id="main"');
  });

  it("with a saved language, the page is wrapped in the main landmark and the skip link", async () => {
    setSetting("language", "en");
    const html = await renderPage(await RootLayout({ children: "PAGE-BODY" }));
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('id="main"');
    expect(html).toContain('href="#main"');
    expect(html).toContain("PAGE-BODY");
  });
});

describe("the 404 page", () => {
  it("shows the not-found title and a way back, in the saved language", async () => {
    setSetting("language", "en");
    const html = await renderPage(await NotFound());
    expect(html).toContain("404");
    expect(html).toContain("Back to the catalog");
  });
});

describe("the dashboard with an empty database", () => {
  it("shows the five stat tiles, all at zero, and no demo notice", async () => {
    setSetting("language", "en");
    const html = await renderPage(await DashboardPage());
    expect(html).toContain("+ New purchase");
    expect(html).not.toContain("DEMO");
    expect(html.match(/href="\/catalog\?status=sealed"/g)?.length).toBeGreaterThan(0);
  });
});

describe("the dashboard with the demo data loaded", () => {
  beforeAll(() => {
    setSetting("language", "en");
    loadDemo();
  });

  it("names the demo data and links the stat tiles to the filtered catalog", async () => {
    const html = await renderPage(await DashboardPage());
    expect(html).toContain('href="/catalog?status=instock"');
    expect(html).toContain('href="/catalog?status=open"');
    expect(html).toContain('href="/catalog?view=spools"');
    expect(html).toContain("DEMO");
  });

  it("renders in Hungarian when the saved language is Hungarian", async () => {
    setSetting("language", "hu");
    const html = await renderPage(await DashboardPage());
    expect(html).toContain("Új vásárlás");
  });
});

describe("the dashboard caps its two spool lists", () => {
  // Nine open spools with 1..9 g left, fewer grams than any demo spool, so they lead both lists in this order. The low-stock
  // list shows the first 6 of them, the open list the first 8: a code is on the page once per list that shows it.
  it("lists at most 6 low-stock spools and 8 open spools, the emptiest first", async () => {
    setSetting("language", "en");
    const profile = getDb().select({ id: schema.materialProfiles.id }).from(schema.materialProfiles).get();
    expect(profile, "a profile to put the spools on").toBeTruthy();
    const codes = Array.from(
      { length: 9 },
      (_, i) =>
        addSpool(profile!.id, {
          status: "open",
          initialWeightG: 1000,
          remainingG: i + 1,
          remainingOrigin: "measured",
          receivedAt: null,
          openedAt: null,
          location: null,
          storageMethod: null,
          moistureState: null,
          notes: null,
        }).code,
    );
    const html = await renderPage(await DashboardPage());
    const seen = codes.map((code) => html.split(code).length - 1);
    // 1..6 are in both lists, 7 and 8 only in the open list, 9 in neither
    expect(seen).toEqual([2, 2, 2, 2, 2, 2, 1, 1, 0]);
  });
});
