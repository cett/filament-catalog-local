// Gap pin of importJsonExport (src/server/export.ts), added before the JSON import is split out. A mutation run of the function
// (117 mutants: every stored column, every branch, the caps, the audit line, the transaction) left one hole: the free text `notes`
// of an imported print profile. The fixture of export-input-pin.test.ts gives its print profiles no notes, so the field could be
// dropped unseen. This file adds one print profile with notes and one without, a NEW cell and a NEW golden file; the existing
// fixture and goldens are untouched.
//
// Equivalent mutants named (no data can show them): the inline `reindexProfile(id, tx)` of the profile loop (the loop at the end
// reindexes every created profile again), and `!profileId` against `profileId === undefined` for a spool (a stored profile id is
// never 0).
//
// Written once on the code BEFORE the split, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-import-json-pin.test.ts`,
// and never edited or regenerated.
import { describe, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { importJsonExport } from "@/server/export";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

describe("importJsonExport: the print profile text", () => {
  it("keeps the notes of an imported print profile and stores null for an absent one", () => {
    const report = importJsonExport({
      format: "filament-catalog-export",
      version: 1,
      profiles: [
        {
          ref: 1,
          fields: { manufacturer: "NoteCo", product_name: "Note PLA", material_family: "PLA", material_name_raw: "PLA" },
          print_profiles: [
            { name: "With notes", notes: "print slowly, dry first", settings: {} },
            { name: "Without notes", settings: {} },
          ],
        },
      ],
      purchases: [],
      spools: [],
    });
    const rows = getDb()
      .select()
      .from(schema.printProfiles)
      .all()
      .map((p) => ({ name: p.name, notes: p.notes, origin: p.origin }));
    pinJson(GOLDEN_DIR, "export-gap-import-json", { report, rows });
  });
});
