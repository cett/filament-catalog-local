// Gap pin of the JSON import schema (the zod schema in src/server/export.ts), added before the schema is split out. Mutants of the
// schema survived the earlier pins:
//  - the defaults: a print profile without `settings` and without `origin`, a purchase without `currency` and without `source_kind`,
//    a spool without `events`, an event without `is_estimate`;
//  - the limits: more than 5000 profiles are refused (5001), exactly 5000 pass the schema; a purchase item with a quantity of 0 or of
//    1.5 is refused; a note without `body` or without `noted_at` is refused.
// NEW cells and a NEW golden file; the existing fixture and goldens are untouched.
//
// Written once on the code BEFORE the split, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-schema-pin.test.ts`, and
// never edited or regenerated.
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { tFor } from "@/i18n/core";
import { importJsonExport } from "@/server/export";
import { FIXED_CLOCK, dumpAll, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;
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
const fields = { manufacturer: "SchemaCo", brand: "SchemaBrand", product_name: "Schema PLA", material_family: "PLA" };

describe("importJsonExport: the schema", () => {
  it("the limits and the required keys", () => {
    const base = { ref: 1, fields };
    const item = (quantity: number) => ({ ref: 1, profile_ref: 1, quantity });
    pinJson(GOLDEN_DIR, "export-gap-schema-refusals", {
      "a purchase item of quantity 0": importJsonExport(doc({ profiles: [base], purchases: [{ ref: 1, items: [item(0)] }] }), en),
      "a purchase item of quantity 1.5": importJsonExport(doc({ profiles: [base], purchases: [{ ref: 1, items: [item(1.5)] }] }), en),
      "a purchase item of quantity 1 is accepted": importJsonExport(
        doc({ profiles: [base], purchases: [{ ref: 1, items: [item(1)] }] }),
        en,
      ),
      "a note without a body": importJsonExport(doc({ profiles: [{ ...base, notes: [{ noted_at: "2026-03-01" }] }] }), en),
      "a note without a date": importJsonExport(doc({ profiles: [{ ...base, notes: [{ body: "text" }] }] }), en),
      "5001 profiles are refused": importJsonExport(
        doc({ profiles: Array.from({ length: 5001 }, (_, i) => ({ ref: i + 1, fields: {} })) }),
        en,
      ),
    });
    const five = importJsonExport(doc({ profiles: Array.from({ length: 5000 }, (_, i) => ({ ref: i + 1, fields: {} })) }), en);
    pinJson(GOLDEN_DIR, "export-gap-schema-5000", {
      created: five.created,
      skipped: five.skipped,
      errors: five.errors.length,
      first: five.errors[0],
    });
  });

  it("the defaults", () => {
    const report = importJsonExport(
      doc({
        profiles: [{ ref: 1, fields: { ...fields, product_name: "Schema PLA defaults" }, print_profiles: [{ name: "Bare" }] }],
        purchases: [{ ref: 1, items: [{ ref: 1, profile_ref: 1, quantity: 1 }] }],
        spools: [
          { code: "SCH-1", profile_ref: 1, status: "sealed" },
          { code: "SCH-2", profile_ref: 1, status: "open", events: [{ type: "note", at: "2026-03-01" }] },
        ],
      }),
      en,
    );
    const state = dumpAll();
    pinJson(GOLDEN_DIR, "export-gap-schema-defaults", {
      report,
      printProfiles: state.tables.print_profiles,
      purchases: state.tables.purchases,
      spoolEvents: state.tables.spool_events,
      spools: state.tables.spools,
    });
  });
});
