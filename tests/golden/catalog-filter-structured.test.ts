// Golden pin of the catalog filter bar for the structured markers (finish kind, pattern, translucent, glow, tags).
// The other catalog goldens have no profile carrying a marker, so their option lists are empty; this file has profiles with
// markers, so the finish kind / pattern / tag options appear (translated), and cells with the markers selected show the chosen
// values and the "clear (n)" count that includes them.
//
// Same mechanics as tests/golden/catalog-filter-labels.test.ts (frozen clock, TZ fixed to UTC, SQL default timestamps rewritten,
// server actions replaced by "action:<name>"). Generated ONCE with UPDATE_GOLDEN=1 and read before it was committed.
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";
import { fixTimestamps, pin } from "./pin";

// before any Date is formatted
process.env.TZ = "UTC";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));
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

const cell = async (name: string, lang: string, sp: Record<string, string>) => {
  setSetting("language", lang);
  pin(`catalog-filter-structured-${name}`, await renderPage(CatalogPage({ searchParams: Promise.resolve(sp) })));
};

function buildFixtures(): void {
  createProfile({
    manufacturer: "Alpha",
    productName: "Satin",
    materialFamily: "PLA",
    finishKind: "matte",
    translucent: true,
    glow: false,
    tags: "silk, fast",
  });
  createProfile({
    manufacturer: "Beta",
    productName: "Stone",
    materialFamily: "PETG",
    finishKind: "glossy",
    pattern: "marble",
    glow: true,
    tags: "fast",
  });
  createProfile({ manufacturer: "Gamma", productName: "Plain", materialFamily: "ABS" });
  fixTimestamps();
}

describe("golden pins of the catalog filter bar: the structured marker filters", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("no filter: the options carry the finish kinds, patterns and tags of the stored profiles, English", () =>
    cell("options-en", "en", {}));
  it("no filter, Hungarian", () => cell("options-hu", "hu", {}));
  it("finish kind, translucent and tag selected: the chosen values, the open details and the count in the clear button", () =>
    cell("selected-en", "en", { finishKind: "matte", translucent: "yes", tags: "silk" }));
  it("pattern and glow selected", () => cell("pattern-glow-en", "en", { pattern: "marble", glow: "yes" }));
  it("a marker filter nothing matches: the empty-result view with the filter still shown", () =>
    cell("nomatch-en", "en", { finishKind: "matte", glow: "yes" }));
});
