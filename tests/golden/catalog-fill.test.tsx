// Golden pins of the "Fill from the catalogue" section of the New filament page, one cell per state, in both languages: the list
// (with an "already there" row, a "similar profile" row and plain rows), the pager, no hit, a query that is too short, the stale,
// unavailable and invalid banners, a picked entry, and the missing entry.
//
// The cells were generated ONCE with `UPDATE_GOLDEN=1 npx vitest run tests/golden/catalog-fill.test.tsx` and the files were READ
// (never regenerated blindly). The catalogue is a stand-in fetch with a neutral list; the clock is frozen and TZ is UTC.
import fs from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { CatalogFill } from "@/components/catalog-fill";
import { saveCatalogAddress, saveCatalogEnabled } from "@/server/app-settings";
import { resetCatalog } from "@/server/catalogdb";
import { catalogCacheDir } from "@/server/catalogdb/cache";
import { loadCatalogSection, type CatalogQuery } from "@/server/catalogdb/section";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { jsonResponse } from "../catalogdb-helpers";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";
import { fixTimestamps, pin } from "./pin";

// before any Date is formatted
process.env.TZ = "UTC";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));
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
  translucent: false,
  glow: false,
  country_of_origin: null,
  ...over,
});
const SMALL = [
  entry({ id: "acme-red", name: "Basic Red" }),
  entry({ id: "acme-green", name: "Basic Green", color_hex: "00AA00" }),
  entry({ id: "acme-blue", name: "Tough Blue", material: "PETG", color_hex: "0000FF", translucent: true, extruder_temp_range: [100, 900] }),
  entry({ id: "plumco-plum", manufacturer: "Plumco", name: "Glow Plum", color_hex: "8E4585", glow: true }),
];
const MANY = Array.from({ length: 25 }, (_, i) => entry({ id: `acme-${i}`, name: `Basic ${String(i).padStart(2, "0")}` }));

const URL_ON = "https://catalogue.example.test/filaments.json";
const q = (over: Partial<CatalogQuery> = {}): CatalogQuery => ({
  q: "",
  manufacturer: "",
  family: "",
  page: 1,
  catalog: "",
  refresh: false,
  ...over,
});
const stub = (list: unknown[] | (() => never)) =>
  vi.stubGlobal("fetch", async () => (typeof list === "function" ? list() : jsonResponse(JSON.stringify(list))));

async function cell(name: string, lang: "en" | "hu", query: CatalogQuery) {
  setSetting("language", lang);
  const section = await loadCatalogSection(query);
  if (section.kind !== "on") throw new Error("the section is off");
  pin(`catalog-fill-${name}-${lang}`, await renderPage(await CatalogFill({ section })));
}

describe("golden pins of the catalogue fill section", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    // the product of the first row is in the app; the second has a similar profile (it names a colour the entry does not)
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic Red",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
    });
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic Green",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
      colorName: "Leaf",
    });
    fixTimestamps();
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    saveCatalogAddress(URL_ON);
    saveCatalogEnabled(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dir = catalogCacheDir();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    resetCatalog();
    stub(SMALL);
  });
  afterEach(() => {
    resetCatalog();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  for (const lang of ["en", "hu"] as const) {
    it(`just opened, ${lang}`, () => cell("open", lang, q()));
    it(`the list with an already-there row and a similar-profile row, ${lang}`, () => cell("list", lang, q({ q: "acme" })));
    it(`a filtered list, ${lang}`, () => cell("filtered", lang, q({ q: "plum", manufacturer: "Plumco", family: "PLA" })));
    it(`no hit, ${lang}`, () => cell("none", lang, q({ q: "zzzzzz" })));
    it(`a query that is too short, ${lang}`, () => cell("short", lang, q({ q: "ab" })));
    it(`the entry that was picked, ${lang}`, () => cell("picked", lang, q({ q: "acme", catalog: "acme-blue" })));
    it(`the entry that is gone, ${lang}`, () => cell("missing", lang, q({ q: "acme", catalog: "gone" })));
    it(`unavailable, ${lang}`, () => {
      stub(() => {
        throw new Error("offline");
      });
      return cell("unavailable", lang, q({ q: "acme" }));
    });
    it(`invalid, ${lang}`, () => {
      stub({ not: "a list" } as unknown as unknown[]);
      return cell("invalid", lang, q({ q: "acme" }));
    });
  }

  it("the pager, second page, en", async () => {
    stub(MANY);
    await cell("pager", "en", q({ q: "acme", page: 2 }));
  });

  it("stale (an old copy that cannot be refreshed), en and hu", async () => {
    await loadCatalogSection(q({ q: "acme" }));
    vi.setSystemTime(new Date("2026-03-12T09:30:00.000Z"));
    stub(() => {
      throw new Error("offline");
    });
    await cell("stale", "en", q({ q: "acme" }));
    await cell("stale", "hu", q({ q: "acme" }));
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
  });
});
