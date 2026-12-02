// Second gap pin of importProfilesCsv (src/server/export/import-csv.ts), added after the CSV import was split out, for the seven
// mutants that survived export-gap-import-pin.test.ts on the old code as well:
//  1. the BRAND key of the lookup: a row whose brand is shared with an existing profile but whose manufacturer is not must match
//     (the brand replaced by the manufacturer would create a duplicate);
//  2. the material of the lookup is the raw material NAME, not the family: a row whose two differ must match a profile by the name;
//  3. the header text is case sensitive: `PRODUCT_NAME` stays an unknown column;
//  4. the quote guard strip is anchored to the start of the cell: `a'=b` keeps its apostrophe;
//  5. the error text of a row lists at most three messages: a row with five faults;
//  6. the default locale of the `t` parameter: calls without a `t`;
//  7. a whitespace-only line before the header is the header line (it is not trimmed away before the parse).
// NEW cells and a NEW golden file; the existing fixture and goldens are untouched.
//
// The golden was generated once with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-import-cells-pin.test.ts` on the head
// that holds src/server/export/import-csv.ts. The block of import-csv.ts is byte for byte the block of the old src/server/export.ts
// (only the import lines differ), so the same golden is what the old code produces. It is never edited or regenerated.
import { describe, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { importProfilesCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "../helpers";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;
const en = tFor("en");

describe("importProfilesCsv: the lookup keys, the header and the error text", () => {
  it("pins the brand key, the material name, the header case, the strip anchor, the error cap, the default locale and the first line", () => {
    // one existing profile: its brand is shared with the rows below, its manufacturer is not; the family and the raw name differ
    createProfile(
      profile({
        manufacturer: "OldMaker",
        brand: "SharedBrand",
        productName: "Shared PLA",
        sku: null,
        materialFamily: "PLA",
        materialNameRaw: "PLA+",
        colorName: "Black",
        diameterMm: 1.75,
        netWeightG: 1000,
      }),
    );
    const head = "manufacturer,brand,product_name,material_family,material_name_raw,color_name,diameter_mm,net_weight_g";
    const reports = {
      // 1. only the brand is shared; the material is the stored name, so the row is the same product: skipped
      "brand shared, manufacturer new: matches, skipped": importProfilesCsv(
        `${head}\nNewMaker,SharedBrand,Shared PLA,PLA,PLA+,Black,1.75,1000`,
        en,
      ),
      // 2. the family is the same, the raw name is another one: a different product, created (with the family as the lookup it would match)
      "same family, another material name: new": importProfilesCsv(
        `${head}\nOldMaker,SharedBrand,Shared PLA,PLA,Silk PLA,Black,1.75,1000`,
        en,
      ),
      // 3. an upper case header is not the column: there is no product_name column
      "upper case header": importProfilesCsv("PRODUCT_NAME,manufacturer\nCase PLA,CaseCo", en),
      // 4. the apostrophe in the middle of the cell stays, the one at the start goes
      "apostrophe in the middle": importProfilesCsv(
        "manufacturer,brand,product_name,material_family,description\nQCo,QBrand,Q Mid,PLA,a'=b",
        en,
      ),
      // 5. five faults in one row: the text lists three of them
      "five faults in a row": importProfilesCsv("manufacturer,product_name,material_family,diameter_mm,net_weight_g\n,,,abc,def", en),
      // 6. no `t` argument: the default locale text
      "default locale, no rows": importProfilesCsv(""),
      "default locale, no column": importProfilesCsv("manufacturer\nMissing Co"),
      // 7. a first line of spaces is the header line: no product_name column
      "spaces before the header": importProfilesCsv("   \nproduct_name,manufacturer\nLead PLA,LeadCo", en),
    };
    const profiles = getDb()
      .select()
      .from(schema.materialProfiles)
      .all()
      .map((p) => ({
        manufacturer: p.manufacturer,
        brand: p.brand,
        productName: p.productName,
        materialFamily: p.materialFamily,
        materialNameRaw: p.materialNameRaw,
        description: p.description,
      }));
    pinJson(GOLDEN_DIR, "export-gap-import-cells", { reports, profiles });
  });
});
