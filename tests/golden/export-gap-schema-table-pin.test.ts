// Table-driven gap pin of the JSON import schema (src/server/export/import-schema.ts). A mutation run of the schema (191 mutants)
// left 20 loosenings that no cell refused:
//  1. a REQUIRED key that is missing was not refused (13 keys): profiles[].fields; technical_specs[].key, label and value;
//     sources[].ref; print_profiles[].name; purchases[].ref; items[].ref and profile_ref; spools[].code and profile_ref; events[].type
//     and at. One loop: a valid document, one of the 13 keys deleted in turn, a refusal that names exactly that path;
//  2. `null` was not pinned as accepted for four nullish fields: purchases[].purchased_at and seller, items[].unit_price,
//     spools[].initial_weight_g (`.optional()` in their place would refuse null). One loop: the valid document with each of them set
//     to null, an import without an error;
//  3. the default of an ABSENT key with a non-trivial value: profiles[].provenance is `{}`, the top-level purchases and spools are `[]`.
//     This cell parses with the schema itself (the facade does not re-export it) and reads the parsed result.
// The cells of 1 and 2 go through the facade importJsonExport, so they hold on the code before the split as well; the schema block is
// byte for byte the old block. NEW cells, no golden file: every expectation is written out. The existing fixture and goldens are
// untouched.
import { describe, expect, it } from "vitest";
import { tFor } from "@/i18n/core";
import { importJsonExport } from "@/server/export";
import { exportFileSchema } from "@/server/export/import-schema";

process.env.TZ = "UTC";
const en = tFor("en");

/** One valid document that uses every key of the table, with a real value in each nullish key of the table. */
const valid = () => ({
  format: "filament-catalog-export",
  version: 1,
  profiles: [
    {
      ref: 1,
      // a full identity (SKU, material, colour, diameter, weight): the second import of this profile is a sure match, so "skipped"
      fields: {
        manufacturer: "TableCo",
        brand: "TableBrand",
        product_name: "Table PLA",
        sku: "TBL-PLA",
        material_family: "PLA",
        material_name_raw: "PLA",
        color_name: "Black",
        diameter_mm: 1.75,
        net_weight_g: 1000,
      },
      provenance: {},
      technical_specs: [{ key: "k", label: "Label", value: 1 }],
      sources: [{ ref: 1, source_type: "own", title: "Source" }],
      notes: [],
      print_profiles: [{ name: "Print" }],
    },
  ],
  purchases: [
    {
      ref: 1,
      purchased_at: "2026-03-01",
      seller: "Table Shop",
      items: [{ ref: 1, profile_ref: 1, quantity: 1, unit_price: 5 }],
    },
  ],
  spools: [{ code: "TBL-1", profile_ref: 1, status: "sealed", initial_weight_g: 1000, events: [{ type: "note", at: "2026-03-01" }] }],
});

type Doc = ReturnType<typeof valid>;

/** Walks `path` (property names and array indexes) in a fresh valid document and applies `act` to the parent of the last step. */
const edit = (path: string[], act: (parent: Record<string, unknown>, key: string) => void): Doc => {
  const d = valid();
  let node: unknown = d;
  for (const step of path.slice(0, -1)) node = (node as Record<string, unknown>)[step];
  act(node as Record<string, unknown>, path[path.length - 1]);
  return d;
};

const REQUIRED = [
  "profiles.0.fields",
  "profiles.0.technical_specs.0.key",
  "profiles.0.technical_specs.0.label",
  "profiles.0.technical_specs.0.value",
  "profiles.0.sources.0.ref",
  "profiles.0.print_profiles.0.name",
  "purchases.0.ref",
  "purchases.0.items.0.ref",
  "purchases.0.items.0.profile_ref",
  "spools.0.code",
  "spools.0.profile_ref",
  "spools.0.events.0.type",
  "spools.0.events.0.at",
];

const NULLISH = ["purchases.0.purchased_at", "purchases.0.seller", "purchases.0.items.0.unit_price", "spools.0.initial_weight_g"];

describe("importJsonExport: the schema, table driven", () => {
  it("refuses a document with any one of the 13 required keys missing, and only that key", () => {
    expect(REQUIRED).toHaveLength(13);
    for (const path of REQUIRED) {
      const report = importJsonExport(
        edit(path.split("."), (parent, key) => {
          delete parent[key];
        }),
        en,
      );
      // exactly one issue, and it sits on the deleted key: no other rule refuses the document
      expect(report.errors, path).toHaveLength(1);
      expect(report.errors[0].startsWith(`${path}:`), `${path}: ${report.errors[0]}`).toBe(true);
      expect(report.created, path).toBe(0);
    }
  });

  it("accepts the valid document, then accepts null in each of the four nullish keys", () => {
    expect(NULLISH).toHaveLength(4);
    // the valid document itself: imported once (this is what makes every null variant below a clean "skipped" import)
    const first = importJsonExport(valid(), en);
    expect(first).toEqual({ created: 1, skipped: 0, spools: 1, purchases: 1, errors: [] });
    // A purchase of an existing profile is imported unless it is the same purchase (seller, order reference, date, currency,
    // total AND the same items, unit price included). A null date, a null seller or a null unit price makes it a different
    // purchase, so it is imported; a null spool weight is not part of the purchase: the same purchase. The spool of the document
    // has no purchase item: it is never imported (the profile exists already).
    const differentPurchase = { created: 0, skipped: 1, spools: 0, purchases: 1, errors: [] };
    const samePurchase = { created: 0, skipped: 1, spools: 0, purchases: 0, errors: [] };
    const expected: Record<string, typeof samePurchase> = {
      "purchases.0.purchased_at": differentPurchase,
      "purchases.0.seller": differentPurchase,
      "purchases.0.items.0.unit_price": differentPurchase,
      "spools.0.initial_weight_g": samePurchase,
    };
    for (const path of NULLISH) {
      const report = importJsonExport(
        edit(path.split("."), (parent, key) => {
          parent[key] = null;
        }),
        en,
      );
      // accepted by the schema: the profile is found again and skipped, with no issue
      expect(report, path).toEqual(expected[path]);
    }
  });

  it("refuses a profile `fields` that is not an object, with one issue on that key", () => {
    // an absent key is refused by the schema itself (zod 4 reports a missing key of any type); the TYPE is what a loosened
    // `z.unknown()` or `z.any()` would stop checking
    for (const value of [null, "text", 5, [1, 2]]) {
      const report = importJsonExport(
        edit(["profiles", "0", "fields"], (parent, key) => {
          parent[key] = value;
        }),
        en,
      );
      expect(report.errors, JSON.stringify(value)).toHaveLength(1);
      expect(report.errors[0].startsWith("profiles.0.fields:"), `${JSON.stringify(value)}: ${report.errors[0]}`).toBe(true);
      expect(report.created, JSON.stringify(value)).toBe(0);
    }
  });

  it("fills the default of an absent provenance, purchases and spools key", () => {
    const withoutDefaults = valid() as Record<string, unknown>;
    delete (withoutDefaults.profiles as Record<string, unknown>[])[0].provenance;
    delete withoutDefaults.purchases;
    delete withoutDefaults.spools;
    const parsed = exportFileSchema.parse(withoutDefaults);
    expect(parsed.profiles[0].provenance).toEqual({});
    expect(parsed.purchases).toEqual([]);
    expect(parsed.spools).toEqual([]);
  });
});
