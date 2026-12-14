// Pin of the INPUT side of src/server/export.ts (importProfilesCsv and importJsonExport), written on the code BEFORE the file is
// split into a folder. Written once by UPDATE_GOLDEN=1 and never edited. The output side is pinned in export-output-pin.test.ts,
// the round trip in export-roundtrip-pin.test.ts.
//
// Goldens (JSON, byte compared): export-input-schema (every schema failure of the JSON import, no database write),
// export-input-csv (the CSV import reports in both languages plus the state after them), export-input-json (the JSON import
// reports in both languages plus the state after them). SQL default timestamps are rewritten to "<sql-now>" (db-dump.ts), the
// clock is fixed. TZ is UTC.
//
// Branches NOT reachable by data (named): `?? ""` after `translateError(...)[0]` in importJsonExport (the translated list of a
// failed profile check is never empty). In parseCsv `split(...)[0] ?? ""` is the same kind of guard (split always returns one
// element). Equivalent mutants (no data can show them; named): the `asc` default of `orderBy(S.purchases.id)`; the `\r\n` skip
// in parseCsv (the empty row the `\n` would start is dropped by the blank-row rule anyway); `raw === "" ? null : raw` in
// importProfilesCsv (profileInputSchema turns an empty text into null itself); a `sourceId: null` next to the origin in the
// imported provenance (an absent source id is stored as null).
//
// Fixture holes designed in: a profile that matches an existing one (what is skipped), an invalid profile (its ref in the error),
// an unknown field, an invalid origin, children by ref (a source ref used by a spec, a purchase item ref used by a spool), a spool
// code that is already taken, a reference to a profile that was skipped or never existed, a purchase whose items all belong to
// a skipped profile, a spec of null, a 700-character excerpt (cut to 600), more than 10 schema issues (only 10 listed), more than
// 2000 CSV rows (only 2000 read), a semicolon CSV, a short CSV row, an unknown CSV column, a leading `'=` in a CSV cell.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tFor } from "@/i18n/core";
import { importJsonExport, importProfilesCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { profile } from "../helpers";
import { FIXED_CLOCK, dumpAll, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;
const hu = tFor("hu");
const en = tFor("en");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

const doc = (over: Record<string, unknown> = {}) => ({
  format: "filament-catalog-export",
  version: 1,
  profiles: [],
  purchases: [],
  spools: [],
  ...over,
});
const HEAD = "manufacturer,brand,product_name,sku,material_family,material_name_raw,color_name,diameter_mm [mm],net_weight_g [g]";
const csvRow = (o: Record<string, string> = {}) => {
  const base = { m: "CsvCo", b: "CsvBrand", p: "Csv PLA", s: "CSV-1", f: "PLA", n: "PLA", c: "Black", d: "1.75", w: "1000", ...o };
  return [base.m, base.b, base.p, base.s, base.f, base.n, base.c, base.d, base.w].join(",");
};

describe("importJsonExport: refusals", () => {
  it("pins every schema failure, listing at most 10 issues", () => {
    const manyBad = doc({ profiles: Array.from({ length: 12 }, () => ({})) });
    pinJson(GOLDEN_DIR, "export-input-schema", {
      "not an object (null)": importJsonExport(null),
      "not an object (text)": importJsonExport("nope"),
      "an array": importJsonExport([]),
      "wrong format": importJsonExport({ ...doc(), format: "other" }),
      "wrong version": importJsonExport({ ...doc(), version: 2 }),
      "no profiles key": importJsonExport({ format: "filament-catalog-export", version: 1 }),
      "a profile without ref and fields": importJsonExport(doc({ profiles: [{}] })),
      "a source without a type": importJsonExport(doc({ profiles: [{ ref: 1, fields: {}, sources: [{ ref: 1 }] }] })),
      "a spool with an unknown status": importJsonExport(doc({ spools: [{ code: "X", profile_ref: 1, status: "lost", events: [] }] })),
      "twelve bad profiles list only ten issues": importJsonExport(manyBad),
      "empty document is accepted": importJsonExport(doc()),
    });
    expect(importJsonExport(manyBad).errors).toHaveLength(10);
    // no row was written by any refusal
    expect(Object.values(dumpAll().counts).reduce((a, b) => a + b, 0)).toBe(1); // the audit line of the empty import
  });
});

describe("importProfilesCsv", () => {
  it("pins the reports in both languages and the state they leave", () => {
    const existing = createProfile(
      profile({ manufacturer: "CsvCo", brand: "CsvBrand", productName: "Known PLA", sku: "CSV-KNOWN", colorName: "White" }),
    );
    const longHead = HEAD + ",unknown_column";
    const out: Record<string, unknown> = {
      "empty text": importProfilesCsv("", en),
      "empty text hu": importProfilesCsv("", hu),
      "header only": importProfilesCsv(HEAD, en),
      "no product_name column": importProfilesCsv("manufacturer,brand\nA,B", en),
      "no product_name column hu": importProfilesCsv("manufacturer,brand\nA,B", hu),
    };
    // rows: new profile (a quoted formula text, an unknown column, a bracketed unit), the profile that already exists (skipped),
    // the same new row again inside the same file (it matches the profile just created: skipped), an invalid row (diameter text),
    // an invalid row with more than three messages, a short row (cells missing)
    const rows = [
      longHead,
      csvRow({ s: "'=1+1" }) + ",ignored",
      csvRow({ p: "Known PLA", s: "CSV-KNOWN", c: "White" }) + ",x",
      csvRow({ s: "'=1+1" }) + ",ignored",
      csvRow({ p: "Bad diameter", s: "CSV-BAD", d: "abc" }) + ",x",
      csvRow({ p: "Many problems", s: "CSV-MANY", d: "abc", w: "xyz", f: "", n: "", c: "" }) + ",x",
      csvRow({ b: "", p: "No brand PLA", s: "CSV-NB" }),
      csvRow({ p: "Known PLA", s: "CSV-KNOWN", c: "Orange" }),
      "CsvCo,CsvBrand,Short PLA,CSV-SHORT",
    ];
    out["mixed rows (en)"] = importProfilesCsv(rows.join("\n"), en);
    out["same rows again (hu): everything new is now skipped"] = importProfilesCsv(rows.join("\r\n"), hu);
    // a semicolon file with a BOM and no unit marks in the header
    out["semicolon file"] = importProfilesCsv(
      "﻿manufacturer;brand;product_name;sku;material_family;material_name_raw;color_name;diameter_mm;net_weight_g\nSemiCo;SemiBrand;Semi PLA;SEMI-1;PLA;PLA;Red;2.85;750",
      en,
    );
    // only 2000 rows are read: 2002 invalid rows give exactly 2000 errors, the last one names row 2001
    const bad = Array.from({ length: 2002 }, () => csvRow({ d: "abc" }));
    const capped = importProfilesCsv([HEAD, ...bad].join("\n"), en);
    out["2002 invalid rows: capped"] = {
      created: capped.created,
      skipped: capped.skipped,
      errors: capped.errors.length,
      first: capped.errors[0],
      last: capped.errors.at(-1),
    };
    out["state"] = { existing, ...dumpAll() };
    pinJson(GOLDEN_DIR, "export-input-csv", out);
    expect(capped.errors).toHaveLength(2000);
  });
});

describe("importJsonExport: the merge", () => {
  it("pins the reports in both languages and the state they leave", () => {
    // profile A exists already (matches: skipped, together with everything that hangs on it)
    const a = createProfile(profile({ manufacturer: "JsonCo", brand: "JsonBrand", productName: "Json A", sku: "J-A", colorName: "Teal" }));
    // takes the code FC-0001, so the imported spool with that code must get the next free one
    addSpool(a, { status: "sealed", initialWeightG: 1000 } as Parameters<typeof addSpool>[1]);
    const f = (o: Record<string, unknown>) => ({
      manufacturer: "JsonCo",
      brand: "JsonBrand",
      product_name: "Json B",
      sku: "J-B",
      material_family: "PLA",
      material_name_raw: "PLA",
      color_name: "Green",
      diameter_mm: 1.75,
      net_weight_g: 1000,
      ...o,
    });
    const long = "x".repeat(700);
    const document = doc({
      profiles: [
        {
          ref: 10,
          fields: f({ product_name: "Json A", sku: "J-A", color_name: "Teal" }),
          sources: [{ ref: 100, source_type: "own", title: "skipped source" }],
          notes: [{ body: "skipped note", noted_at: "2026-01-01" }],
        },
        {
          ref: 20,
          is_demo: true,
          fields: f({ unknown_field_x: 5, bed_temp_min_c: 0, finish: "matt" }),
          provenance: {
            color_name: { origin: "own" },
            finish: { origin: "invented" },
            not_a_field: { origin: "own" },
            bed_temp_min_c: { origin: "seller", source_ref: 5 },
          },
          technical_specs: [
            { key: "k1", label: "From a source", value: 3.5, unit: "MPa", test_method: "ISO", origin: "manufacturer", source_ref: 201 },
            { key: "k2", label: "A text", value: "soft", origin: "invented", source_ref: 999 },
            { key: "k3", label: "No value", value: null },
            { key: "k4", label: "Zero", value: 0, source_ref: 0 },
          ],
          sources: [
            {
              ref: 201,
              url: "https://example.test/b",
              title: "B datasheet",
              source_type: "manufacturer",
              retrieved_at: "2026-02-01T10:00:00Z",
              fields: ["color_name"],
              excerpt: long,
            },
            { ref: 202, source_type: "blog", title: "", url: null },
            { ref: 203, url: "not a url at all", title: "Bad source", source_type: "seller" },
          ],
          notes: [
            { body: "one", noted_at: "2026-02-02" },
            { body: "two", noted_at: "2026-02-03" },
          ],
          print_profiles: [
            { name: "Fast", nozzle_diameter_mm: 0.6, settings: { a: 1 }, origin: "estimate" },
            { name: "Odd origin", origin: "invented", settings: {} },
          ],
        },
        { ref: 30, fields: f({ product_name: "Json C", sku: "J-C", diameter_mm: "abc" }) },
        { ref: 40, fields: f({ product_name: "Json D", sku: "J-D", color_name: "Pink" }) },
        { ref: 60, fields: f({ product_name: "Json A", sku: "J-A", color_name: "Orange" }) },
        { ref: 50, fields: f({ product_name: "Json E", sku: "J-E", color_name: "Gold", brand: null }) },
      ],
      purchases: [
        {
          ref: 1,
          purchased_at: "2026-02-10",
          seller: "Json Shop",
          currency: "HUF",
          source_kind: "web",
          items: [
            { ref: 301, profile_ref: 20, quantity: 2, unit_price: 0 },
            { ref: 302, profile_ref: 10, quantity: 1, unit_price: 9 },
            { ref: 303, profile_ref: 40, quantity: 1, variant: "v", shipping_share: 1, discount_share: 0.5 },
          ],
        },
        {
          ref: 2,
          currency: "HUF",
          source_kind: "manual",
          items: [
            { ref: 304, profile_ref: 10, quantity: 1 },
            { ref: 306, profile_ref: 40, quantity: 3 },
          ],
        },
        { ref: 3, is_demo: true, currency: "HUF", source_kind: "manual", items: [{ ref: 305, profile_ref: 777, quantity: 1 }] },
      ],
      spools: [
        {
          code: "FC-0001",
          profile_ref: 20,
          purchase_item_ref: 301,
          status: "open",
          initial_weight_g: 1000,
          remaining_g: 0,
          remaining_origin: "measured",
          events: [{ type: "measure", at: "2026-02-11", remaining_g: 0, is_estimate: false }],
        },
        {
          code: "J-FREE",
          profile_ref: 40,
          purchase_item_ref: 303,
          status: "sealed",
          remaining_g: 400,
          remaining_origin: "other",
          is_demo: true,
          events: [{ type: "dry", at: "2026-02-12", dry_temp_c: 55, dry_hours: 0, note: "n", is_estimate: true }],
        },
        {
          code: "J-NONE",
          profile_ref: 20,
          purchase_item_ref: 302,
          status: "sealed",
          remaining_g: null,
          remaining_origin: "measured",
          events: [],
        },
        { code: "J-DUP", profile_ref: 20, status: "sealed", events: [] },
        { code: "J-DUP", profile_ref: 40, status: "sealed", events: [] },
        { code: "J-SKIP", profile_ref: 10, status: "sealed", events: [] },
        { code: "J-GONE", profile_ref: 888, status: "sealed", events: [] },
      ],
    });
    const first = importJsonExport(document, en);
    const second = importJsonExport(document, hu);
    pinJson(GOLDEN_DIR, "export-input-json", { first, second, state: dumpAll() });
    // ref 60 shares the SKU of the stored profile A but has another colour: the matcher is unsure, so it is skipped and counted
    // as uncertain (it used to be created as a fourth new profile)
    expect(first.created).toBe(3);
    expect(first.uncertain).toEqual({ count: 1, names: ["Json A"] });
  });
});
