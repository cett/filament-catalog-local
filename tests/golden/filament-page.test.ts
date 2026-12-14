// Golden pins of the filament detail page (src/app/filaments/[id]/page.tsx), written BEFORE the page is split into
// src/components/filament-page/. Each cell renders the page's default export to HTML and compares it BYTE FOR BYTE with a
// file in tests/golden/. The files are produced once, on the old code, with `UPDATE_GOLDEN=1 npx vitest run
// tests/golden/filament-page.test.ts`; they are never edited by hand and a refactor commit must leave `git diff
// tests/golden` empty.
//
// What makes the render reproducible (each item was checked, not assumed):
//  - the clock is frozen (vi.setSystemTime): todayIso() prints the default date of the three add forms;
//  - the time zone is fixed to UTC at the top of this file. fm.date() already formats in UTC, but fm.dateTime() (the audit
//    block: created / updated / every audit line) deliberately has NO timeZone, so its output follows the machine. The
//    goldens generated under TZ=UTC and TZ=Europe/Budapest therefore DIFFER, and only in those dateTime strings: that is the
//    named cause, and the pin fixes the zone instead of leaving the cells out;
//  - ICU: the same Node major (22) runs here and in CI (.github/workflows/ci.yml, node-version: 22). A different ICU build
//    could still change a separator in a formatted number or date: if a golden turns red with an identical page, diff the
//    differing characters first;
//  - the SQL defaults of created_at / updated_at / audit_events.at are the real clock, so after the fixtures are built
//    every such column is rewritten to a fixed value derived from the row id (distinct per row);
//  - useId values (the client forms) depend on the position in the React tree: a moved block must keep its slot.
//
// Fixtures: neutral names only. The rich profile (id 3) holds every optional block; the alt profile flips the branches that
// exclude each other with the rich one; the minimal profile holds only the required fields (every empty state); the demo
// profile is a seeded demo one. Filler rows on a fourth profile give the rich profile ids that do not coincide (a spool id
// equals the profile id on purpose: spool 3 of profile 3; purchase, item, note, source, document ids are offset).
//
// Branches NOT reachable by a fixture (named, not left out silently):
//  - the `pu` is undefined while `item` exists: a purchase item always has its purchase (foreign key);
//  - a purchase with none of this profile's items: getProfileFull only loads purchases that have such an item;
//  - a provenance sourceId pointing at a deleted source: the foreign key forbids it (src is undefined = no source link).
// v8 run of THIS file alone over the old single-file page (measured on that file: statements 68 of 73, branches 223 of 231,
// functions 39 of 40): every branch of the render is reached; the rest are not part of a render and are covered by
// tests/pages-filament.test.ts. In the split page (src/app/filaments/[id]/page.tsx) they are:
//  - the `generateMetadata` export: a separate export, not rendered by the default export;
//  - the `notFound()` call, and the `: null` of the id test before it: a thrown error, not a page. The cells "unknown ids
//    are not found" in tests/pages-filament.test.ts own it.
// Each block was also mutated (see the commit message): a dropped prop, a swapped id, a changed anchor turns a golden red.
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, schema } from "@/db/client";
import { FIELDS } from "@/lib/fields";
import { loadDemo } from "@/server/demo";
import { addNote, addSource, addSpec, createProfile, savePrintProfile, type ProfileValues } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, addSpoolEvent, createPurchase, updateSpool } from "@/server/stock";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";

// before any Date is formatted: see the note about fm.dateTime above
process.env.TZ = "UTC";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// A form `action` that is a function renders as the same placeholder URL whichever function it is, so swapping the action of
// two forms would not change a byte. Every server action is therefore replaced by a string naming it: React prints a string
// action as the attribute, and the golden then pins which form submits to which action.
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  // the two client-side actions of the event summary are driven by useActionState, which needs a function, not a name
  const CLIENT_DRIVEN = new Set(["previewSpoolEventChangeAction", "applySpoolEventChangeAction"]);
  return Object.fromEntries(Object.keys(real).map((k) => [k, CLIENT_DRIVEN.has(k) ? async () => ({ errors: [] }) : `action:${k}`]));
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

const GOLDEN_DIR = import.meta.dirname;
const UPDATE = process.env.UPDATE_GOLDEN === "1";

/** Byte compare with the stored file; on a difference the message shows where, not a 100 kB diff. */
function pin(name: string, html: string): void {
  const file = path.join(GOLDEN_DIR, `${name}.html`);
  if (UPDATE) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(file, html, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (html === expected) return;
  let i = 0;
  while (i < html.length && i < expected.length && html[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 80), i + 120));
  expect.fail(
    `${name}: the page differs from its golden at offset ${i} (lengths ${html.length} vs ${expected.length})\n actual: ${around(html)}\n golden: ${around(expected)}`,
  );
}

const render = (id: number, sp: Record<string, string> = {}) =>
  renderPage(FilamentPage({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(sp) }));

// The server inputs are zod schemas with preprocessing, so their input types demand every key as `unknown`: the fixtures
// name only the keys they care about and the schema fills the rest (the parse is the real one).
const purchase = (v: object) => createPurchase(v as Parameters<typeof createPurchase>[0]);
const event = (spoolId: number, v: object) => addSpoolEvent(spoolId, v as Parameters<typeof addSpoolEvent>[1]);
const updSpool = (spoolId: number, v: object) => updateSpool(spoolId, v as Parameters<typeof updateSpool>[1]);
const newSpool = (profileId: number, v: object) => addSpool(profileId, v as Parameters<typeof addSpool>[1]);

// ---- fixtures ---------------------------------------------------------------------------------------------------------

const NUM: Record<string, number> = {
  diameterMm: 1.75,
  diameterToleranceMm: 0.02,
  netWeightG: 1000,
  grossWeightG: 1250,
  spoolEmptyWeightG: 250,
  nozzleTempMinC: 230,
  nozzleTempMaxC: 250,
  bedTempMinC: 70,
  bedTempMaxC: 85,
  chamberTempMinC: 30,
  chamberTempMaxC: 45,
  printSpeedMinMms: 40,
  printSpeedMaxMms: 200,
  flowRatio: 0.9654, // three decimals shown, the fourth rounded away: pins the digits of the datasheet numbers
  fanMinPct: 30,
  fanMaxPct: 100,
  retractDirectMm: 0.8,
  retractBowdenMm: 4.5,
  retractSpeedMms: 35,
  maxVolumetricFlowMm3s: 12.5,
  layerHeightMinMm: 0.08,
  layerHeightMaxMm: 0.32,
  dryingTempC: 65,
  dryingTimeH: 4,
  transmissionDistanceMm: 1.2,
};

/** Valid canonical values for the structured list and code fields (a select takes its first option). */
const STRUCTURED: Record<string, string> = {
  hexlist: "#00AA99,#FF8800",
  tags: "alpha,beta",
  eans: "4006381333931",
  country: "HU",
};

/** Every profile field filled, so the datasheet has no empty group; text carries characters that need escaping. */
function richValues(): ProfileValues {
  const v: Record<string, string | number | boolean> = {};
  for (const f of FIELDS) {
    if (f.type === "number") {
      if (NUM[f.key] === undefined) throw new Error(`the rich fixture has no number for the new field ${f.key}`);
      v[f.key] = NUM[f.key];
    } else if (f.type === "tristate") v[f.key] = true;
    else if (f.type === "url") v[f.key] = `https://example.com/rich/${f.key}`;
    else if (f.type === "color") v[f.key] = "#00aa99";
    else if (f.type === "textarea") v[f.key] = `${f.key} line one & "two"\nline <three>`;
    else if (f.key !== "materialFamily" && f.type === "select") v[f.key] = f.options![0];
    else if (STRUCTURED[f.type]) v[f.key] = STRUCTURED[f.type];
    else v[f.key] = `${f.key} text`;
  }
  return {
    ...v,
    manufacturer: "Acme Filaments",
    brand: "Acme Pro",
    productName: "Alpha Silk",
    productType: "Silk",
    sku: "AF-100",
    materialFamily: "PETG",
    materialNameRaw: "PETG-CF",
    colorName: "Teal",
    colorCode: "T-9",
  } as ProfileValues;
}

const ids: { min: number; filler: number; rich: number; alt: number; demo: number } = { min: 0, filler: 0, rich: 0, alt: 0, demo: 0 };

function buildFixtures(): void {
  const db = getDb();

  // 1: the minimal profile: required fields only, nothing attached
  ids.min = createProfile({ manufacturer: "Zed Works", productName: "Plain", materialFamily: "Egyéb" });

  // 2: filler rows that only shift the ids of the later rows (two spools of one purchase, notes, sources, documents)
  ids.filler = createProfile({ manufacturer: "Filler Co", productName: "Filler", materialFamily: "PLA" });
  purchase({
    purchasedAt: "2025-12-01",
    seller: "Filler Shop",
    items: [
      { profileId: ids.filler, quantity: 1, unitPrice: 10 },
      { profileId: ids.filler, quantity: 1, unitPrice: 11 },
    ],
  });
  for (let i = 0; i < 4; i++) addNote(ids.filler, { body: `filler ${i}`, notedAt: "2025-12-02" });
  for (let i = 0; i < 6; i++)
    addSource(ids.filler, { url: null, title: `filler ${i}`, sourceType: "own", retrievedAt: null, excerpt: null });
  for (let i = 0; i < 3; i++)
    db.insert(schema.documents)
      .values({
        profileId: ids.filler,
        kind: "other",
        originalName: `f${i}.pdf`,
        storedName: `f${i}`,
        mime: "application/pdf",
        sizeBytes: 1,
      })
      .run();
  for (let i = 0; i < 4; i++)
    savePrintProfile(ids.filler, {
      name: `filler ${i}`,
      slicer: null,
      printer: null,
      nozzleDiameterMm: null,
      nozzleMaterial: null,
      version: null,
      notes: null,
    });
  for (let i = 0; i < 3; i++) addSpec(db, ids.filler, { key: `k${i}`, label: `Filler ${i}`, value: i });

  // 3: the rich profile
  const rich = createProfile(richValues());
  ids.rich = rich;
  const src1 = addSource(rich, {
    url: "https://example.com/rich/product",
    title: "Maker product page",
    sourceType: "manufacturer",
    retrievedAt: "2026-01-05",
    fields: ["nozzle_temp_min_c", "density"],
    excerpt: 'Printed at "230" C & above',
  });
  const src2 = addSource(rich, { url: null, title: "Seller listing", sourceType: "seller", retrievedAt: null, excerpt: null });
  const src3 = addSource(rich, {
    url: "https://example.com/rich/own",
    title: "x",
    sourceType: "own",
    retrievedAt: "2026-02-02",
    excerpt: null,
  });
  db.update(schema.sources)
    .set({ title: String(src3) })
    .where(eq(schema.sources.id, src3))
    .run(); // a title equal to its own id
  const src4 = addSource(rich, { url: null, title: "x", sourceType: "secondary", retrievedAt: "2026-02-03", excerpt: null });
  db.update(schema.sources).set({ title: null }).where(eq(schema.sources.id, src4)).run(); // the no-title branch
  const src5 = addSource(rich, {
    url: "https://example.com/rich/untitled",
    title: "x",
    sourceType: "email",
    retrievedAt: null,
    excerpt: null,
  });
  db.update(schema.sources).set({ title: null }).where(eq(schema.sources.id, src5)).run(); // a link title that falls back to the url
  const prov = (field: string, origin: string, sourceId: number | null) =>
    db.insert(schema.fieldProvenance).values({ profileId: rich, field, origin, sourceId }).run();
  prov("nozzleTempMinC", "manufacturer", src1); // a source with a link
  prov("bedTempMinC", "estimate", null); // the "≈" prefix
  prov("chamberTempMinC", "own", null);
  prov("fanMinPct", "seller", src2); // a source without a url
  prov("maxVolumetricFlowMm3s", "secondary", null);
  prov("dryingTempC", "email", src5); // a source with a url and no title: the link title is the url
  addSpec(
    db,
    rich,
    { key: "tensile", label: "Tensile strength", value: 48.5, unit: "MPa", testMethod: "ISO 527", origin: "manufacturer" },
    src1,
  );
  addSpec(db, rich, { key: "grade", label: "Grade", value: "Food contact" });
  addSpec(db, rich, { key: "density", label: "Density", value: 1.27, unit: "g/cm3", origin: "estimate" }, src2);
  for (const [name, mime, kind] of [
    ["photo.png", "image/png", "photo"],
    ["datasheet.pdf", "application/pdf", "tds"],
    ["other & more.pdf", "application/pdf", "other"],
  ] as const)
    db.insert(schema.documents)
      .values({ profileId: rich, kind, originalName: name, storedName: `s-${name}`, mime, sizeBytes: 2048 })
      .run();
  addNote(rich, { body: 'He said "hi" & left <b>now</b>\nsecond line', notedAt: "2026-02-01" });
  addNote(rich, { body: "same day, later id", notedAt: "2026-02-01" });
  addNote(rich, { body: "older note", notedAt: "2026-01-15" });
  savePrintProfile(rich, {
    name: "Fast & loose",
    slicer: "SliceX",
    printer: "PrinterA",
    nozzleDiameterMm: 0.4,
    nozzleMaterial: "hardened steel",
    version: "2.1",
    settings: { nozzle_temp_c: 240, speed: "fast", "layer height": 0.2 },
    origin: "manufacturer",
    notes: "multi\nline & <b>note</b>",
  });
  savePrintProfile(rich, {
    name: "Wide nozzle",
    slicer: null,
    printer: null,
    nozzleDiameterMm: 0.6,
    nozzleMaterial: null,
    version: null,
    notes: null,
  });
  savePrintProfile(rich, {
    name: "Brass only",
    slicer: null,
    printer: null,
    nozzleDiameterMm: null,
    nozzleMaterial: "brass",
    version: null,
    notes: null,
  });

  // purchases and spools of the rich profile (spool ids 3.. : spool 3 has the id of the profile)
  purchase({
    purchasedAt: "2026-01-10",
    seller: "Seller One",
    orderReference: "ORD-77",
    currency: "HUF",
    shippingTotal: 6,
    discountTotal: 3,
    sourceKind: "purchase_email",
    receivedAt: "2026-01-12",
    location: "Shelf A",
    items: [
      { profileId: rich, variant: "Teal 1 kg", quantity: 2, unitPrice: 20 }, // shipping and discount are computed shares
      { profileId: rich, quantity: 1, unitPrice: 25, shippingShare: 1.5, discountShare: 0.5 }, // known shares
    ],
  });
  purchase({ sourceKind: "web", items: [{ profileId: rich, quantity: 1 }] }); // no date, seller, order, price
  purchase({
    purchasedAt: "2025-11-20",
    seller: "Seller Two",
    orderReference: "ORD-78",
    items: [{ profileId: rich, variant: "Spare", quantity: 1, unitPrice: 30 }],
  });
  const spoolRows = db.select().from(schema.spools).where(eq(schema.spools.profileId, rich)).all();
  const [s3, s4, , s6, s7] = spoolRows.map((s) => s.id);
  // spool 3: every event type, positive and negative deltas, an estimate, a dry with and without hours, a status change
  event(s3, { type: "dry", at: "2026-01-15", dryTempC: 60, dryHours: 4, note: "oven & fan" });
  event(s3, { type: "measure", at: "2026-01-20", remainingG: 800 });
  event(s3, { type: "measure", at: "2026-02-01", remainingG: 700, isEstimate: true });
  event(s3, { type: "measure", at: "2026-02-10", remainingG: 760 });
  event(s3, { type: "print_use", at: "2026-02-20", usedG: 40, note: "Tartó" });
  event(s3, { type: "dry", at: "2026-02-25", dryTempC: 55 });
  event(s3, { type: "status", at: "2026-03-01", newStatus: "open" });
  event(s3, { type: "note", at: "2026-03-02", note: 'check the "label" & seal' });
  // spool 4: a sealed one with a location, storage, moisture and a note
  updSpool(s4, {
    status: "sealed",
    initialWeightG: 1000,
    location: "Shelf B",
    storageMethod: "Dry box",
    moistureState: "dry",
    notes: "keep <sealed>",
  });
  // spool 6 empty, spool 7 discarded
  updSpool(s6, { status: "empty", initialWeightG: 1000, remainingG: 0, remainingOrigin: "measured" });
  updSpool(s7, { status: "discarded", initialWeightG: 1000 });
  // a spool without a purchase: open, no weight at all (unmeasured stock), a print event without a remainder
  const s8 = newSpool(rich, { status: "open", openedAt: "2026-01-02", receivedAt: "2026-01-01", location: "Drawer" }).id;
  event(s8, { type: "print_use", at: "2026-01-03", usedG: 30, note: "Tartó" });

  // 4: the alt profile: the other side of every exclusive branch of the rich one
  const alt = createProfile({
    manufacturer: "Acme Filaments",
    brand: "Acme Filaments",
    productName: "Beta Basic",
    materialFamily: "Kompozit",
    materialNameRaw: "Kompozit",
    diameterMm: 2.85,
    abrasive: false,
    nozzleTempMinC: 200,
    bedTempMinC: 60,
    bedTempMaxC: 60,
    fanMaxPct: 80,
    dryingTempC: 50,
  });
  ids.alt = alt;
  db.update(schema.materialProfiles).set({ colorHex: "red" }).where(eq(schema.materialProfiles.id, alt)).run(); // not a hex: the family colour is used
  savePrintProfile(alt, {
    name: "Bare",
    slicer: null,
    printer: null,
    nozzleDiameterMm: null,
    nozzleMaterial: null,
    version: null,
    notes: null,
  });

  // 5: the seeded demo profiles (every row is a demo row)
  loadDemo();
  ids.demo = db
    .select({ id: schema.materialProfiles.id })
    .from(schema.materialProfiles)
    .where(eq(schema.materialProfiles.productName, "DEMO PLA Basic"))
    .get()!.id;

  // every timestamp the SQL defaults took from the real clock, replaced by a fixed value distinct per row
  const tables = db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`);
  for (const { name } of tables) {
    const cols = db.all<{ name: string }>(sql.raw(`pragma table_info("${name}")`)).map((c) => c.name);
    if (!cols.includes("id")) continue;
    const when = (shift: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', '2026-03-10 09:00:00', '+' || (id + ${shift}) || ' minutes')`;
    if (cols.includes("created_at")) db.run(sql.raw(`update "${name}" set created_at = ${when("0")}`));
    if (cols.includes("updated_at")) db.run(sql.raw(`update "${name}" set updated_at = ${when("90")}`));
    if (name === "audit_events") db.run(sql.raw(`update "${name}" set at = ${when("30")}`));
  }
}

describe("golden pins of the filament detail page", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("the fixtures are what the cells below assume", () => {
    // spool 3 belongs to profile 3: the hidden profileId and spoolId inputs carry the same number on purpose
    expect(ids.rich).toBe(3);
    const spool3 = getDb().select().from(schema.spools).where(eq(schema.spools.id, 3)).get();
    expect(spool3?.profileId).toBe(3);
  });

  for (const locale of ["en", "hu"] as const) {
    it(`the rich profile, ${locale}`, async () => {
      setSetting("language", locale);
      pin(`rich-${locale}`, await render(ids.rich));
    });
    it(`the minimal profile, ${locale}`, async () => {
      setSetting("language", locale);
      pin(`minimal-${locale}`, await render(ids.min));
    });
  }

  it("the alt profile (the other side of the exclusive branches)", async () => {
    setSetting("language", "en");
    pin("alt-en", await render(ids.alt));
  });

  it("the demo profile", async () => {
    setSetting("language", "en");
    pin("demo-en", await render(ids.demo));
  });

  it("a flash message: ok", async () => {
    setSetting("language", "en");
    pin("flash-ok-en", await render(ids.min, { ok: "Saved & done <1>" }));
  });

  it("a flash message: error", async () => {
    setSetting("language", "en");
    pin("flash-err-en", await render(ids.min, { err: "Could not save & retry" }));
  });
});
