// Golden pin of the catalog filter bar for the stored values that `familyLabel` TRANSLATES. The option lists of the manufacturer,
// the material family, the seller and the location selects print `familyLabel(t, value)`, which turns the stored "Kompozit" and
// "Egyéb" into t("family.composite") / t("family.other") and leaves every other value as it is. No fixture of
// tests/golden/catalog-page.test.ts holds such a value, so replacing `familyLabel(t, m)` by the bare value rendered the same
// bytes (a survivor of the filter bar adoption). This file closes the gap with NEW cells only; existing golden files are untouched.
//
// The cell was generated ONCE, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/catalog-filter-labels.test.ts`, on a clean export
// of the code BEFORE the filter bar adoption, and is never edited or regenerated. Same mechanics as the other catalog pins
// (frozen clock, TZ fixed to UTC, SQL default timestamps rewritten, server actions replaced by "action:<name>").
//
// Fixture: two profiles whose manufacturer AND material family are the two stored values that get translated, a purchase whose
// seller is one of them and a spool whose location is the other, so all four option lists contain a translated option.
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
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

const cell = async (name: string, lang: string, sp: Record<string, string>) => {
  setSetting("language", lang);
  pin(`catalog-filter-labels-${name}`, await renderPage(CatalogPage({ searchParams: Promise.resolve(sp) })));
};

function buildFixtures(): void {
  createProfile({ manufacturer: "Kompozit", productName: "Alpha", materialFamily: "Kompozit" });
  createProfile({ manufacturer: "Egyéb", productName: "Beta", materialFamily: "Egyéb" });
  createPurchase({ purchasedAt: "2026-01-10", seller: "Egyéb", items: [{ profileId: 1, quantity: 1, unitPrice: 10 }] } as Parameters<
    typeof createPurchase
  >[0]);
  updateSpool(1, { status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured", location: "Kompozit" } as Parameters<
    typeof updateSpool
  >[1]);
  fixTimestamps();
}

describe("golden pins of the catalog filter bar: the stored values that familyLabel translates", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("the cards view, English", () => cell("en", "en", {}));
  it("the cards view, Hungarian", () => cell("hu", "hu", {}));
});
