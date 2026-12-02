// Gap pin of exportSpoolsCsv (src/server/export.ts), added before the CSV code is split out. The spools of export-fixture.ts have no
// storage method, so a mutant that dropped the `storage_method` column value from the spools CSV survived, and no parseCsv
// cell has a pipe, so a mutant that made the pipe a separator survived. This file closes the holes with NEW cells and NEW golden
// files; the existing fixture and goldens are untouched.
//
// Written once on the code BEFORE the split, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-csv-pin.test.ts`, and never
// edited or regenerated.
import { describe, it } from "vitest";
import { exportSpoolsCsv, parseCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { profile } from "../helpers";
import { pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

describe("spools CSV: the storage method", () => {
  it("a spool with a storage method", () => {
    const id = createProfile(profile({ manufacturer: "GapCo", brand: "GapBrand", productName: "Gap PLA" }));
    addSpool(id, {
      initialWeightG: 1000,
      remainingG: 500,
      storageMethod: "dry box with silica gel",
    } as Parameters<typeof addSpool>[1]);
    pinJson(GOLDEN_DIR, "export-csv-gap", { spools: exportSpoolsCsv() });
  });

  // the technical_specs cell of the profiles CSV joins its parts with " | ": a pipe is an ordinary character, not a separator
  it("parseCsv: a pipe in an unquoted cell", () => {
    pinJson(GOLDEN_DIR, "export-parse-csv-gap", {
      "pipe in a cell": parseCsv("a,b\nx | y,2"),
      "pipe in the header": parseCsv("a | b,c\n1,2"),
    });
  });
});
