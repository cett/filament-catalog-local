// Third gap pin of importJsonExport (src/server/export/import-json.ts): the identity the JSON import hands to the duplicate lookup, and
// the empty text of a technical spec. Mutants of the lookup call survived the earlier pins:
//  - the BRAND key (a profile that shares only the brand with a stored one must match), the MANUFACTURER key (only the manufacturer
//    shared), the SKU (the same SKU under another name matches, another SKU under the same name does not) and the raw material NAME
//    (the stored name, not the family, decides: the same name matches, another name of the same family does not);
//  - the value of a technical spec that is an empty text: it is a value (only `null` is skipped).
// The cases use one stored profile each, with names of their own, so that no case can match the profile of another. NEW cells and a NEW
// golden file; the existing fixture and goldens are untouched.
//
// The golden was generated once with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-import-json-match-pin.test.ts` on the
// head that holds src/server/export/import-json.ts, whose block is byte for byte the old block of src/server/export.ts, so the same
// golden is what the old code produces. It is never edited or regenerated.
import { describe, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "../helpers";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;
const en = tFor("en");

const doc = (profiles: unknown[]) => ({ format: "filament-catalog-export", version: 1, profiles, purchases: [], spools: [] });
let ref = 0;
const entry = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  ref: ++ref,
  fields: {
    material_family: "PLA",
    material_name_raw: "PLA+",
    color_name: "Black",
    diameter_mm: 1.75,
    net_weight_g: 1000,
    ...fields,
  },
  ...extra,
});

describe("importJsonExport: the identity of the duplicate lookup", () => {
  it("pins the brand, manufacturer, SKU and raw material name keys and an empty spec value", () => {
    // one stored profile per case; no SKU unless the case is about the SKU
    const stored = (manufacturer: string, brand: string, productName: string, sku: string | null = null) =>
      createProfile(profile({ manufacturer, brand, productName, sku, materialFamily: "PLA", materialNameRaw: "PLA+" }));
    stored("MakerA", "BrandA", "Prod A");
    stored("MakerB", "BrandB", "Prod B");
    stored("MakerC", "BrandC", "Prod C", "C-1");
    stored("MakerD", "BrandD", "Prod D");
    const one = (name: string, p: unknown) => [name, importJsonExport(doc([p]), en)] as const;
    const reports = Object.fromEntries([
      one(
        "brand shared, manufacturer new: matches, skipped",
        entry({ manufacturer: "OtherMakerA", brand: "BrandA", product_name: "Prod A" }),
      ),
      one(
        "manufacturer shared, brand new: matches, skipped",
        entry({ manufacturer: "MakerB", brand: "OtherBrandB", product_name: "Prod B" }),
      ),
      one(
        "same SKU, another name: matches, skipped",
        entry({ manufacturer: "MakerC", brand: "BrandC", product_name: "Another C", sku: "C-1" }),
      ),
      one("another SKU, same name: new", entry({ manufacturer: "MakerC", brand: "BrandC", product_name: "Prod C", sku: "C-2" })),
      one("same raw material name: matches, skipped", entry({ manufacturer: "MakerD", brand: "BrandD", product_name: "Prod D" })),
      one(
        "another raw material name, same family: new",
        entry({ manufacturer: "MakerD", brand: "BrandD", product_name: "Prod D", material_name_raw: "Silk PLA" }),
      ),
      one(
        "an empty spec value is a value, a null one is skipped",
        entry(
          { manufacturer: "SpecMaker", brand: "SpecBrand", product_name: "Spec PLA" },
          {
            technical_specs: [
              { key: "empty", label: "Empty text", value: "" },
              { key: "none", label: "Null value", value: null },
              { key: "text", label: "A text", value: "soft" },
            ],
          },
        ),
      ),
    ]);
    const db = getDb();
    const profiles = db
      .select()
      .from(schema.materialProfiles)
      .all()
      .map((p) => ({
        manufacturer: p.manufacturer,
        brand: p.brand,
        productName: p.productName,
        sku: p.sku,
        materialNameRaw: p.materialNameRaw,
      }));
    const specs = db
      .select()
      .from(schema.technicalSpecs)
      .all()
      .map((s) => ({ key: s.key, label: s.label, valueNum: s.valueNum, valueText: s.valueText }));
    pinJson(GOLDEN_DIR, "export-gap-import-json-match", { reports, profiles, specs });
  });
});
