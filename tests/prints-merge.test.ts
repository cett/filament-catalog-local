import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { createPrint, mergePrints, updatePrintFacts } from "@/server/stock/prints";
import { listPrints, loadPrint, summarizePrints } from "@/server/prints";
import { profile } from "./helpers";

// The merge of prints (issue #40, Q4): the events of the sources move to the target, the sources are removed, the target keeps
// its own name, note and failed flag, and the totals of the list do not change.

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
});

const printsAll = () => db().select().from(schema.prints).orderBy(schema.prints.id).all();
const eventsOfPrint = (printId: number) =>
  db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.printId, printId)).orderBy(schema.spoolEvents.id).all();

function spoolWith(sku: string) {
  const pid = createProfile(profile({ sku }));
  return addSpool(pid, { ...noSpool }).id;
}

/** One event of a print on a spool, written as the add path writes it (the print comes with the event). */
function usePrint(spoolId: number, name: string, usedG: number, at: string, failed = false) {
  addSpoolEvent(spoolId, {
    ...noEv,
    type: "print_use",
    at,
    usedG: String(usedG),
    note: name,
    printNote: name === "Cél" ? "megjegyzés" : undefined,
    printFailed: failed,
  } as never);
  return printsAll().at(-1)?.id ?? 0;
}

describe("the merge: the events move to the target, the sources are removed", () => {
  it("moves the events of the sources to the target and removes the sources, with the totals unchanged", () => {
    const a = spoolWith("MG-1");
    const b = spoolWith("MG-2");
    const target = usePrint(a, "Cél", 40, "2026-08-01", true);
    const src1 = usePrint(a, "Forrás egy", 30, "2026-08-02");
    const src2 = usePrint(b, "Forrás kettő", 20, "2026-08-03");
    const before = summarizePrints(listPrints(db()));

    mergePrints(db(), target, [src1, src2]);

    expect(printsAll().map((p) => p.id)).toEqual([target]);
    expect(eventsOfPrint(target)).toHaveLength(3);
    expect(summarizePrints(listPrints(db()))).toEqual({ ...before, count: 1 });
  });

  it("the target keeps its own name, note and failed flag", () => {
    const a = spoolWith("MG-3");
    const target = usePrint(a, "Cél", 10, "2026-08-01", true);
    const src = usePrint(a, "Másik", 10, "2026-08-02");
    mergePrints(db(), target, [src]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: target, name: "Cél", note: "megjegyzés", failed: true })]);
  });

  it("a source equal to the target is ignored, and an empty merge changes nothing", () => {
    const a = spoolWith("MG-4");
    const target = usePrint(a, "Egy", 10, "2026-08-01");
    mergePrints(db(), target, [target]);
    mergePrints(db(), target, []);
    expect(printsAll()).toHaveLength(1);
    expect(eventsOfPrint(target)).toHaveLength(1);
  });

  it("a target that does not exist is refused and nothing is written", () => {
    const a = spoolWith("MG-5");
    const src = usePrint(a, "Egy", 10, "2026-08-01");
    expect(() => mergePrints(db(), 999999, [src])).toThrow();
    expect(printsAll()).toEqual([expect.objectContaining({ id: src })]);
    expect(eventsOfPrint(src)).toHaveLength(1);
  });

  it("an unnamed print can be the target, and its name stays empty", () => {
    const a = spoolWith("MG-6");
    const target = createPrint(db(), { name: "", note: null, failed: false });
    addSpoolEvent(a, { ...noEv, type: "print_use", at: "2026-08-01", usedG: "5", note: "Egy" } as never);
    const src = printsAll().at(-1)?.id ?? 0;
    mergePrints(db(), target, [src]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: target, name: "" })]);
    expect(eventsOfPrint(target)).toHaveLength(1);
  });
});

describe("the print's own facts: its name, note and failed flag can be edited", () => {
  it("writes the three facts, an empty name included, and refuses an unknown print", () => {
    const a = spoolWith("MG-7");
    const id = usePrint(a, "Régi", 10, "2026-08-01");
    updatePrintFacts(db(), id, { name: "", note: "új megjegyzés", failed: true });
    expect(printsAll()).toEqual([expect.objectContaining({ id, name: "", note: "új megjegyzés", failed: true })]);
    expect(() => updatePrintFacts(db(), 999999, { name: "x", note: null, failed: false })).toThrow();
  });

  it("the edit page reads the three facts back, and an unknown print is no page", () => {
    const a = spoolWith("MG-8");
    const id = usePrint(a, "Kulcstartó", 5, "2026-08-02");
    updatePrintFacts(db(), id, { name: "", note: null, failed: true });
    expect(loadPrint(id, db())).toEqual({ id, name: "", note: null, failed: true });
    expect(loadPrint(999999, db())).toBeNull();
  });
});
