// Last gap pin of the export module (src/server/export/): the pin gaps of csv.ts, json-export.ts, import-csv.ts and import-json.ts that
// mutants of the split survived, on the old src/server/export.ts as well (the block of every file is byte for byte the old block):
//  - a technical spec whose numeric value is 0, in the JSON export and in the profiles CSV (`valueNum ?? valueText`: 0 is a value, not
//    a missing one), once with a text value next to it and once without;
//  - the delimiter of parseCsv for a header that holds neither `,` nor `;` (a one-column file: the delimiter stays `,`, a later row
//    with a `;` is one cell) and for a header that holds only `;` (the delimiter is `;`);
//  - the cell trim of importProfilesCsv: a cell with spaces around a quote-prefixed formula text, where the formula guard
//    (`^'` before `=`) only works on the trimmed cell;
//  - an empty string url / retrieved_at / excerpt of a source in the JSON import: stored as null (a characterisation of the behaviour).
// Two groups of mutants have NO pin, because they are equivalent, not because they were missed:
//  - the brand fallback of the duplicate lookup (`brand ?? manufacturer`, CSV and JSON import): the lookup keeps only the set of the
//    normalised brand and manufacturer without the empty entry, so an empty brand and a brand equal to the manufacturer give the same set;
//  - `url` / `retrievedAt` / `excerpt` of an imported source, `?? null` against `|| null`: addSource parses the value with a schema that
//    turns an empty string into null, so the stored row is the same whichever of the two hands it over.
// NEW cells and NEW golden files; the existing fixture and goldens are untouched.
//
// The goldens were generated once with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-tail-pin.test.ts` on the head that holds
// the split, whose blocks are byte for byte the old blocks, so the same goldens are what the old code produces. They are never edited or
// regenerated.
import { describe, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { exportJson, exportProfilesCsv, importJsonExport, importProfilesCsv, parseCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "../helpers";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;
const en = tFor("en");

describe("export: the last pin gaps", () => {
  it("a spec with the numeric value 0 is exported as 0, in the JSON and in the CSV", () => {
    createProfile(profile({ manufacturer: "ZeroCo", brand: "ZeroBrand", productName: "Zero Spec", sku: "ZERO-1" }), undefined, {
      specs: [
        { key: "plain_zero", label: "Plain zero", value: 0, unit: "mm" },
        { key: "zero_text", label: "Zero with a text", value: 0 },
        { key: "other", label: "Other", value: 1.5 },
      ],
    });
    // a text value next to the number 0 (the number wins), written straight into the database
    getSqlite().prepare("UPDATE technical_specs SET value_text = 'nought' WHERE key = 'zero_text'").run();
    const json = exportJson(en) as unknown as { profiles: { technical_specs: unknown[] }[] };
    pinJson(GOLDEN_DIR, "export-gap-tail-zero-spec", { specs: json.profiles[0].technical_specs, csv: exportProfilesCsv() });
  });

  it("parseCsv: a header without a delimiter keeps the comma, a header with only a semicolon takes it", () => {
    pinJson(GOLDEN_DIR, "export-gap-tail-delimiter", {
      "one column, a later row with a semicolon": parseCsv("name\na;b"),
      "one column, a later row with a comma": parseCsv("name\na,b"),
      "semicolon header only": parseCsv("a;b\n1;2"),
    });
  });

  it("importProfilesCsv: the cell is trimmed before the formula guard", () => {
    // the cells with spaces around the quote-prefixed texts: a quote before `=` is the guard of the export and goes away
    const csv = [
      "product_name,manufacturer,material_family,material_name_raw,diameter_mm,net_weight_g,sku,color_name",
      "  Padded Product  ,TrimCo,PLA,PLA,1.75,1000,  '=1+1  ,  Padded Colour  ",
      "Plain Product,TrimCo,PLA,PLA,1.75,1000,'=2+2,",
    ].join("\n");
    const report = importProfilesCsv(csv, en);
    const profiles = getDb()
      .select()
      .from(schema.materialProfiles)
      .all()
      .filter((p) => p.manufacturer === "TrimCo")
      .map((p) => ({ manufacturer: p.manufacturer, productName: p.productName, sku: p.sku, colorName: p.colorName }));
    pinJson(GOLDEN_DIR, "export-gap-tail-csv-trim", { report, profiles });
  });

  it("importJsonExport: an empty url, retrieved_at and excerpt of a source are stored as null", () => {
    const doc = {
      format: "filament-catalog-export",
      version: 1,
      profiles: [
        {
          ref: 1,
          fields: {
            manufacturer: "EmptyCo",
            brand: "EmptyBrand",
            product_name: "Empty Source",
            material_family: "PLA",
            material_name_raw: "PLA+",
            color_name: "Black",
            diameter_mm: 1.75,
            net_weight_g: 1000,
          },
          sources: [
            { ref: 1, url: "", title: "Empty strings", source_type: "own", retrieved_at: "", excerpt: "" },
            { ref: 2, url: null, title: "Nulls", source_type: "own", retrieved_at: null, excerpt: null },
            { ref: 3, title: "Missing", source_type: "own" },
          ],
        },
      ],
      purchases: [],
      spools: [],
    };
    const report = importJsonExport(doc, en);
    const sources = getDb()
      .select()
      .from(schema.sources)
      .all()
      .map((s) => ({ title: s.title, url: s.url, retrievedAt: s.retrievedAt, excerpt: s.excerpt }));
    pinJson(GOLDEN_DIR, "export-gap-tail-empty-source", { report, sources });
  });
});
