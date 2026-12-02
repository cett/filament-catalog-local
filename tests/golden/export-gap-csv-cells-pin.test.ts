// Gap pin of csvCell and parseCsv (src/server/export/csv.ts), added after the CSV code was split out, for the twelve mutants that
// survived the earlier pins on the old code as well:
//  - the formula-injection guard of csvCell: a string that starts with `-`, `@`, `+`, a TAB or a CR (one cell each), and a NEGATIVE NUMBER,
//    which must not get the quote prefix (the `typeof v === "string"` test);
//  - the quoting triggers of csvCell: a cell with a LF, with a CR, with a comma and with a double quote, each alone so the others cannot mask it;
//  - parseCsv: a file whose first line is semicolon delimited and whose later rows have more commas than semicolons (the first
//    line alone must decide the delimiter), a `""` directly before a delimiter inside a quoted cell, and a quote in the middle of
//    an unquoted cell.
// NEW cells and NEW golden files; the existing fixture and goldens are untouched.
//
// The goldens were generated once with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-csv-cells-pin.test.ts` on the head
// that holds src/server/export/csv.ts. The block of csv.ts is byte for byte the block of the old src/server/export.ts (checked line
// by line), so the same goldens are what the old code produces. They are never edited or regenerated.
import { describe, it } from "vitest";
import { getSqlite } from "@/db/client";
import { exportProfilesCsv, parseCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "../helpers";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

describe("CSV cells", () => {
  it("the profiles CSV: formula guard and quoting triggers, one cell each", () => {
    const texts: [string, string][] = [
      ["Guard Minus", "-minus"],
      ["Guard At", "@at"],
      ["Guard Plus", "+plus"],
      ["Guard Tab", "\ttab"],
      ["Guard Cr", "\rcr"],
      ["Trigger Lf", "first\nsecond"],
      ["Trigger Cr", "first\rsecond"],
      ["Trigger Comma", "first,second"],
      ["Trigger Quote", 'say "hi"'],
      ["Plain", "plain text"],
    ];
    const sqlite = getSqlite();
    for (const [name, description] of texts) {
      const id = createProfile(profile({ manufacturer: "CellCo", brand: "CellBrand", productName: name, sku: name }));
      // written straight into the database: the input schema trims a leading TAB or CR
      sqlite.prepare("UPDATE material_profiles SET description = ? WHERE id = ?").run(description, id);
    }
    // a negative number is a number, not a string: no quote prefix
    const neg = createProfile(profile({ manufacturer: "CellCo", brand: "CellBrand", productName: "Negative", sku: "NEG" }));
    sqlite.prepare("UPDATE material_profiles SET bed_temp_min_c = -5 WHERE id = ?").run(neg);
    pinJson(GOLDEN_DIR, "export-gap-csv-cells", { profiles: exportProfilesCsv() });
  });

  it("parseCsv: the first line decides, a doubled quote before a delimiter, a quote in the middle of a cell", () => {
    pinJson(GOLDEN_DIR, "export-gap-parse-csv", {
      "LF only, semicolon first line, later rows with commas": parseCsv("a;b\n1,2,3,4\n5,6,7,8"),
      "doubled quote before a delimiter in a quoted cell": parseCsv('x,y\n"a"",b",c'),
      "a quote in the middle of an unquoted cell": parseCsv('x,y\nab"c,d",e'),
    });
  });
});
