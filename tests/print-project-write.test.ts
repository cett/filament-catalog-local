import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { eventReviewUrl, parseChange, readEventInput } from "@/server/spool-event-form";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange } from "@/server/stock";
import { addPrintEntry, type PrintEntryInput } from "@/server/stock/print-entry";
import { setPrintsProject, updateListedPrintFacts, updatePrintFacts } from "@/server/stock/prints";
import type { SpoolEventChange } from "@/server/stock/spool-event-update";
import { mergePrints } from "@/server/stock/spools";
import { profile } from "./helpers";

// The write paths of a print's project: every path stores the cleaned text, an omitted project keeps the stored one, the bulk
// set is all or nothing, and no path loses a project by accident. The cleaning and grouping rules are in print-project.test.ts.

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

const db = () => getDb();

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.auditEvents).run();
});

const printsAll = () => db().select().from(schema.prints).orderBy(schema.prints.id).all();
const projectOf = (printId: number) => db().select().from(schema.prints).where(eq(schema.prints.id, printId)).get()?.project;
const projects = () => printsAll().map((p) => p.project);
const auditRows = () => db().select().from(schema.auditEvents).where(eq(schema.auditEvents.action, "print-project")).all();

let sku = 0;
function spool() {
  sku += 1;
  return addSpool(createProfile(profile({ sku: `PPW-${sku}` })), { ...noSpool }).id;
}

const printUse = (over: Record<string, unknown>) =>
  ({ ...noEv, type: "print_use", at: "2026-08-01", usedG: "40", note: "Part", ...over }) as never;

/** One print of one event on the spool; returns the print's id. */
function print(spoolId: number, over: Record<string, unknown> = {}) {
  addSpoolEvent(spoolId, printUse(over));
  return printsAll().at(-1)?.id as number;
}

const entry = (over: Partial<PrintEntryInput> = {}) =>
  addPrintEntry({ name: "Part", at: "2026-08-01", lines: [{ spoolId: spool(), usedG: 10 }], ...over });

const facts = (p: Partial<Parameters<typeof updatePrintFacts>[2]> = {}) => ({ name: "Part", note: null, failed: false, ...p });

const over200 = "p".repeat(201);
const exactly200 = "p".repeat(200);

describe("a new print", () => {
  it("stores the cleaned project from the entry form and from a spool event", () => {
    expect(projectOf(entry({ project: "  Dollhouse  " }))).toBe("Dollhouse");
    expect(projectOf(print(spool(), { printProject: "  Doll  house " }))).toBe("Doll  house");
  });

  it("stores no project when none or a blank one is given", () => {
    expect(projectOf(entry())).toBeNull();
    expect(projectOf(entry({ project: "   " }))).toBeNull();
    expect(projectOf(print(spool()))).toBeNull();
    expect(projectOf(print(spool(), { printProject: "" }))).toBeNull();
  });

  it("accepts 200 characters and refuses 201, writing nothing", () => {
    expect(projectOf(entry({ project: exactly200 }))).toBe(exactly200);
    const before = printsAll();
    expect(() => entry({ project: over200 })).toThrow(/validation\.max/);
    expect(() => print(spool(), { printProject: over200 })).toThrow(/validation\.max/);
    expect(printsAll()).toEqual(before);
  });

  it("gets none from an event that is not a print", () => {
    const sp = spool();
    addSpoolEvent(sp, { ...noEv, type: "note", at: "2026-08-01", note: "x", printProject: "Dollhouse" } as never);
    expect(printsAll()).toEqual([]);
  });
});

describe("editing a print", () => {
  it("keeps the project when it is left out, clears it on null or blank, and sets a new one", () => {
    const id = entry({ project: "Dollhouse" });
    updatePrintFacts(db(), id, facts({ name: "Renamed" }));
    expect(projectOf(id)).toBe("Dollhouse");
    updateListedPrintFacts(id, facts({ project: "  Garage " }));
    expect(projectOf(id)).toBe("Garage");
    updateListedPrintFacts(id, facts({ project: null }));
    expect(projectOf(id)).toBeNull();
    updateListedPrintFacts(id, facts({ project: "Garage" }));
    updateListedPrintFacts(id, facts({ project: "  " }));
    expect(projectOf(id)).toBeNull();
  });

  it("keeps the project over a rename from the event edit form", () => {
    const sp = spool();
    const id = print(sp, { printProject: "Dollhouse" });
    const event = db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.printId, id)).get();
    const change: SpoolEventChange = { kind: "edit", eventId: event!.id, input: printUse({ note: "New name" }) };
    applySpoolEventChange(sp, change, planSpoolEventChange(sp, change).fingerprint);
    expect(printsAll()).toMatchObject([{ id, name: "New name", project: "Dollhouse" }]);
  });
});

describe("a back-dated event and an event that becomes a print", () => {
  it("stores the form's project", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    const change: SpoolEventChange = { kind: "add", input: printUse({ at: "2026-08-02", printProject: " Garage " }) };
    applySpoolEventChange(sp, change, planSpoolEventChange(sp, change).fingerprint);
    expect(projects()).toEqual([null, "Garage"]);
  });

  it("carries the project through the review page's hidden text", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    const fd = new FormData();
    for (const [k, v] of Object.entries({ type: "print_use", at: "2026-08-02", usedG: "5", note: "Old", printProject: "Garage" }))
      fd.set(k, v);
    const change: SpoolEventChange = { kind: "add", input: readEventInput(fd, "2026-08-11") };
    const preview = planSpoolEventChange(sp, change);
    // the review page reads the change back from the URL, and the apply step from the same text
    const text = new URL(eventReviewUrl(1, sp, change, ""), "http://x").searchParams.get("change") as string;
    applySpoolEventChange(sp, parseChange(text), preview.fingerprint);
    expect(projects()).toEqual([null, "Garage"]);
  });

  it("refuses a preview confirmed with another project", () => {
    const sp = spool();
    print(sp, { at: "2026-08-10" });
    const at = (printProject: string): SpoolEventChange => ({ kind: "add", input: printUse({ at: "2026-08-02", printProject }) });
    const { fingerprint } = planSpoolEventChange(sp, at("Garage"));
    expect(() => applySpoolEventChange(sp, at("Attic"), fingerprint)).toThrow(/eventPlanChanged/);
    expect(projects()).toEqual([null]);
  });
});

describe("setting the project of several prints", () => {
  const three = () => [entry({ name: "A" }), entry({ name: "B", project: "Old" }), entry({ name: "C" })] as const;

  it("sets, repeats and clears, with one audit row per call", () => {
    const [a, b] = three();
    setPrintsProject(db(), [a, b, a], "  Garage ");
    expect(projects()).toEqual(["Garage", "Garage", null]);
    setPrintsProject(db(), [a, b], "Garage");
    expect(projects()).toEqual(["Garage", "Garage", null]);
    setPrintsProject(db(), [a], null);
    expect(projects()).toEqual([null, "Garage", null]);
    expect(auditRows().map((r) => [r.entity, r.entityId, r.source, r.summary])).toEqual([
      ["print", null, "ui", expect.stringContaining("2")],
      ["print", null, "ui", expect.stringContaining("Garage")],
      ["print", a, "ui", expect.stringContaining("1")],
    ]);
  });

  it("writes nothing when one id is unknown", () => {
    const [a, b] = three();
    expect(() => setPrintsProject(db(), [a, 999999, b], "Garage")).toThrow(/prints\.error\.notFound/);
    expect(projects()).toEqual([null, "Old", null]);
    expect(auditRows()).toEqual([]);
  });

  it.each([
    ["no print", [], "Garage", /prints\.error\.noneTicked/],
    ["a blank project", null, "   ", /prints\.error\.projectEmpty/],
    ["an empty project", null, "", /prints\.error\.projectEmpty/],
    ["a project over 200 characters", null, over200, /validation\.max/],
  ] as const)("refuses %s and writes nothing", (_, ids, project, message) => {
    const all = three();
    expect(() => setPrintsProject(db(), ids ? [...ids] : [...all], project)).toThrow(message);
    expect(projects()).toEqual([null, "Old", null]);
    expect(auditRows()).toEqual([]);
  });
});

describe("merging prints", () => {
  it("keeps the target's project", () => {
    const target = entry({ project: "Garage" });
    const source = entry({ project: "Attic" });
    mergePrints(db(), target, [source]);
    expect(projects()).toEqual(["Garage"]);
  });

  it("fills an empty target from the first source in the given order that has one", () => {
    const target = entry();
    const none = entry();
    const early = entry({ project: "Attic" });
    const late = entry({ project: "Garage" });
    mergePrints(db(), target, [none, late, early]);
    expect(projects()).toEqual(["Garage"]);
  });

  it("stays without one when no print has one", () => {
    const target = entry();
    mergePrints(db(), target, [entry()]);
    expect(projects()).toEqual([null]);
  });
});
