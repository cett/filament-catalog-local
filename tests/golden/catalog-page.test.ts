// Golden pins of the catalog page (src/app/catalog/page.tsx), written BEFORE the page is split into src/components/catalog-page/.
// Same mechanics as tests/golden/filament-page.test.ts (see the notes there and in tests/golden/pin.ts): each cell renders the
// page's default export and compares it BYTE FOR BYTE with tests/golden/catalog-<name>.html, produced once on the old code with
// `UPDATE_GOLDEN=1 npx vitest run tests/golden/catalog-page.test.ts`.
//
// Reproducible render: the clock is frozen (UsedForm prints a default date); the time zone is fixed to UTC at the top (UsedForm
// reads the LOCAL date; fm.date() already formats in UTC); every SQL default timestamp is rewritten to a fixed value from the row
// id (so the "updated" sort and the card order are stable); every server action is replaced by the string "action:<name>" (a
// function action prints the same placeholder for any function, so a swapped action would not change a byte).
//
// Fixtures are designed against the holes the R5 fixtures had (a value of 0, a list of exactly one, optional fields that always
// occur together, a timestamp where a date is expected, a stored empty string). Neutral names only. Profiles by id:
//  1 Alpha Silk   brand differs from the manufacturer, SKU, colour with a valid hex, effect with angle brackets and NO finish,
//                 abrasive true, a chamber range, three spools (sealed, open measured, open estimate): hasEstimate
//  2 Beta Basic   SKU and NO colour, brand EQUAL to the manufacturer, finish and NO effect, one nozzle bound only, equal bed
//                 bounds, drying 0 C / 0 h (zeros), exactly ONE spool, open with a nominal weight and no remainder (unknown stock,
//                 every active spool unknown, a gauge maximum), unit price 0 on its purchase item, a purchase whose date is a
//                 TIMESTAMP
//  3 Gamma Red    colour and NO SKU, a colour that is not a hex, no brand, diameter 0 and nozzle 0..0 (zeros), only a chamber
//                 minimum of 0 (zero), a stored empty effect, drying without hours; an open spool with 0 g remaining (active,
//                 zero grams) and an empty spool (the "with empty" counts text)
//  4 Delta        stored EMPTY brand, SKU, colour and material name; a quote, an ampersand and angle brackets in the names; no
//                 spool at all (the "none" status, out of stock)
//  5 Epsilon      a demo profile with effect AND finish, a chamber maximum only; one open spool from a purchase with known shares
//  6 Zeta         the brand is the manufacturer of the filter, a spool without a purchase (location only) and an open spool with
//                 no weight next to a sealed one with a nominal weight: some, not all, spools unknown
// Purchases: Shop One (a date, shipping and discount totals; computed and known shares), Shop Two (a timestamp date, a unit
// price of 0), one with no date and no seller (cost not known).
//
// One mutant is EQUIVALENT and is named, not hidden: dropping `|| undefined` from `err={one(sp.err) || undefined}` changes nothing a
// reader sees, because Flash itself treats a blank message as none (src/components/ui.tsx). The pin cannot and need not catch it.
//
// Coverage (v8, the three R6 pins together, over src/app/catalog/page.tsx): every branch of the render is reached (100%). The
// only code not reached is `generateMetadata` (lines 14-17), a separate export that is not part of a render of the default
// export: tests/pages-catalog.test.ts and tests/pages-other.test.ts own it. No branch is left out.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { getDb, schema } from "@/db/client";
import { createProfile, deleteProfile, type ProfileValues } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, createPurchase, updateSpool } from "@/server/stock";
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

type SP = Record<string, string | string[] | undefined>;
const render = (sp: SP = {}) => renderPage(CatalogPage({ searchParams: Promise.resolve(sp) }));
const cell = async (name: string, sp: SP = {}, locale: "en" | "hu" = "en") => {
  setSetting("language", locale);
  pin(`catalog-${name}`, await render(sp));
};

// The server inputs are zod schemas with preprocessing: the fixtures name only the keys they care about.
const purchase = (v: object) => createPurchase(v as Parameters<typeof createPurchase>[0]);
const updSpool = (spoolId: number, v: object) => updateSpool(spoolId, v as Parameters<typeof updateSpool>[1]);
const newSpool = (profileId: number, v: object) => addSpool(profileId, v as Parameters<typeof addSpool>[1]);
/** Writes straight to the database: values the validated inputs refuse or turn into null (a stored empty text, a 0 diameter). */
const setProfile = (id: number, patch: Partial<typeof schema.materialProfiles.$inferInsert>) =>
  getDb().update(schema.materialProfiles).set(patch).where(eq(schema.materialProfiles.id, id)).run();

function buildFixtures(): void {
  const db = getDb();
  const p = (v: ProfileValues) => createProfile(v);

  // 1
  p({
    manufacturer: "Acme",
    brand: "Acme Pro",
    productName: "Alpha Silk",
    sku: "AF-100",
    materialFamily: "PETG",
    materialNameRaw: "PETG-CF",
    colorName: "Teal",
    colorHex: "#00aa99",
    diameterMm: 1.75,
    effect: "Sparkle <glow>",
    abrasive: true,
    chamberTempMinC: 30,
    chamberTempMaxC: 45,
    nozzleTempMinC: 230,
    nozzleTempMaxC: 250,
    bedTempMinC: 70,
    bedTempMaxC: 85,
    dryingTempC: 65,
    dryingTimeH: 4,
  });
  // 2
  p({
    manufacturer: "Acme",
    brand: "Acme",
    productName: "Beta Basic",
    sku: "S-2",
    materialFamily: "Kompozit",
    diameterMm: 2.85,
    abrasive: false,
    finish: "Matte",
    nozzleTempMinC: 200,
    bedTempMinC: 60,
    bedTempMaxC: 60,
  });
  setProfile(2, { dryingTempC: 0, dryingTimeH: 0 }); // the schema refuses a drying temperature under 20: stored directly
  // 3
  p({
    manufacturer: "Gamma Works",
    productName: "Gamma Red",
    materialFamily: "PLA",
    colorName: "Red",
    nozzleTempMinC: 0,
    nozzleTempMaxC: 0,
    chamberTempMinC: 0,
    dryingTempC: 55,
  });
  setProfile(3, { colorHex: "red", diameterMm: 0, effect: "" });
  // 4
  p({ manufacturer: "Zed & Co <x>", productName: 'Delta "Quote"', materialFamily: "Egyéb", diameterMm: 1.75 });
  setProfile(4, { brand: "", sku: "", colorName: "", materialNameRaw: "" });
  // 5
  p({
    manufacturer: "Acme",
    productName: "Epsilon",
    sku: "E-5",
    materialFamily: "PLA+",
    colorName: "Blue",
    colorHex: "#336699",
    effect: "Glitter",
    finish: "Gloss",
    chamberTempMaxC: 40,
    nozzleTempMinC: 210,
    nozzleTempMaxC: 220,
  });
  setProfile(5, { isDemo: true });
  // 6
  p({ manufacturer: "Zeta Mfg", brand: "Acme", productName: "Zeta", materialFamily: "PLA", colorName: "Green", diameterMm: 1.75 });

  // purchases: spools 1,2 (profile 1) and 3 (profile 5) of the first one, 4 (profile 2) of the second, 5 (profile 1) of the third
  purchase({
    purchasedAt: "2026-01-10",
    seller: "Shop One",
    orderReference: "ORD-1",
    currency: "EUR",
    shippingTotal: 6,
    discountTotal: 3,
    items: [
      { profileId: 1, quantity: 2, unitPrice: 20 }, // shipping and discount are computed shares
      { profileId: 5, quantity: 1, unitPrice: 25, shippingShare: 1.5, discountShare: 0.5 }, // known shares
    ],
  });
  purchase({ purchasedAt: "2025-11-20", seller: "Shop Two & Sons", items: [{ profileId: 2, quantity: 1, unitPrice: 0 }] });
  purchase({ items: [{ profileId: 1, quantity: 1 }] }); // no date, no seller, no price
  db.update(schema.purchases).set({ purchasedAt: "2025-11-20T23:30:00.000Z" }).where(eq(schema.purchases.id, 2)).run(); // a TIMESTAMP where a date is expected

  updSpool(1, { status: "sealed", initialWeightG: 1000, location: "Shelf A" });
  updSpool(2, {
    status: "open",
    initialWeightG: 1000,
    remainingG: 400,
    remainingOrigin: "measured",
    location: "Shelf B",
    storageMethod: "Dry box",
  });
  updSpool(3, { status: "open", initialWeightG: 1000, remainingG: 250, remainingOrigin: "estimate" });
  // spool 4 (the only spool of profile 2): open, a nominal weight and no remainder: unmeasured stock, every active spool unknown
  // AND a gauge maximum (the gauge value is null here, 0 for a profile with no active spool: the two cases differ only with a max)
  updSpool(4, { status: "open", initialWeightG: 1000 });
  updSpool(5, { status: "open", initialWeightG: 1000, remainingG: 300, remainingOrigin: "estimate" });
  // spools without a purchase
  newSpool(3, { status: "open", initialWeightG: 1000, remainingG: 0, remainingOrigin: "measured" }); // 6: 0 g remaining
  newSpool(3, { status: "empty", initialWeightG: 1000 }); // 7
  newSpool(6, { status: "open", location: "Drawer" }); // 8: no weight
  newSpool(6, { status: "sealed", initialWeightG: 750 }); // 9: nominal weight
  newSpool(6, { status: "discarded", initialWeightG: 1000 }); // 10: the only discarded spool (the discarded filter needs one)

  fixTimestamps();
  // a purchase date stays a timestamp (fixTimestamps does not touch purchased_at; the update above already ran)
}

/** Everything but profile 2 (one spool, one purchase item) removed: a catalog of exactly one profile with exactly one spool. */
function reduceToOneProfile(): void {
  const db = getDb();
  db.run(sql`delete from spool_events`);
  db.run(sql`delete from spools where profile_id != 2`);
  db.run(sql`delete from purchase_items where profile_id != 2`);
  db.run(sql`delete from purchases where id not in (select purchase_id from purchase_items)`);
  for (const id of [1, 3, 4, 5, 6]) expect(deleteProfile(id).ok).toBe(true);
}

describe("golden pins of the catalog page", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  describe("empty database", () => {
    it("the first-start panel", () => cell("empty-en"));
  });

  describe("the fixture catalog", () => {
    beforeAll(() => {
      setSetting("language", "en");
      buildFixtures();
    });

    it("the fixtures are what the cells below assume", () => {
      expect(getDb().select().from(schema.materialProfiles).all()).toHaveLength(6);
      expect(getDb().select().from(schema.spools).all()).toHaveLength(10);
      expect(getDb().select().from(schema.purchases).get()?.id).toBe(1);
    });

    // ---- the three views, both languages
    for (const locale of ["en", "hu"] as const) {
      it(`cards (the default view), ${locale}`, () => cell(`cards-${locale}`, {}, locale));
      it(`profiles table, ${locale}`, () => cell(`table-${locale}`, { view: "table" }, locale));
      it(`spools table, ${locale}`, () => cell(`spools-${locale}`, { view: "spools" }, locale));
    }
    it("an unknown view falls back to the cards", () => cell("view-unknown", { view: "bogus" }));

    // ---- every one of the 18 filter keys, once, alone: the "clear (1)" text, the advanced details open on exactly one key
    const FILTERS: [string, string][] = [
      ["q", "alpha"],
      ["manufacturer", "Acme"],
      ["family", "PETG"],
      ["color", "teal"],
      ["diameter", "1.75"],
      ["status", "instock"],
      ["seller", "shop one"],
      ["location", "shelf"],
      ["effect", "sparkle"],
      ["from", "2026-01-01"],
      ["to", "2025-12-31"],
      ["nozzleMin", "240"],
      ["bedMax", "60"],
      ["dryMax", "50"],
      ["chamber", "yes"],
      ["abrasive", "no"],
      ["demo", "hide"],
    ];
    for (const [key, value] of FILTERS) it(`filter ${key}`, () => cell(`filter-${key}`, { [key]: value }));

    it("a chamber filter set to no", () => cell("filter-chamber-no", { chamber: "no" }));
    it("an abrasive filter set to yes", () => cell("filter-abrasive-yes", { abrasive: "yes" }));
    it("a parameter given twice takes the first value", () => cell("filter-array", { q: ["alpha", "beta"] }));
    it("three filters at once, in the table view, sorted", () =>
      cell("filter-multi-table", { manufacturer: "Acme", family: "PETG", status: "instock", view: "table", sort: "name" }, "hu"));

    // ---- the sorts (the table view: the order of the rows is the pin)
    for (const sort of ["relevance", "updated", "name", "material", "color", "stock_desc", "stock_asc", "purchased", "nozzle"])
      it(`sort ${sort}`, () => cell(`sort-${sort}`, { view: "table", sort }));
    it("a sort that is not in the list", () => cell("sort-unknown", { view: "table", sort: "bogus" }));

    // ---- the status filter on the spools view: four values filter the spools, three do not
    for (const status of ["sealed", "open", "empty", "discarded", "instock", "low", "none"])
      it(`spools view, status ${status}`, () => cell(`spools-status-${status}`, { view: "spools", status }));

    // ---- no match, flash messages
    it("no match (cards)", () => cell("nomatch-cards", { q: 'zz & "<x>' }));
    it("no match (spools view)", () => cell("nomatch-spools", { view: "spools", q: "zzzz" }));
    it("a flash message: ok", () => cell("flash-ok", { status: "none", ok: "Saved & done <1>" }));
    it("a flash message: error", () => cell("flash-err", { status: "none", err: "Could not save & retry" }));

    // ---- a catalog of exactly one profile, with exactly one spool (runs last: it removes the rest of the fixtures)
    describe("one profile", () => {
      beforeAll(() => reduceToOneProfile());
      it("cards", () => cell("one-cards"));
      it("profiles table", () => cell("one-table", { view: "table" }));
      it("spools table", () => cell("one-spools", { view: "spools" }));
    });
  });
});
