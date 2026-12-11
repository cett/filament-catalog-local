import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDryingThresholdsAction, saveDryingThresholdsAction } from "@/app/equipment-actions";
import CatalogPage from "@/app/catalog/page";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, getSqlite, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { setSetting } from "@/server/settings";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The Equipment page's thresholds drive two things on the filament page and the catalog: the drying badge and the moisture line.
// The test saves the threshold through the same server action the form uses, then renders both pages: the line and the badge
// must show the same setting.
//
// Fixtures: a PETG profile (medium, 7 days) with one open spool opened on 2026-03-05, a PP profile (no level), and a composite
// "PA CF" (very high, 3 days). The clock is 2026-03-20, so the PETG spool is 15 days old and the badge shows at the default.

process.env.TZ = "UTC";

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

const EMPTY = { ok: false, errors: [] as string[] };
const BADGE = "Drying advised (15 days)";
const LINE_7 = "Moisture sensitivity: Medium (drying advised after 7 days)";
const LINE_100 = "Moisture sensitivity: Medium (drying advised after 100 days)";

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

// The cards view (the default) carries the moisture line; the spool table (view=spools) carries the drying badge.
async function catalogHtml(params: Record<string, string> = {}): Promise<string> {
  return renderPage(CatalogPage({ searchParams: Promise.resolve(params) }));
}

async function filamentHtml(id: number): Promise<string> {
  return renderPage(FilamentPage({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}) }));
}

describe("the Equipment thresholds on the filament page and the catalog", () => {
  let petgId = 0;
  let ppId = 0;
  let compositeId = 0;

  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-20T09:30:00.000Z"));
    setSetting("language", "en");
    petgId = createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" });
    ppId = createProfile({ manufacturer: "Acme", productName: "Beta", materialFamily: "PP" });
    compositeId = createProfile({ manufacturer: "Acme", productName: "Gamma", materialFamily: "Kompozit", materialNameRaw: "PA CF" });
    const spool = addSpool(petgId, { status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured" } as Parameters<
      typeof addSpool
    >[1]);
    getDb().update(schema.spools).set({ openedAt: "2026-03-05" }).where(eq(schema.spools.id, spool.id)).run();
  });

  beforeEach(() => {
    getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
  });

  afterAll(() => {
    getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
    vi.useRealTimers();
  });

  it("the default threshold: the line states the level and the default days, and the badge shows on both pages", async () => {
    const filament = await filamentHtml(petgId);
    expect(filament).toContain(LINE_7);
    expect(filament).toContain(BADGE);
    expect(await catalogHtml()).toContain(LINE_7);
    expect(await catalogHtml({ view: "spools" })).toContain(BADGE);
  });

  it("a threshold saved on the Equipment page moves the line and the badge together, on both pages", async () => {
    const r = await saveDryingThresholdsAction(EMPTY, form({ low: "", medium: "100", high: "3", very_high: "3" }));
    expect(r.ok).toBe(true);
    const filament = await filamentHtml(petgId);
    expect(filament).toContain(LINE_100);
    expect(filament).not.toContain("Drying advised");
    expect(await catalogHtml()).toContain(LINE_100);
    expect(await catalogHtml({ view: "spools" })).not.toContain("Drying advised");
  });

  it("reset puts the default days back in the line and the badge", async () => {
    await saveDryingThresholdsAction(EMPTY, form({ medium: "100" }));
    await resetDryingThresholdsAction();
    expect(await filamentHtml(petgId)).toContain(LINE_7);
    expect(await catalogHtml()).toContain(LINE_7);
    expect(await catalogHtml({ view: "spools" })).toContain(BADGE);
  });

  it("a profile without a level shows no moisture line on its filament page or its catalog card", async () => {
    expect(await filamentHtml(ppId)).not.toContain("Moisture sensitivity");
    // the catalog filtered to the PP card only (the search box), so the PETG and composite cards are not in the page
    expect(await catalogHtml({ q: "Beta" })).toContain("Beta");
    expect(await catalogHtml({ q: "Beta" })).not.toContain("Moisture sensitivity");
  });

  it("a composite shows the line of its matrix (PA CF: very high, 3 days) on its filament page", async () => {
    const html = await filamentHtml(compositeId);
    expect(html).toContain("Moisture sensitivity: Very high (drying advised after 3 days)");
  });

  it("the line is in Hungarian when the app is in Hungarian", async () => {
    setSetting("language", "hu");
    try {
      expect(await filamentHtml(petgId)).toContain("Nedvességérzékenység: Közepes (szárítás javasolt 7 nap után)");
    } finally {
      setSetting("language", "en");
    }
  });
});
