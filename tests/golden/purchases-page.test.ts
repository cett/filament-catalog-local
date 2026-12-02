// Golden pins of the purchases page (src/app/purchases/page.tsx), written BEFORE the template adoption of stage B. Same mechanics as
// tests/golden/catalog-page.test.ts and tests/golden/pin.ts (frozen clock, TZ fixed to UTC, SQL default timestamps rewritten,
// server actions replaced by "action:<name>", files written once on the old code with UPDATE_GOLDEN=1).
//
// Fixtures (neutral names; profiles by id: 1 colour and a valid hex, 2 no colour, 3 colour and a hex that is not one, 4 a stored
// empty colour):
//  - purchase A: date, seller, order reference, totals and a notes text with a quote, an ampersand and angle brackets; three items
//    that decouple the optional parts of an item label: colour AND variant (profile 1), variant and NO colour (2, with the known
//    shares), colour and NO variant (3); shipping and discount shares computed for two items and known for one;
//  - purchase B: exactly ONE item with a unit price of 0, shipping, discount and order totals of 0 (zeros), a seller with an
//    ampersand and angle brackets, a reference with a quote;
//  - purchase C: no date, no seller, no totals, no notes, source "web", one item with no price and one with a price (partly
//    unknown, not computable);
//  - purchase D: a demo purchase whose date is a TIMESTAMP (not a date), stored EMPTY seller / reference / notes, an item with a
//    stored EMPTY variant of profile 4 whose colour name is stored empty too (all written straight into the database: the
//    validated input turns an empty text into null), a discount total only.
// The `#<id>` label of an item whose profile is missing is NOT reachable by a fixture: purchase_items.profile_id is a foreign key
// (restrict), so every item has its profile. A purchase with an unknown source kind falls to the same "manual" label as the
// default one and is not given its own cell.
//
// Coverage (v8, the three R6 pins together, over src/app/purchases/page.tsx): every statement and branch of the render is reached
// except the `#<id>` label named above (the one unreached branch) and `generateMetadata` (lines 11-14, a separate export of
// the page, not part of a render).
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import PurchasesPage from "@/app/purchases/page";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";
import { fixTimestamps, pin } from "./pin";

process.env.TZ = "UTC";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/purchases",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const render = (sp: { ok?: string; err?: string } = {}) => renderPage(PurchasesPage({ searchParams: Promise.resolve(sp) }));
const cell = async (name: string, sp: { ok?: string; err?: string } = {}, locale: "en" | "hu" = "en") => {
  setSetting("language", locale);
  pin(`purchases-${name}`, await render(sp));
};
const purchase = (v: object) => createPurchase(v as Parameters<typeof createPurchase>[0]);

function buildFixtures(): void {
  const db = getDb();
  createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG", colorName: "Teal", colorHex: "#00aa99" });
  createProfile({ manufacturer: "Acme", productName: "Beta", materialFamily: "PLA" });
  createProfile({ manufacturer: "Zed & Co <x>", productName: "Gamma", materialFamily: "PLA", colorName: "Red" });
  createProfile({ manufacturer: "Acme", productName: "Delta", materialFamily: "PLA" });
  db.update(schema.materialProfiles).set({ colorHex: "red" }).where(eq(schema.materialProfiles.id, 3)).run(); // not a hex: the validated input refuses it

  purchase({
    purchasedAt: "2026-01-10",
    seller: "Seller One",
    orderReference: "ORD-77",
    currency: "EUR",
    shippingTotal: 6,
    discountTotal: 3,
    orderTotal: 66.5,
    sourceKind: "purchase_email",
    notes: 'He said "hi" & left <b>now</b>',
    items: [
      { profileId: 1, variant: "Teal 1 kg", quantity: 2, unitPrice: 20 }, // computed shipping and discount shares
      { profileId: 2, variant: "Spare", quantity: 1, unitPrice: 25, shippingShare: 1.5, discountShare: 0.5 }, // known shares
      { profileId: 3, quantity: 1, unitPrice: 30 },
    ],
  });
  purchase({
    purchasedAt: "2026-01-05",
    seller: "Shop Two & Sons <2>",
    orderReference: 'ORD-"78"',
    shippingTotal: 0,
    discountTotal: 0,
    orderTotal: 0,
    items: [{ profileId: 1, quantity: 1, unitPrice: 0 }],
  });
  // one item with a price and one without: a PARTLY known value (every item priced is the known case)
  purchase({
    sourceKind: "web",
    items: [
      { profileId: 2, quantity: 3 },
      { profileId: 1, quantity: 1, unitPrice: 12 },
    ],
  });
  purchase({
    discountTotal: 2,
    items: [
      { profileId: 1, quantity: 1, unitPrice: 10 },
      { profileId: 4, quantity: 2, unitPrice: 5 },
    ],
  });
  db.update(schema.purchases)
    .set({ purchasedAt: "2026-02-03T10:20:30.000Z", seller: "", orderReference: "", notes: "", isDemo: true })
    .where(eq(schema.purchases.id, 4))
    .run();
  // stored EMPTY texts the validated input would turn into null: an item variant and a colour name
  db.update(schema.purchaseItems).set({ variant: "" }).where(eq(schema.purchaseItems.profileId, 4)).run();
  db.update(schema.materialProfiles).set({ colorName: "" }).where(eq(schema.materialProfiles.id, 4)).run();
  fixTimestamps();
}

describe("golden pins of the purchases page", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  describe("empty database", () => {
    it("the first-start panel", () => cell("empty-en"));
  });

  describe("the fixture purchases", () => {
    beforeAll(() => {
      setSetting("language", "en");
      buildFixtures();
    });

    it("the list, en", () => cell("list-en"));
    it("the list, hu", () => cell("list-hu", {}, "hu"));
    it("a flash message: ok", () => cell("flash-ok", { ok: "Saved & done <1>" }));
    it("a flash message: error", () => cell("flash-err", { err: "Could not save & retry" }));

    // a single purchase with a single item (runs last: it removes the rest of the fixtures)
    describe("one purchase", () => {
      beforeAll(() => {
        getDb().run(sql`delete from purchases where id != 2`);
      });
      it("one purchase with one item", () => cell("one-en"));
    });
  });
});
