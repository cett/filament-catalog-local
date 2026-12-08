// Golden pins of the catalog page for STORED EMPTY texts on the spools table, added after the split of the page. The pins of
// tests/golden/catalog-page.test.ts have no spool whose profile has a stored empty colour name, and no spool with a stored empty
// location or a stored empty seller, so on the spools table `value ?? fallback` and `value || fallback` rendered the same bytes:
// three mutants of that kind survived. This file closes the gap with NEW cells only; the existing golden files are untouched.
//
// The cells were generated ONCE, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/catalog-stored-empty.test.ts`, on a clean
// export of the commit that holds the pins of the old page code (before any file of the split existed), and are never edited or
// regenerated. They are green on the old code and on the head. Same mechanics as tests/golden/catalog-page.test.ts (frozen clock,
// TZ fixed to UTC, SQL default timestamps rewritten, server actions replaced by "action:<name>").
//
// Fixture: one profile with a stored EMPTY colour name and one spool of it with a stored EMPTY location, bought on a purchase
// with a stored EMPTY seller (all written straight into the database: the validated inputs turn an empty text into null). In the
// spools table the three cells read `p.colorName ?? p.manufacturer`, `s.location ?? "—"` and `s.seller ?? "—"`: an empty string
// is not nullish, so they print "" (the colour part of the filament cell is "· " and the two cells are empty). The profiles table
// is pinned too (the colour cell prints "" and not "—").
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase, updateSpool } from "@/server/stock";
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

const cell = async (name: string, sp: Record<string, string>) => {
  setSetting("language", "en");
  pin(`catalog-stored-empty-${name}`, await renderPage(CatalogPage({ searchParams: Promise.resolve(sp) })));
};

function buildFixtures(): void {
  const db = getDb();
  createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" });
  createPurchase({ purchasedAt: "2026-01-10", seller: "Shop One", items: [{ profileId: 1, quantity: 1, unitPrice: 10 }] } as Parameters<
    typeof createPurchase
  >[0]);
  updateSpool(1, { status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured", location: "Shelf A" } as Parameters<
    typeof updateSpool
  >[1]);
  // stored EMPTY texts: the validated inputs would have turned them into null
  db.update(schema.materialProfiles).set({ colorName: "" }).where(eq(schema.materialProfiles.id, 1)).run();
  db.update(schema.spools).set({ location: "" }).where(eq(schema.spools.id, 1)).run();
  db.update(schema.purchases).set({ seller: "" }).where(eq(schema.purchases.id, 1)).run();
  fixTimestamps();
}

describe("golden pins of the catalog page: stored empty texts", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("the spools table", () => cell("spools-en", { view: "spools" }));
  it("the profiles table", () => cell("table-en", { view: "table" }));
});
