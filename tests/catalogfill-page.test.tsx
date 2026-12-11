// The New filament page with the "Fill from the catalogue" section, rendered to HTML: opening the page asks nothing, every state of
// the catalogue shows its message in both languages, the list marks the products the app already has, and a picked entry fills
// the form. The network is a stand-in fetch; the cache folder is emptied before each test.
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewFilamentPage from "@/app/filaments/new/page";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { saveCatalogAddress, saveCatalogEnabled } from "@/server/app-settings";
import { resetCatalog } from "@/server/catalogdb";
import { catalogCacheDir } from "@/server/catalogdb/cache";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { jsonResponse } from "./catalogdb-helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/filaments/new",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const URL_ON = "https://catalogue.example.test/filaments.json";
const entry = (over: Record<string, unknown>) => ({
  id: "x",
  manufacturer: "Acme",
  name: "Basic Red",
  material: "PLA",
  density: 1.24,
  weight: 1000,
  spool_weight: 200,
  spool_type: "plastic",
  diameter: 1.75,
  color_hex: "FF0000",
  color_hexes: null,
  transmission_distance: null,
  extruder_temp: null,
  extruder_temp_range: [190, 220],
  bed_temp: null,
  bed_temp_range: [50, 60],
  finish: null,
  multi_color_direction: null,
  pattern: null,
  translucent: true,
  glow: false,
  country_of_origin: null,
  ...over,
});
const LIST = [
  ...Array.from({ length: 25 }, (_, i) =>
    entry({ id: `acme-pla-${String(i).padStart(2, "0")}`, name: `Basic ${String(i).padStart(2, "0")}` }),
  ),
  entry({ id: "acme-petg-1", name: "Tough Blue", material: "PETG", color_hex: "0000FF", extruder_temp_range: [100, 900] }),
  entry({ id: "octo-1", manufacturer: "Octo", name: "Eight Digits", material: "PLA", color_hex: "FF000080" }),
  entry({ id: "evil-1", manufacturer: "Evil", name: '<script>alert(1)</script> & "quote"', material: "PLA" }),
  entry({ id: "weird-id/with?chars&more=1", manufacturer: "Weird", name: "Odd Id", material: "PLA" }),
];

let calls: string[];
const stubFetch = (answer: () => Response | Promise<Response> = () => jsonResponse(JSON.stringify(LIST))) => {
  calls = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(String(url));
    return answer();
  });
};
const page = (sp: Record<string, string> = {}) => renderPage(NewFilamentPage({ searchParams: Promise.resolve(sp) }));

beforeEach(() => {
  saveCatalogAddress(URL_ON);
  saveCatalogEnabled(true);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const dir = catalogCacheDir();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  resetCatalog();
  stubFetch();
  getDb().delete(schema.materialProfiles).run();
  setSetting("language", "en");
});
afterEach(() => {
  resetCatalog();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const en = tFor("en");
const hu = tFor("hu");

describe("opening the page", () => {
  it("shows the section with the search form and downloads nothing", async () => {
    const html = await page();
    expect(html).toContain(en("catalogFill.title"));
    expect(html).toContain('name="q"');
    expect(html).toContain('action="/filaments/new"');
    expect(html).toContain('method="get"');
    expect(calls).toEqual([]);
  });

  it("the manufacturer chooser is not there before the list was loaded; the family chooser is", async () => {
    const html = await page();
    expect(html).not.toContain('name="manufacturer"');
    expect(html).toContain('name="family"');
  });

  it("the refresh button is not shown before anything went wrong", async () => {
    expect(await page()).not.toContain('name="refresh"');
  });

  it("a query shorter than three characters is a hint and no download", async () => {
    const html = await page({ q: "ab" });
    expect(html).toContain(en("catalogFill.tooShort", { min: 3 }));
    expect(calls).toEqual([]);
  });

  it("the manual form is there and has the default diameter, with no catalogue fields", async () => {
    const html = await page();
    expect(html).toContain('value="1.75"');
    expect(html).not.toContain('name="catalogId"');
  });

  it("the Hungarian page says the same in Hungarian", async () => {
    setSetting("language", "hu");
    const html = await page({ q: "ab" });
    expect(html).toContain(hu("catalogFill.title"));
    expect(html).toContain(hu("catalogFill.tooShort", { min: 3 }));
  });

  it("a switched-off catalogue leaves no section at all and the form works", async () => {
    saveCatalogEnabled(false);
    const html = await page({ q: "acme" });
    expect(html).not.toContain(en("catalogFill.title"));
    expect(html).not.toContain('name="q"');
    expect(html).toContain('value="1.75"');
    expect(calls).toEqual([]);
  });
});

describe("a search", () => {
  it("lists 20 rows with a fill link each, the count, the pager and the manufacturer chooser", async () => {
    const html = await page({ q: "acme" });
    expect(calls).toEqual([URL_ON]);
    expect(html).toContain(en("catalogFill.results.count", { count: 26 }));
    expect(html.match(/data-catalog-id=/g)).toHaveLength(20);
    expect(html.match(new RegExp(`>${en("catalogFill.pick")}<`, "g"))).toHaveLength(20);
    expect(html).toContain(en("catalogFill.page.of", { page: 1, pages: 2 }));
    expect(html).toContain('name="manufacturer"');
    expect(html).toContain('value="Evil"');
    expect(html).toContain(`href="/filaments/new?q=acme&amp;page=2"`);
  });

  it("the pager keeps the query and filters, and page 2 has the rest", async () => {
    const html = await page({ q: "acme", family: "PLA", page: "2" });
    expect(html.match(/data-catalog-id=/g)).toHaveLength(5);
    expect(html).toContain(en("catalogFill.page.prev"));
    expect(html).toContain(`href="/filaments/new?q=acme&amp;family=PLA"`);
  });

  it("the fill link keeps the query and the page so the way back leads to the same results", async () => {
    const html = await page({ q: "acme", page: "2" });
    expect(html).toContain(`href="/filaments/new?q=acme&amp;catalog=acme-pla-20&amp;page=2"`);
  });

  it("an id with a slash, a question mark and an ampersand is encoded in the link", async () => {
    const html = await page({ q: "odd id" });
    expect(html).toContain("catalog=weird-id%2Fwith%3Fchars%26more%3D1");
  });

  it("a colour of eight digits is never put in a style: the row gets the plain swatch", async () => {
    const html = await page({ q: "octo" });
    expect(html).toContain('data-catalog-id="octo-1"');
    expect(html).not.toContain("FF000080");
  });

  it("no hit says so", async () => {
    expect(await page({ q: "zzzzzz" })).toContain(en("catalogFill.results.none"));
  });

  it("the text of an entry is escaped, never markup", async () => {
    const html = await page({ q: "evil" });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quote&quot;");
  });

  it("the typed query is escaped in the field", async () => {
    const html = await page({ q: '"><img src=x onerror=alert(1)>' });
    expect(html).not.toContain("<img src=x");
  });

  it("the source line names SpoolmanDB with its MIT licence and a link", async () => {
    const html = await page();
    expect(html).toContain('href="https://github.com/Donkie/SpoolmanDB"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain("(MIT licence)");
  });
});

describe("the states", () => {
  it("unavailable: the message, the refresh button, and the manual form is still there", async () => {
    stubFetch(() => {
      throw new Error("offline");
    });
    const html = await page({ q: "acme" });
    expect(html).toContain(en("catalogFill.state.unavailable"));
    expect(html).toContain('name="refresh"');
    expect(html).toContain(en("catalogFill.refresh"));
    expect(html).toContain('value="1.75"');
    // nothing was searched: "no such product" would contradict the error line
    expect(html).not.toContain(en("catalogFill.results.none"));
  });

  it("invalid: the message and the refresh button, and no 'no such product' line next to it", async () => {
    stubFetch(() => jsonResponse(JSON.stringify({ nope: true })));
    const html = await page({ q: "acme" });
    expect(html).toContain(en("catalogFill.state.invalid"));
    expect(html).toContain('name="refresh"');
    expect(html).not.toContain(en("catalogFill.results.none"));
  });

  it("stale: the message with the date of the old copy, the old list is searched, and the refresh button", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    await page({ q: "acme" });
    vi.setSystemTime(new Date("2026-01-03T10:00:00Z"));
    stubFetch(() => {
      throw new Error("offline");
    });
    const html = await page({ q: "acme" });
    expect(html).toContain("older copy from");
    expect(html).toMatch(/older copy from [^<]*2026/);
    expect(html).toContain('name="refresh"');
    expect(html.match(/data-catalog-id=/g)).toHaveLength(20);
  });

  it("stale: a search that finds nothing in the old copy still says so (it did search), next to the stale line", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    await page({ q: "acme" });
    vi.setSystemTime(new Date("2026-01-03T10:00:00Z"));
    stubFetch(() => {
      throw new Error("offline");
    });
    const html = await page({ q: "zzzzzz" });
    expect(html).toContain("older copy from");
    expect(html).toContain(en("catalogFill.results.none"));
  });

  it("the messages are Hungarian when the language is Hungarian", async () => {
    setSetting("language", "hu");
    stubFetch(() => {
      throw new Error("offline");
    });
    const html = await page({ q: "acme" });
    expect(html).not.toContain(hu("catalogFill.results.none"));
    expect(html).toContain(hu("catalogFill.state.unavailable"));
    expect(html).toContain(hu("catalogFill.refresh"));
  });

  it("the refresh button asks the catalogue again", async () => {
    await page({ q: "acme" });
    await page({ q: "acme", refresh: "1" });
    expect(calls).toHaveLength(2);
  });
});

describe("the already-there rule on the list", () => {
  const seed = (over: Record<string, unknown> = {}) =>
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic 03",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
      ...over,
    });
  const rowOf = (html: string, id: string): string => {
    const i = html.indexOf(`data-catalog-id="${id}"`);
    expect(i).toBeGreaterThan(-1);
    return html.slice(i, html.indexOf("</li>", i));
  };

  it("a product the app has is marked, links to its profile, and has NO fill link", async () => {
    const id = seed();
    const row = rowOf(await page({ q: "acme" }), "acme-pla-03");
    expect(row).toContain('data-decision="match"');
    expect(row).toContain(en("catalogFill.row.exists"));
    expect(row).toContain(`href="/filaments/${id}"`);
    expect(row).not.toContain("catalog=");
    expect(row).not.toContain(`>${en("catalogFill.pick")}<`);
  });

  it("the other rows still have their fill link", async () => {
    seed();
    const row = rowOf(await page({ q: "acme" }), "acme-pla-04");
    expect(row).toContain('data-decision="new"');
    expect(row).toContain("catalog=acme-pla-04");
  });

  it("a similar profile is a warning that names it, and the row can still be filled", async () => {
    const id = seed({ colorName: "Signal Red" });
    const row = rowOf(await page({ q: "acme" }), "acme-pla-03");
    expect(row).toContain('data-decision="review"');
    expect(row).toContain(en("catalogFill.row.similar"));
    expect(row).toContain(`href="/filaments/${id}"`);
    expect(row).toContain("catalog=acme-pla-03");
  });
});

describe("a picked entry", () => {
  it("fills the form: values, origins, the density row and the hidden catalogue fields; the list is gone", async () => {
    const html = await page({ q: "acme", catalog: "acme-petg-1" });
    expect(html).toContain('value="Tough Blue"');
    expect(html).toContain('value="Acme"');
    expect(html).toContain('name="catalogId" value="acme-petg-1"');
    expect(html).toContain('name="catalogTitle" value="SpoolmanDB: Acme, Tough Blue"');
    expect(html).toMatch(/name="catalogRetrievedAt" value="\d{4}-\d{2}-\d{2}T/);
    expect(html).toContain(en("catalogFill.picked.title", { name: "Acme Tough Blue" }));
    expect(html).not.toContain("data-catalog-id=");
    // the density row goes to the specs field of the form
    expect(html).toMatch(/name="specs" value="[^"]*density[^"]*secondary/);
  });

  it("the way back leads to the same results", async () => {
    const html = await page({ q: "acme", family: "PLA", page: "2", catalog: "acme-pla-20" });
    expect(html).toContain(en("catalogFill.picked.back"));
    expect(html).toContain('href="/filaments/new?q=acme&amp;family=PLA&amp;page=2"');
  });

  it("a pick that came without a query offers a new search instead", async () => {
    expect(await page({ catalog: "acme-petg-1" })).toContain(en("catalogFill.picked.newSearch"));
  });

  it("what was left out is named in words, not as keys", async () => {
    const html = await page({ catalog: "acme-petg-1" });
    expect(html).toContain(en("catalogFill.picked.omitted", { list: en("catalogFill.omitted.extruder_temp_range") }));
    expect(html).not.toContain("extruder_temp_range");
  });

  it("the colour name stays empty, translucent is yes, and a filled field says secondary", async () => {
    const html = await page({ catalog: "acme-petg-1" });
    expect(html).toContain('name="f.colorName" value=""');
    expect(html).toMatch(/<select id="f\.translucent"[^>]*>(?:(?!<\/select>).)*<option value="yes" selected="">/s);
    expect(html).not.toMatch(/<select id="f\.glow"[^>]*>(?:(?!<\/select>).)*<option value="(?:yes|no)" selected/s);
    expect(html).toMatch(/<select name="o\.bedTempMinC"[^>]*>(?:(?!<\/select>).)*<option value="secondary" selected="">/s);
    expect(html).toContain('name="f.bedTempMinC" value="50"');
    // a field the catalogue left empty has no origin picked
    expect(html).not.toMatch(/<select name="o\.glow"[^>]*>(?:(?!<\/select>).)*<option value="[a-z]+" selected/s);
  });

  it("an id that is gone: the message, the list of the query, and the manual form", async () => {
    const html = await page({ q: "acme", catalog: "gone" });
    expect(html).toContain(en("catalogFill.pickMissing"));
    expect(html.match(/data-catalog-id=/g)).toHaveLength(20);
    expect(html).not.toContain('name="catalogId"');
  });

  it("with the catalogue unavailable the pick is not found, the state is shown and no 'changed' message is made up", async () => {
    stubFetch(() => {
      throw new Error("offline");
    });
    const html = await page({ catalog: "acme-petg-1" });
    expect(html).toContain(en("catalogFill.state.unavailable"));
    expect(html).not.toContain(en("catalogFill.pickMissing"));
    expect(html).not.toContain('name="catalogId"');
  });

  it("a new pick is a new form: the copy source does not leak into it", async () => {
    const from = String(
      createProfile({ manufacturer: "Zed", productName: "Copy Source", materialFamily: "PLA", description: "Leaky Description" }),
    );
    const html = await page({ from, catalog: "acme-petg-1" });
    expect(html).toContain('value="Tough Blue"');
    expect(html).not.toContain('value="Copy Source"');
    expect(html).not.toContain("Leaky Description");
  });

  it("an entry with nothing left out has no 'not filled in' line", async () => {
    const html = await page({ catalog: "acme-pla-00" });
    expect(html).toContain(en("catalogFill.picked.title", { name: "Acme Basic 00" }));
    expect(html).not.toContain("Not filled in");
  });
});
