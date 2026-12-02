// Gap pin of importProfilesCsv (src/server/export.ts), added before the CSV import is split out. The cells of
// export-input-pin.test.ts match an existing profile by SKU and by a changed colour only, so the mutants below survived: each of the
// four compared attributes (colour, material, diameter, weight) dropped from the match, the manufacturer replaced by the brand in the
// match, the header text not trimmed, a cell not trimmed, and a `'` kept in front of `-` or `@` (only `'=` was pinned). This file
// closes those holes with NEW cells and a NEW golden file; the existing fixture and goldens are untouched.
//
// Written once on the code BEFORE the split, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-import-pin.test.ts`, and
// never edited or regenerated.
//
// Equivalent mutants named: `{ ...report, errors }` against a fresh zero report on the empty-file path (the report is still all
// zero there), `getDb()` against the `db` already in hand, `createProfile(v, undefined, ...)` against `{}` (a default parameter),
// `String(v.brand ?? v.manufacturer)` against `String(v.brand)` (the schema fills the brand), and `raw === "" ? null : raw`
// (the input schema turns an empty text into null itself).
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

const HEAD = "manufacturer,brand,product_name,material_family,material_name_raw,color_name,diameter_mm,net_weight_g";
const row = (o: Record<string, string> = {}) => {
  const b = { m: "MatchCo", b: "MatchBrand", p: "Match PLA", f: "PLA", n: "PLA", c: "Black", d: "1.75", w: "1000", ...o };
  return [b.m, b.b, b.p, b.f, b.n, b.c, b.d, b.w].join(",");
};

describe("importProfilesCsv: the match and the cell clean-up", () => {
  it("pins each compared attribute, the header and cell trim and the quote guard", () => {
    // the existing profile has no SKU: only the name, the brand keys and the four attributes decide
    createProfile(profile({ manufacturer: "MatchCo", brand: "MatchBrand", productName: "Match PLA", sku: null }));
    const one = (name: string, line: string, head = HEAD) => [name, importProfilesCsv(`${head}\n${line}`, en)] as const;
    const reports = Object.fromEntries([
      one("identical: matches, skipped", row()),
      one("another colour: new", row({ c: "White" })),
      one("another material: new", row({ f: "PETG", n: "PETG" })),
      one("another diameter: new", row({ d: "2.85" })),
      one("another weight: new", row({ w: "750" })),
      one("another brand, same manufacturer: matches, skipped", row({ b: "OtherBrand" })),
      one("header and cell with spaces", "  Spaced PLA  ,SpaceCo,SpaceBrand,PLA", " product_name ,manufacturer ,brand ,material_family"),
      one(
        "a quote before a formula character",
        [
          "QCo,QBrand,Q One,PLA,'=eq",
          "QCo,QBrand,Q Two,PLA,'+plus",
          "QCo,QBrand,Q Three,PLA,'-dash",
          "QCo,QBrand,Q Four,PLA,'@at",
          "QCo,QBrand,Q Five,PLA,'plain",
        ].join("\n"),
        "manufacturer,brand,product_name,material_family,description",
      ),
    ]);
    const profiles = getDb()
      .select()
      .from(schema.materialProfiles)
      .all()
      .map((p) => ({
        manufacturer: p.manufacturer,
        brand: p.brand,
        productName: p.productName,
        colorName: p.colorName,
        materialNameRaw: p.materialNameRaw,
        diameterMm: p.diameterMm,
        netWeightG: p.netWeightG,
        description: p.description,
      }));
    pinJson(GOLDEN_DIR, "export-gap-import", { reports, profiles });
  });
});
