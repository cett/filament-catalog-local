import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";

// A print's project travels with the JSON export as an optional key (the format version stays). A file is never refused for
// it: a blank one is none, one over the length limit is dropped.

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
/** A profile with one spool and one print per entry of `projects`, named by their position. */
function seed(projects: (string | null)[]) {
  sku += 1;
  const code = `PPE-${sku}`;
  const spool = addSpool(createProfile(profile({ sku: code })), { ...noSpool }).id;
  projects.forEach((printProject, i) =>
    addSpoolEvent(spool, { ...noEv, type: "print_use", at: "2026-08-01", usedG: "40", note: `P${i}`, printProject } as never),
  );
  return code;
}

/** The export as a file another install reads: the profile gets a new SKU, so the import creates it with its spool and prints. */
function copyOf(code: string) {
  const json = JSON.parse(JSON.stringify(exportJson()));
  for (const q of json.profiles) if (q.fields?.sku === code) Object.assign(q.fields, { sku: `${code}-COPY`, product_name: "Copy" });
  return json;
}

/** Imports the file into an emptied print log and returns what the prints hold. */
function importInto(json: unknown) {
  getDb().delete(schema.spoolEvents).run();
  getDb().delete(schema.spools).run();
  getDb().delete(schema.prints).run();
  expect(importJsonExport(json).errors).toEqual([]);
  return getDb()
    .select()
    .from(schema.prints)
    .orderBy(schema.prints.id)
    .all()
    .map((p) => [p.name, p.project]);
}

describe("the project in the JSON export", () => {
  it("writes the key only when filled", () => {
    seed(["Dollhouse", null]);
    const prints = JSON.parse(JSON.stringify(exportJson())).prints as Record<string, unknown>[];
    const byName = new Map(prints.map((p) => [p.name, p]));
    expect(byName.get("P0")).toMatchObject({ project: "Dollhouse" });
    expect(byName.get("P1")).not.toHaveProperty("project");
  });

  it("a round trip keeps it", () => {
    const code = seed(["Dollhouse", null, "Ваза"]);
    expect(importInto(copyOf(code))).toEqual([
      ["P0", "Dollhouse"],
      ["P1", null],
      ["P2", "Ваза"],
    ]);
  });

  it("a file without the key imports with none", () => {
    const code = seed([null, null]);
    expect(importInto(copyOf(code))).toEqual([
      ["P0", null],
      ["P1", null],
    ]);
  });

  it("cleans the text, keeps 200 characters and drops a longer one without refusing the file", () => {
    const code = seed([null, null, null, null]);
    const json = copyOf(code);
    const given: Record<string, object> = {
      P0: { project: "  Garage  " },
      P1: { project: "   " },
      P2: { project: "p".repeat(200) },
      P3: { project: "p".repeat(201) },
    };
    for (const p of json.prints as { name: string }[]) Object.assign(p, given[p.name]);
    expect(importInto(json)).toEqual([
      ["P0", "Garage"],
      ["P1", null],
      ["P2", "p".repeat(200)],
      ["P3", null],
    ]);
  });
});
