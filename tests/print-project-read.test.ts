import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { PROJECT_LINES, projectLines, projectSection } from "@/server/costs/projects";
import { listProjects, listPrints, loadPrint } from "@/server/prints";
import { createProfile } from "@/server/profiles";
import { summarise, usageRows } from "@/server/stats/usage";
import { addSpool } from "@/server/stock";
import { addPrintEntry } from "@/server/stock/print-entry";
import { groupKeyOf } from "@/server/stock/print-project";
import { profile } from "./helpers";

// The reads by project: the print list's two filters, the project choices, and the cost lines per project or print name. One
// function (groupKeyOf) groups them all, so a line's link lists exactly its prints.

const noSpool = {
  status: "sealed",
  initialWeightG: 20000,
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
});

let sku = 0;
function spool() {
  sku += 1;
  return addSpool(createProfile(profile({ sku: `PPR-${sku}` })), { ...noSpool }).id;
}

interface Given {
  name?: string;
  project?: string | null;
  at?: string;
  grams?: number;
  failed?: boolean;
  /** the stored cost in HUF of the print's one event; null: unknown */
  cost?: number | null;
}

/** One print of one event, on a spool of its own (so any date is in order); returns its id. */
function print({ name = "Part", project = null, at = "2026-08-01", grams = 10, failed = false, cost = null }: Given = {}) {
  const id = addPrintEntry({ name, project, at, failed, lines: [{ spoolId: spool(), usedG: grams }] });
  db()
    .update(schema.spoolEvents)
    .set({ costAmount: cost, costCurrency: cost === null ? null : "HUF" })
    .where(eq(schema.spoolEvents.printId, id))
    .run();
  return id;
}

const lines = () => projectLines(usageRows(), "HUF");
const ids = (opts: Parameters<typeof listPrints>[1]) =>
  listPrints(db(), opts)
    .map((r) => r.id)
    .sort((a, b) => a - b);

describe("the cost lines per project or print name", () => {
  it("puts a project before the name, and folds case, accents and edge spaces", () => {
    print({ name: "Chair", project: "Babaház", at: "2026-08-01", cost: 10 });
    print({ name: "Table", project: "  BABAHAZ ", at: "2026-08-02", cost: 20 });
    print({ name: "Vase", at: "2026-08-03", cost: 5 });
    print({ name: " VASE ", at: "2026-08-04", cost: 6 });
    expect(lines().map((l) => [l.kind, l.name, l.prints, l.cost])).toEqual([
      // the spelling of the newest print of the group
      ["project", "BABAHAZ", 2, 30],
      ["name", "VASE", 2, 11],
    ]);
  });

  it("keeps a project and a print name with the same text apart, and names of other scripts apart", () => {
    print({ name: "Chair", project: "Vase" });
    print({ name: "Vase" });
    print({ name: "Ваза" });
    print({ name: "Крышка" });
    expect(
      lines()
        .map((l) => `${l.kind}:${l.name}`)
        .sort(),
    ).toEqual(["name:Vase", "name:Ваза", "name:Крышка", "project:Vase"]);
  });

  it("makes one line of the unnamed prints without a project", () => {
    const a = print();
    const b = print();
    db().update(schema.prints).set({ name: "" }).run();
    expect(lines()).toMatchObject([{ key: "n:", kind: "name", name: null, prints: 2 }]);
    expect(ids({ group: "n:" })).toEqual([a, b]);
  });

  it("takes the spelling of the higher id when two prints are of the same day", () => {
    print({ project: "garage", at: "2026-08-01" });
    print({ project: "Garage", at: "2026-08-01" });
    expect(lines().map((l) => l.name)).toEqual(["Garage"]);
  });

  it("sums as summarise does, counts a print on several spools once, and gives the dates", () => {
    const sp = [spool(), spool()];
    addPrintEntry({ name: "Big", project: "Garage", at: "2026-07-30", lines: sp.map((spoolId) => ({ spoolId, usedG: 15 })) });
    print({ project: "Garage", at: "2026-09-02", grams: 5, cost: 100, failed: true });
    const rows = usageRows();
    const s = summarise(rows, "HUF");
    expect(projectLines(rows, "HUF")).toEqual([
      {
        key: "p:garage",
        kind: "project",
        name: "Garage",
        prints: 2,
        grams: 35,
        cost: s.costAmount,
        unknownPrints: 1,
        failedPrints: 1,
        firstAt: "2026-07-30",
        lastAt: "2026-09-02",
      },
    ]);
  });

  it("gives an unknown cost as null, not zero, and keeps a known zero", () => {
    print({ name: "Unknown", grams: 50 });
    print({ name: "Free", cost: 0 });
    print({ name: "Paid", cost: 1 });
    expect(lines().map((l) => [l.name, l.cost])).toEqual([
      ["Paid", 1],
      ["Free", 0],
      ["Unknown", null],
    ]);
  });

  it("orders by cost, then grams, then the key", () => {
    print({ name: "b", grams: 10, cost: 5 });
    print({ name: "a", grams: 10, cost: 5 });
    print({ name: "c", grams: 20, cost: 5 });
    print({ name: "d", grams: 1, cost: 6 });
    expect(lines().map((l) => l.name)).toEqual(["d", "c", "a", "b"]);
  });

  it("sums the groups after the first 20 into one other line that adds up to the total", () => {
    for (let i = 1; i <= PROJECT_LINES; i++) print({ name: `top${i}`, cost: 1000 + i });
    expect(projectSection(usageRows(), "HUF").other).toBeNull();
    print({ name: "low", grams: 3, cost: 2 });
    print({ name: "lower", grams: 4, failed: true });
    const rows = usageRows();
    const section = projectSection(rows, "HUF");
    const s = summarise(rows, "HUF");
    expect(section.lines).toHaveLength(PROJECT_LINES);
    expect(section.other).toEqual({ groups: 2, prints: 2, grams: 7, cost: 2, unknownPrints: 1, failedPrints: 1 });
    const all = [...section.lines, section.other!];
    expect(all.reduce((a, l) => a + l.prints, 0)).toBe(s.printCount);
    expect(all.reduce((a, l) => a + l.grams, 0)).toBe(s.grams);
    expect(all.reduce((a, l) => a + (l.cost ?? 0), 0)).toBe(s.costAmount);
  });
});

describe("the usage rows by filament", () => {
  it("narrows to one filament profile, and to one colour by its exact name", () => {
    const red = addSpool(createProfile(profile({ sku: "F-RED", colorName: "Red" })), { ...noSpool }).id;
    const blue = addSpool(createProfile(profile({ sku: "F-BLUE", colorName: "Blue" })), { ...noSpool }).id;
    addPrintEntry({
      name: "Both",
      at: "2026-08-01",
      lines: [
        { spoolId: red, usedG: 3 },
        { spoolId: blue, usedG: 4 },
      ],
    });
    const profileOf = (spoolId: number) => db().select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get()!.profileId;
    expect(usageRows({ profileId: profileOf(red) }).map((r) => r.grams)).toEqual([3]);
    expect(usageRows({ color: "Blue" }).map((r) => r.grams)).toEqual([4]);
    expect(usageRows({ color: "blue" })).toEqual([]);
    expect(usageRows({ profileId: profileOf(red), color: "Blue" })).toEqual([]);
  });
});

describe("the print list by project", () => {
  it("shows the project on the row and on the print", () => {
    const id = print({ project: "Garage" });
    expect(listPrints(db())).toMatchObject([{ id, project: "Garage" }]);
    expect(loadPrint(id)).toMatchObject({ project: "Garage" });
  });

  it("filters by the project field only, whatever its case or accents, and by the whole text", () => {
    const a = print({ name: "Chair", project: "Babaház" });
    const b = print({ name: "Table", project: "babahaz" });
    print({ name: "Babaház" });
    print({ name: "Other", project: "Babaház 2" });
    expect(ids({ project: " BABAHÁZ " })).toEqual([a, b]);
    expect(ids({ project: "Baba" })).toEqual([]);
    expect(ids({ project: "  " })).toHaveLength(4);
  });

  it("lists for every cost line exactly its prints", () => {
    print({ name: "Chair", project: "Vase" });
    print({ name: "Vase" });
    print({ name: "vase " });
    print({ name: "Lid", project: "VASE" });
    print({ name: "Ваза" });
    const rows = usageRows();
    for (const line of projectLines(rows, "HUF")) {
      const own = rows.filter((r) => groupKeyOf({ project: r.printProject, name: r.printName }) === line.key).map((r) => r.printId);
      expect(ids({ group: line.key })).toEqual([...new Set(own)].sort((a, b) => a - b));
      expect(ids({ group: line.key })).toHaveLength(line.prints);
    }
  });
});

describe("the project choices", () => {
  it("lists each project once, in the spelling of its newest print, sorted", () => {
    print({ project: "garage", at: "2026-08-05" });
    print({ project: "Garage", at: "2026-08-09" });
    print({ project: "GARAGE", at: "2026-08-07" });
    print({ project: "Attic" });
    print();
    expect(listProjects()).toEqual(["Attic", "Garage"]);
  });

  it("is empty without any project", () => {
    print();
    expect(listProjects()).toEqual([]);
  });
});
