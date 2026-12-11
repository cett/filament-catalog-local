import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";

// The prints travel with the JSON export as an optional key (EXPORT_VERSION stays 1). A print_use event carries its print's
// name in `note` as well, so a reader that does not know `prints` still sees the name; the importer reads the print from `prints`
// when the event has a `print_ref`, and makes one print per event of an older file.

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

/** A profile with two spools, each with one print_use event: the events have their own prints. */
function seedTwoPrints(sku: string) {
  const pid = createProfile(profile({ sku }));
  const a = addSpool(pid, { ...noSpool }).id;
  const b = addSpool(pid, { ...noSpool }).id;
  addSpoolEvent(a, {
    ...noEv,
    type: "print_use",
    at: "2026-08-01",
    usedG: 40,
    note: "Tartó v2",
    printNote: "PETG",
    printFailed: true,
  } as never);
  addSpoolEvent(b, { ...noEv, type: "print_use", at: "2026-08-02", usedG: 15, note: "Kulcstartó" } as never);
  return { pid, a, b, sku };
}

/** Gives the copy a new SKU and name, so the import creates it instead of matching the original profile. */
function renameCopy(exported: ReturnType<typeof exportJson>, sku: string) {
  const json = JSON.parse(JSON.stringify(exported));
  for (const q of json.profiles) if (q.fields?.sku === sku) Object.assign(q.fields, { sku: `${sku}-COPY`, product_name: "Copy" });
  return json;
}

function printsNamed(names: string[]) {
  return getDb()
    .select()
    .from(schema.prints)
    .all()
    .filter((p) => names.includes(p.name));
}

describe("prints in the JSON export and import", () => {
  it("exports the prints and the print_ref of each print_use event, and the name in the event note as well", () => {
    seedTwoPrints("PE-1");
    const json = JSON.parse(JSON.stringify(exportJson()));
    expect(json.prints.map((p: { name: string }) => p.name).sort()).toEqual(["Kulcstartó", "Tartó v2"]);
    const events = json.spools.flatMap((s: { events: unknown[] }) => s.events) as {
      type: string;
      note: string | null;
      print_ref: number | null;
    }[];
    const printed = events.filter((e) => e.type === "print_use");
    expect(printed.map((e) => e.note).sort()).toEqual(["Kulcstartó", "Tartó v2"]);
    expect(printed.every((e) => typeof e.print_ref === "number")).toBe(true);
  });

  it("a round trip gives the copy its own prints, with the name, the note and the failed flag", () => {
    const { sku } = seedTwoPrints("PE-2");
    const report = importJsonExport(renameCopy(exportJson(), sku));
    expect(report.errors).toEqual([]);
    expect(report.spools).toBe(2);
    const [tarto] = printsNamed(["Tartó v2"]);
    expect(tarto).toMatchObject({ note: "PETG", failed: true });
    // the original and the copy each have their two prints: four in all
    expect(getDb().select().from(schema.prints).all()).toHaveLength(4);
  });

  it("an event of a file without the prints key makes its own print, named by the note (an older export)", () => {
    const { sku } = seedTwoPrints("PE-3");
    const json = renameCopy(exportJson(), sku);
    delete json.prints;
    for (const s of json.spools) for (const e of s.events) delete e.print_ref;
    const report = importJsonExport(json);
    expect(report.errors).toEqual([]);
    expect(printsNamed(["Tartó v2", "Kulcstartó"])).toHaveLength(4);
  });

  it("events that name the same print in the file share one print", () => {
    const { sku } = seedTwoPrints("PE-4");
    const json = renameCopy(exportJson(), sku);
    json.prints = [{ ref: 900, name: "Közös", note: null, failed: false }];
    for (const s of json.spools) for (const e of s.events) if (e.type === "print_use" && e.print_ref !== null) e.print_ref = 900;
    const before = getDb().select().from(schema.prints).all().length;
    importJsonExport(json);
    const shared = printsNamed(["Közös"]);
    expect(shared).toHaveLength(1);
    const linked = getDb()
      .select()
      .from(schema.spoolEvents)
      .all()
      .filter((e) => e.printId === shared[0].id);
    expect(linked).toHaveLength(2);
    // the copy adds exactly one print, not one per event
    expect(getDb().select().from(schema.prints).all().length - before).toBe(1);
  });
});
