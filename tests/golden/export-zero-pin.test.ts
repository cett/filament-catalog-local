// Pin of the number 0 (and the empty text) in importJsonExport (src/server/export.ts), written on the code BEFORE the file is
// split into a folder. Written once by UPDATE_GOLDEN=1 and never edited. A second file of the input pin: export-input-pin.test.ts
// holds the merge cells; this one has its own database (own test file) and exists because `x ?? null` and `x || null` differ
// exactly for a falsy value, and the merge cells hold 0 in only a few places.
//
// Cell 1: EVERY optional number field of the import document is 0: purchases shipping_total, discount_total, order_total; items
// unit_price, shipping_share, discount_share; spools initial_weight_g, remaining_g; events delta_g, remaining_g, dry_temp_c,
// dry_hours (print profile nozzle_diameter_mm is the exception, see cell 1b). The stored value must be 0, never null (explicit asserts, plus the golden
// export-zero-state.json: the whole database after the import).
// The one field the schema below refuses 0 for is nozzle_diameter_mm (printProfileSchema: at least 0.1): the import then THROWS
// the ZodError out of the transaction (nothing is stored). Cell 1b pins today's message and the rollback; with `|| null` the 0
// would become null and the import would succeed, so that mutant is killed there.
// Cell 2: the same for the optional TEXT fields with the empty text "" (the stored value must stay "", not null), as far as the
// code below the schema keeps it: purchases, items, spools and events keep "" (asserted). The source and the print profile go
// through sourceSchema and printProfileSchema, which turn an empty text into null themselves (the golden export-zero-text-state
// shows the nulls).
//
// The mutant check: one `?? null` -> `|| null` mutant per occurrence of importJsonExport (lines 485 to 705 of export.ts, 32
// sites, scripted); 27 are killed by this file. The 5 survivors are equivalent (named, no data can show them):
// `url: s.url ?? null`, `retrievedAt: s.retrieved_at ?? null` and `excerpt: ... ?? null` (addSource parses them with
// sourceSchema, whose emptyToNull gives null for an empty text anyway), `srcMap.get(s.source_ref) ?? null` and
// `itemMap.get(s.purchase_item_ref) ?? null` (the maps hold database ids, which start at 1, so a found value is never falsy).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { importJsonExport } from "@/server/export";
import { FIXED_CLOCK, dumpAll, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

const fields = (o: Record<string, unknown>) => ({
  manufacturer: "ZeroCo",
  brand: "ZeroBrand",
  product_name: "Zero A",
  sku: "Z-A",
  material_family: "PLA",
  material_name_raw: "PLA",
  color_name: "Blue",
  diameter_mm: 1.75,
  net_weight_g: 1000,
  ...o,
});
const doc = (over: Record<string, unknown>) => ({ format: "filament-catalog-export", version: 1, ...over });
const rows = (sql: string) => getSqlite().prepare(sql).all() as Record<string, unknown>[];

describe("importJsonExport: the number 0 and the empty text", () => {
  it("stores 0 in every optional number field, never null", () => {
    const report = importJsonExport(
      doc({
        profiles: [
          {
            ref: 1,
            fields: fields({}),
          },
        ],
        purchases: [
          {
            ref: 1,
            shipping_total: 0,
            discount_total: 0,
            order_total: 0,
            items: [{ ref: 1, profile_ref: 1, quantity: 1, unit_price: 0, shipping_share: 0, discount_share: 0 }],
          },
        ],
        spools: [
          {
            code: "ZERO-1",
            profile_ref: 1,
            purchase_item_ref: 1,
            status: "open",
            initial_weight_g: 0,
            remaining_g: 0,
            events: [{ type: "dried", at: "2026-01-01", delta_g: 0, remaining_g: 0, dry_temp_c: 0, dry_hours: 0 }],
          },
        ],
      }),
    );
    expect(report).toEqual({ created: 1, skipped: 0, spools: 1, purchases: 1, errors: [] });

    expect(rows("SELECT shipping_total AS s, discount_total AS d, order_total AS o FROM purchases")).toEqual([{ s: 0, d: 0, o: 0 }]);
    expect(rows("SELECT unit_price AS u, shipping_share AS s, discount_share AS d FROM purchase_items")).toEqual([{ u: 0, s: 0, d: 0 }]);
    expect(rows("SELECT initial_weight_g AS i, remaining_g AS r FROM spools")).toEqual([{ i: 0, r: 0 }]);
    expect(rows("SELECT delta_g AS d, remaining_g AS r, dry_temp_c AS t, dry_hours AS h FROM spool_events")).toEqual([
      { d: 0, r: 0, t: 0, h: 0 },
    ]);
    pinJson(GOLDEN_DIR, "export-zero-state", { first: report, state: dumpAll() });
  });

  it("refuses a nozzle diameter of 0 with the schema error and stores nothing", () => {
    const attempt = () =>
      importJsonExport(
        doc({
          profiles: [
            {
              ref: 3,
              fields: fields({ product_name: "Zero C", sku: "Z-C" }),
              print_profiles: [{ name: "Zero nozzle", nozzle_diameter_mm: 0, settings: {} }],
            },
          ],
        }),
      );
    expect(attempt).toThrow(/nozzleDiameterMm/);
    expect(attempt).toThrow(/expected number to be >=0\.1/);
    // the whole import is one transaction: the profile created before the failing print profile is rolled back
    expect(rows("SELECT id FROM material_profiles WHERE sku = 'Z-C'")).toEqual([]);
    expect(rows("SELECT id FROM print_profiles WHERE name = 'Zero nozzle'")).toEqual([]);
  });

  it("stores the empty text as the empty text, as far as the code below the schema keeps it", () => {
    const report = importJsonExport(
      doc({
        profiles: [
          {
            ref: 2,
            fields: fields({ product_name: "Zero B", sku: "Z-B", color_name: "Red" }),
            sources: [{ ref: 1, source_type: "own", title: "Empty texts", url: "", retrieved_at: "", excerpt: "" }],
            print_profiles: [{ name: "Empty texts", slicer: "", printer: "", nozzle_material: "", version: "", notes: "" }],
          },
        ],
        purchases: [
          {
            ref: 2,
            purchased_at: "",
            seller: "",
            order_reference: "",
            source_reference: "",
            notes: "",
            items: [{ ref: 2, profile_ref: 2, quantity: 1, variant: "" }],
          },
        ],
        spools: [
          {
            code: "ZERO-2",
            profile_ref: 2,
            status: "sealed",
            received_at: "",
            opened_at: "",
            last_measured_at: "",
            location: "",
            storage_method: "",
            moisture_state: "",
            notes: "",
            events: [{ type: "note", at: "2026-01-02", note: "" }],
          },
        ],
      }),
    );
    expect(report).toEqual({ created: 1, skipped: 0, spools: 1, purchases: 1, errors: [] });

    const one = <T extends Record<string, unknown>>(sql: string): T => {
      const r = rows(sql);
      expect(r).toHaveLength(1);
      return r[0] as T;
    };
    expect(
      one(
        "SELECT purchased_at AS a, seller AS b, order_reference AS c, source_reference AS d, notes AS e FROM purchases WHERE id = (SELECT MAX(id) FROM purchases)",
      ),
    ).toEqual({ a: "", b: "", c: "", d: "", e: "" });
    expect(one("SELECT variant AS v FROM purchase_items WHERE id = (SELECT MAX(id) FROM purchase_items)")).toEqual({ v: "" });
    expect(
      one(
        "SELECT received_at AS a, opened_at AS b, last_measured_at AS c, location AS d, storage_method AS e, moisture_state AS f, notes AS g FROM spools WHERE code = 'ZERO-2'",
      ),
    ).toEqual({ a: "", b: "", c: "", d: "", e: "", f: "", g: "" });
    expect(one("SELECT note AS n FROM spool_events WHERE type = 'note'")).toEqual({ n: "" });
    pinJson(GOLDEN_DIR, "export-zero-text-state", { second: report, state: dumpAll() });
  });
});
