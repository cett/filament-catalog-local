import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, getSqlite, schema } from "@/db/client";
import { addSpool } from "@/server/stock";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The drying badge on the two pages that show it, with the settings and the clock the pages read. Each page reads the four
// thresholds once and takes its own "now" per render: a page never keeps a clock or a threshold from an earlier render.
//
// The fixture is one PETG profile (level medium, default threshold 7 days) with one open spool, opened on 2026-03-05.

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

const BADGE = "Drying advised (15 days)";

async function catalogHtml(): Promise<string> {
  return renderPage(CatalogPage({ searchParams: Promise.resolve({ view: "spools" }) }));
}

async function filamentHtml(id: number): Promise<string> {
  return renderPage(FilamentPage({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}) }));
}

describe("drying badge on the catalog and the filament page: settings and clock", () => {
  let profileId = 0;

  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    profileId = createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" });
    const spool = addSpool(profileId, { status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured" } as Parameters<
      typeof addSpool
    >[1]);
    getDb().update(schema.spools).set({ openedAt: "2026-03-05" }).where(eq(schema.spools.id, spool.id)).run();
  });

  afterAll(() => {
    getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
    vi.useRealTimers();
  });

  it("shows no badge on either page while the spool is younger than the default threshold (5 days, threshold 7)", async () => {
    expect(await catalogHtml()).not.toContain("Drying advised");
    expect(await filamentHtml(profileId)).not.toContain("Drying advised");
  });

  it("shows the badge on both pages once the clock has moved on, without a new fixture", async () => {
    vi.setSystemTime(new Date("2026-03-20T09:30:00.000Z"));
    expect(await catalogHtml()).toContain(BADGE);
    expect(await filamentHtml(profileId)).toContain(BADGE);
  });

  it("follows the settings: a medium threshold of 100 days hides the badge on both pages", async () => {
    setSetting("drying_days_medium", "100");
    expect(await catalogHtml()).not.toContain("Drying advised");
    expect(await filamentHtml(profileId)).not.toContain("Drying advised");
  });
});
