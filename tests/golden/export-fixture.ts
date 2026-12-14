// The rich fixture of the export pins (src/server/export.ts): neutral names only. Built through the real server functions, so the
// rows are the ones a user's data would have. Holes the earlier slices had are designed in:
//  - a value of 0 (bedTempMinC 0, a unit price of 0): `!= null` against truthy;
//  - a list of exactly one (one note, one print profile, one source) next to a list of two;
//  - a stored empty string (a field written straight into the database, which the input schema would turn into null);
//  - a text with a quote, an ampersand, angle brackets, a comma and a newline; a text with a leading `=` (formula injection);
//  - one profile per kind: rich (every optional block), alt (other origins, no children), minimal (required fields only), demo.
import { getSqlite } from "@/db/client";
import { createProfile, addNote, addSource, savePrintProfile, type ProfileValues } from "@/server/profiles";
import { addSpool, addSpoolEvent, createPurchase } from "@/server/stock";
import { profile } from "../helpers";

const spool = (v: object) => v as Parameters<typeof addSpool>[1];
const event = (v: object) => v as Parameters<typeof addSpoolEvent>[1];
const purchase = (v: object) => createPurchase(v as Parameters<typeof createPurchase>[0]);

export const AWKWARD = 'Maker & <Sons>, "Quoted"\nSecond line';

export function buildExportFixture(): { rich: number; alt: number; minimal: number; demo: number } {
  const rich = createProfile(
    profile({
      manufacturer: AWKWARD,
      brand: "RichBrand",
      productName: "Rich PLA",
      sku: "=1+1",
      colorName: "Black",
      colorHex: "#101010",
      finish: "matt",
      description: 'first line\nsecond line, with a comma and a "quote"',
      nozzleTempMinC: 200,
      nozzleTempMaxC: 230,
      bedTempMinC: 0,
      bedTempMaxC: 60,
      abrasive: false,
    }),
    { nozzleTempMinC: { origin: "manufacturer" }, colorName: { origin: "own" }, bedTempMaxC: { origin: "estimate" } },
    {
      specs: [
        { key: "tensile", label: "Tensile strength", value: 52.5, unit: "MPa", testMethod: "ISO 527", origin: "manufacturer" },
        { key: "odour", label: "Odour", value: "none" },
      ],
    },
  );
  addSource(rich, {
    url: "https://example.test/rich",
    title: "Rich datasheet",
    sourceType: "manufacturer",
    retrievedAt: "2026-02-03T10:00:00Z",
    fields: ["nozzle_temp_min_c"],
    excerpt: "an excerpt",
  });
  // a provenance row and a spec that point at the source (the API sets no source id on a profile that does not exist yet), and a
  // spec that holds a number AND a text (the export prefers the number)
  const sqlite = getSqlite();
  const srcId = (sqlite.prepare("SELECT id FROM sources WHERE profile_id = ? ORDER BY id LIMIT 1").get(rich) as { id: number }).id;
  sqlite.prepare("UPDATE field_provenance SET source_id = ? WHERE profile_id = ? AND field = 'nozzleTempMinC'").run(srcId, rich);
  sqlite
    .prepare("UPDATE technical_specs SET source_id = ?, value_text = 'fifty-two' WHERE profile_id = ? AND key = 'tensile'")
    .run(srcId, rich);
  addNote(rich, { body: 'a note with "quotes", a comma\nand a newline', notedAt: "2026-02-04" });
  savePrintProfile(rich, {
    name: "Draft",
    slicer: "SlicerX",
    printer: "PrinterY",
    nozzleDiameterMm: 0.4,
    nozzleMaterial: "Steel",
    version: "v1",
    settings: { nozzle_temp_c: 215, fan_pct: 0 },
    origin: "own",
    notes: null,
  });
  const alt = createProfile(
    profile({
      manufacturer: "AltCo",
      brand: "AltBrand",
      productName: "Alt PETG",
      sku: "ALT-1",
      materialFamily: "PETG",
      colorName: "Blue",
      abrasive: true,
    }),
    { colorName: { origin: "seller" } },
    { specs: [{ key: "density", label: "Density", value: 1.27, unit: "g/cm3" }] },
  );
  // sources with a missing url or a missing title (the title is only null when written straight into the database)
  addSource(alt, { url: null, title: "Alt note", sourceType: "own", retrievedAt: null, fields: [], excerpt: null });
  const untitled = addSource(alt, {
    url: "https://example.test/alt",
    title: "temp",
    sourceType: "seller",
    retrievedAt: null,
    fields: [],
    excerpt: null,
  });
  getSqlite().prepare("UPDATE sources SET title = NULL WHERE id = ?").run(untitled);
  const minimal = createProfile(
    profile({ manufacturer: "MinCo", brand: "MinBrand", productName: "Min PLA", sku: "MIN-1", colorName: "Grey" }),
  );
  // a stored empty string: the input schema turns "" into null, so only a direct write can leave one
  getSqlite().prepare("UPDATE material_profiles SET sku = '' WHERE id = ?").run(minimal);
  const demo = createProfile(
    profile({ manufacturer: "DemoCo", brand: "DemoBrand", productName: "Demo PLA", sku: "DEMO-1", colorName: "Red" }),
    {},
    { isDemo: true },
  );

  // purchases: unit price 0 and a computed share, a given share; the second is a demo purchase with one item
  const p1 = purchase({
    purchasedAt: "2026-03-01",
    seller: AWKWARD,
    orderReference: "ORD-9",
    currency: "huf",
    shippingTotal: 6,
    discountTotal: 2,
    orderTotal: 41.5,
    sourceKind: "web",
    sourceReference: "https://example.test/o/9",
    notes: "purchase note, with comma",
    receivedAt: "2026-03-05",
    location: "Shelf 1",
    items: [
      { profileId: rich, variant: "Black", quantity: 2, unitPrice: 0 },
      { profileId: alt, variant: null, quantity: 1, unitPrice: 20, shippingShare: 1.5 },
    ],
  });
  createPurchase(
    { purchasedAt: "2026-03-02", seller: "Demo Shop", items: [{ profileId: demo, quantity: 1, unitPrice: 5 }] } as Parameters<
      typeof createPurchase
    >[0],
    { isDemo: true },
  );
  const [s1, s2] = p1.spoolIds;
  addSpoolEvent(s1, event({ type: "measure", at: "2026-03-10", remainingG: 900 }));
  addSpoolEvent(s1, event({ type: "print_use", at: "2026-03-11", usedG: 0, note: "Tartó" }));
  addSpoolEvent(s1, event({ type: "dry", at: "2026-03-12", dryTempC: 55, dryHours: 0, note: 'dried, "twice"' }));
  addSpoolEvent(s1, event({ type: "status", at: "2026-03-13", newStatus: "open", note: "opened" }));
  addSpoolEvent(s2, event({ type: "note", at: "2026-03-14", note: "only a note" }));
  // spools with their own fields: one open with a remaining of 0 and a stored empty location, one for the alt profile without a purchase
  const open = addSpool(
    rich,
    spool({ status: "open", initialWeightG: 1000, remainingG: 0, remainingOrigin: "measured", openedAt: "2026-03-15" }),
  );
  getSqlite().prepare("UPDATE spools SET location = '' WHERE id = ?").run(open.id);
  addSpool(alt, spool({ initialWeightG: 750, remainingG: 100, notes: "alt spool; with a semicolon" }));
  return { rich, alt, minimal, demo };
}

export type { ProfileValues };
