import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";

// A print's waste grams and failure reason travel with the JSON export as two optional keys (the format version stays). A file
// is never refused for them: what does not fit is dropped.

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

beforeEach(() => {
  getDb().delete(schema.spoolEvents).run();
  getDb().delete(schema.spools).run();
  getDb().delete(schema.prints).run();
});

let sku = 0;
/** A profile with one spool and one print per entry of `prints`, named by their position. */
function seed(prints: Record<string, unknown>[]) {
  sku += 1;
  const code = `PWE-${sku}`;
  const spool = addSpool(createProfile(profile({ sku: code })), { ...noSpool }).id;
  prints.forEach((over, i) =>
    addSpoolEvent(spool, { ...noEv, type: "print_use", at: "2026-08-01", usedG: "40", note: `P${i}`, ...over } as never),
  );
  return code;
}

/** The export as a file another install reads: the profile gets a new SKU, so the import creates it with its spool and prints. */
function copyOf(code: string) {
  const json = JSON.parse(JSON.stringify(exportJson()));
  for (const q of json.profiles) if (q.fields?.sku === code) Object.assign(q.fields, { sku: `${code}-COPY`, product_name: "Copy" });
  return json;
}

const facts = () =>
  getDb()
    .select()
    .from(schema.prints)
    .orderBy(schema.prints.id)
    .all()
    .map((p) => [p.name, p.wasteG, p.failReason]);

/** Imports the file into an emptied print log and returns what the prints hold. */
function importInto(json: unknown) {
  getDb().delete(schema.spoolEvents).run();
  getDb().delete(schema.spools).run();
  getDb().delete(schema.prints).run();
  expect(importJsonExport(json).errors).toEqual([]);
  return facts();
}

describe("waste grams and failure reason in the JSON export", () => {
  it("writes the keys only when filled", () => {
    seed([{ printWasteG: "5" }, { printFailed: true, printFailReason: "clog" }, {}]);
    const prints = JSON.parse(JSON.stringify(exportJson())).prints as Record<string, unknown>[];
    const byName = new Map(prints.map((p) => [p.name, p]));
    expect(byName.get("P0")).toMatchObject({ waste_g: 5 });
    expect(byName.get("P0")).not.toHaveProperty("fail_reason");
    expect(byName.get("P1")).toMatchObject({ fail_reason: "clog" });
    expect(byName.get("P1")).not.toHaveProperty("waste_g");
    expect(byName.get("P2")).not.toHaveProperty("waste_g");
    expect(byName.get("P2")).not.toHaveProperty("fail_reason");
  });

  it("a round trip keeps both", () => {
    const code = seed([{ printWasteG: "5" }, { printFailed: true, printFailReason: "clog" }, { printWasteG: "0" }]);
    expect(importInto(copyOf(code))).toEqual([
      ["P0", 5, null],
      ["P1", null, "clog"],
      ["P2", 0, null],
    ]);
  });

  it("a file without the keys imports with none", () => {
    const code = seed([{}, { printFailed: true }]);
    expect(importInto(copyOf(code))).toEqual([
      ["P0", null, null],
      ["P1", null, null],
    ]);
  });

  it("drops what does not fit and keeps a figure over the print's grams", () => {
    const code = seed([{}, {}, { printFailed: true }, { printFailed: true }, {}]);
    const json = copyOf(code);
    const given: Record<string, object> = {
      P0: { waste_g: -1 },
      P1: { fail_reason: "clog" },
      P2: { waste_g: 5, fail_reason: "gremlins" },
      P3: { waste_g: 5, fail_reason: "design" },
      P4: { waste_g: 500 },
    };
    for (const p of json.prints as { name: string }[]) Object.assign(p, given[p.name]);
    expect(importInto(json)).toEqual([
      ["P0", null, null],
      ["P1", null, null],
      ["P2", null, null],
      ["P3", null, "design"],
      ["P4", 500, null],
    ]);
  });
});
