// Golden pins of the filament detail page for two STORED values that the earlier pins do not reach, added before the purchases
// table and the specs table of the page move onto the DataTable template. Both cells are NEW; no existing golden file is touched.
//
//  1. the purchases table, ONE item with a unit price of 0 (a free item). The cell reads `i.unitPrice != null ? money : unknown`:
//     0 is not nullish, so it prints the money amount and NOT the "unknown" text. A `||` or a truthiness test would print the
//     unknown text instead; the earlier pins have no price of 0, so such a change would pass them.
//  2. the specs table, a stored EMPTY test method written straight into the database (the validated input turns an empty text
//     into null). The cell reads `s.testMethod ?? <dash>`: an empty string is not nullish, so it prints "" and NOT the dash.
//
// The cells were generated ONCE, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/filament-stored-values.test.ts`, on a clean
// export of the old code (the merge commit that holds the pins of the old page code, before any DataTable change), and are never
// edited or regenerated. They are green on the old code and on the head. Same mechanics as tests/golden/catalog-stored-empty.test.ts
// (frozen clock, TZ fixed to UTC, SQL default timestamps rewritten, server actions replaced by "action:<name>").
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, schema } from "@/db/client";
import { addSpec, createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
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

const cell = async (name: string, id: number) => {
  setSetting("language", "en");
  pin(
    `filament-stored-${name}`,
    await renderPage(FilamentPage({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}) })),
  );
};

function buildFixtures(): void {
  const db = getDb();
  // profile 1: one purchase with ONE item, its unit price written as 0
  createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" });
  createPurchase({ purchasedAt: "2026-01-10", seller: "Shop One", items: [{ profileId: 1, quantity: 1, unitPrice: 10 }] } as Parameters<
    typeof createPurchase
  >[0]);
  db.update(schema.purchaseItems).set({ unitPrice: 0 }).where(eq(schema.purchaseItems.profileId, 1)).run();
  // profile 2: one spec with a test method, then the method rewritten to a stored EMPTY text
  createProfile({ manufacturer: "Acme", productName: "Beta", materialFamily: "PLA" });
  addSpec(db, 2, { key: "tensile", label: "Tensile strength", value: 48.5, unit: "MPa", testMethod: "ISO 527", origin: "manufacturer" });
  db.update(schema.technicalSpecs).set({ testMethod: "" }).where(eq(schema.technicalSpecs.profileId, 2)).run();
  fixTimestamps();
}

describe("golden pins of the filament page: stored values", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("the purchases table with an item of unit price 0", () => cell("purchase-free-en", 1));
  it("the specs table with a stored empty test method", () => cell("spec-empty-method-en", 2));
});
