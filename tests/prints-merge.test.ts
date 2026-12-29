import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { createPrint, joinNotes, PRINT_TEXT_MAX, updatePrintFacts } from "@/server/stock/prints";
import { mergePrints } from "@/server/stock/spools";
import { listPrints, loadPrint, summarizePrints } from "@/server/prints";
import { profile } from "./helpers";

// The merge of prints: the events of the sources move to the target, the sources are removed, the target keeps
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

  it("an unnamed print can be the target, and takes the name of the ticked print that has one", () => {
    const a = spoolWith("MG-6");
    const target = createPrint(db(), { name: "", note: null, failed: false });
    addSpoolEvent(a, { ...noEv, type: "print_use", at: "2026-08-01", usedG: "5", note: "Egy" } as never);
    const src = printsAll().at(-1)?.id ?? 0;
    mergePrints(db(), target, [src]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: target, name: "Egy" })]);
    expect(eventsOfPrint(target)).toHaveLength(1);
  });
});

describe("the merge keeps the names and the notes of the ticked prints (no silent drop)", () => {
  it("an unnamed target takes the name of the first ticked print in the given order that has one; a named target keeps its own", () => {
    const a = spoolWith("MG-10");
    const blank = usePrint(a, "Üres", 5, "2026-08-01");
    updatePrintFacts(db(), blank, { name: "  ", note: null, failed: false });
    const first = usePrint(a, "Első", 5, "2026-08-02");
    const second = usePrint(a, "Második", 5, "2026-08-03");
    const unnamed = createPrint(db(), { name: "", note: null, failed: false });
    mergePrints(db(), unnamed, [blank, first, second]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: unnamed, name: "Első" })]);

    const b = spoolWith("MG-11");
    const named = usePrint(b, "Cél", 5, "2026-08-04");
    const other = usePrint(b, "Más", 5, "2026-08-05");
    mergePrints(db(), named, [other]);
    expect(printsAll()).toEqual(expect.arrayContaining([expect.objectContaining({ id: named, name: "Cél" })]));
  });

  it("the target's note stays first and the sources' notes follow it, one per line", () => {
    const a = spoolWith("MG-12");
    const target = usePrint(a, "Cél", 5, "2026-08-01"); // note: "megjegyzés"
    const s1 = usePrint(a, "S1", 5, "2026-08-02");
    const s2 = usePrint(a, "S2", 5, "2026-08-03");
    updatePrintFacts(db(), s1, { name: "S1", note: "második", failed: false });
    updatePrintFacts(db(), s2, { name: "S2", note: "harmadik", failed: false });
    mergePrints(db(), target, [s1, s2]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: target, note: ["megjegyzés", "második", "harmadik"].join("\n") })]);
  });

  it("an empty note and a note already in the text are skipped; a target without a note takes the sources' notes", () => {
    const a = spoolWith("MG-13");
    const target = usePrint(a, "Cél", 5, "2026-08-01"); // note: "megjegyzés"
    const dup = usePrint(a, "Dup", 5, "2026-08-02");
    const empty = usePrint(a, "Üres megj", 5, "2026-08-03");
    updatePrintFacts(db(), dup, { name: "Dup", note: "megjegyzés", failed: false });
    updatePrintFacts(db(), empty, { name: "Üres megj", note: "   ", failed: false });
    mergePrints(db(), target, [dup, empty]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: target, note: "megjegyzés" })]);

    const b = spoolWith("MG-14");
    const bare = createPrint(db(), { name: "Csupasz", note: null, failed: false });
    const withNote = usePrint(b, "Jegyzetes", 5, "2026-08-05");
    updatePrintFacts(db(), withNote, { name: "Jegyzetes", note: "csak ez", failed: false });
    mergePrints(db(), bare, [withNote]);
    expect(printsAll()).toEqual(expect.arrayContaining([expect.objectContaining({ id: bare, note: "csak ez" })]));
  });

  it("the target keeps its failed flag: a failed source does not make the kept print failed, and a failed target stays failed", () => {
    const a = spoolWith("MG-15");
    const ok = usePrint(a, "Jó", 5, "2026-08-01");
    const bad = usePrint(a, "Rossz", 5, "2026-08-02", true);
    mergePrints(db(), ok, [bad]);
    expect(printsAll()).toEqual([expect.objectContaining({ id: ok, failed: false })]);

    const b = spoolWith("MG-16");
    const failedTarget = usePrint(b, "Hibás", 5, "2026-08-03", true);
    const good = usePrint(b, "Sima", 5, "2026-08-04");
    mergePrints(db(), failedTarget, [good]);
    expect(printsAll()).toEqual(expect.arrayContaining([expect.objectContaining({ id: failedTarget, failed: true })]));
  });

  it("a joined note over the limit refuses the merge and writes nothing; at the limit it is kept whole", () => {
    const a = spoolWith("MG-17");
    const target = usePrint(a, "Cél", 5, "2026-08-01");
    const big = usePrint(a, "Nagy", 5, "2026-08-02");
    updatePrintFacts(db(), target, { name: "Cél", note: "a".repeat(1500), failed: false });
    updatePrintFacts(db(), big, { name: "Nagy", note: "b".repeat(1500), failed: false });
    expect(() => mergePrints(db(), target, [big])).toThrow();
    expect(printsAll()).toHaveLength(2);
    expect(eventsOfPrint(big)).toHaveLength(1);
    expect(printsAll().find((p) => p.id === target)?.note).toBe("a".repeat(1500));

    // exactly at the limit: 1000 + newline + 999 = 2000 characters, kept whole
    updatePrintFacts(db(), target, { name: "Cél", note: "a".repeat(1000), failed: false });
    updatePrintFacts(db(), big, { name: "Nagy", note: "b".repeat(999), failed: false });
    mergePrints(db(), target, [big]);
    const kept = printsAll().find((p) => p.id === target);
    expect(kept?.note).toBe("a".repeat(1000) + "\n" + "b".repeat(999));
    expect(kept?.note).toHaveLength(PRINT_TEXT_MAX);
  });

  it("the edit refuses a name or note over the limit and writes nothing", () => {
    const a = spoolWith("MG-18");
    const target = usePrint(a, "Cél", 5, "2026-08-01");
    expect(() => updatePrintFacts(db(), target, { name: "x".repeat(PRINT_TEXT_MAX + 1), note: null, failed: false })).toThrow();
    expect(() => updatePrintFacts(db(), target, { name: "Cél", note: "x".repeat(PRINT_TEXT_MAX + 1), failed: false })).toThrow();
    expect(printsAll().find((p) => p.id === target)).toEqual(expect.objectContaining({ name: "Cél", note: "megjegyzés" }));
  });
});

describe("joinNotes", () => {
  it("is null with nothing to join, keeps the order, and trims", () => {
    expect(joinNotes([null, "  ", undefined as never])).toBeNull();
    expect(joinNotes(["  első ", null, "második"])).toBe(["első", "második"].join("\n"));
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

  it("the edit page reads the print's facts back, and an unknown print is no page", () => {
    const a = spoolWith("MG-8");
    const id = usePrint(a, "Kulcstartó", 5, "2026-08-02");
    updatePrintFacts(db(), id, { name: "", note: null, failed: true, failReason: "clog" });
    expect(loadPrint(id, db())).toEqual({
      id,
      name: "",
      note: null,
      failed: true,
      wasteG: null,
      failReason: "clog",
      project: null,
      printerProfileId: null,
    });
    expect(loadPrint(999999, db())).toBeNull();
  });
});

describe("the merge re-points printId only: the replayed spool state and the drying cache do not change", () => {
  it("the spool row (remaining, status, drying cache) and every replay field of its events stay the same, except printId", () => {
    const a = spoolWith("MG-20");
    const target = usePrint(a, "Cél", 30, "2026-08-01");
    const src = usePrint(a, "Forrás", 20, "2026-08-02");
    addSpoolEvent(a, { ...noEv, type: "dry", at: "2026-08-03", dryTempC: 60, dryHours: 4 } as never, db());

    const spoolBefore = db().select().from(schema.spools).where(eq(schema.spools.id, a)).get();
    const replayFields = (e: schema.SpoolEvent) => ({
      id: e.id,
      type: e.type,
      at: e.at,
      deltaG: e.deltaG,
      remainingG: e.remainingG,
      isEstimate: e.isEstimate,
      dryTempC: e.dryTempC,
      dryHours: e.dryHours,
      spoolId: e.spoolId,
    });
    const eventsBefore = eventsOfSpool(a).map(replayFields);

    mergePrints(db(), target, [src]);

    const spoolAfter = db().select().from(schema.spools).where(eq(schema.spools.id, a)).get();
    expect(spoolAfter).toEqual(spoolBefore);
    expect(spoolAfter?.lastDriedAt).toBe("2026-08-03");
    expect(eventsOfSpool(a).map(replayFields)).toEqual(eventsBefore);
    const printUses = eventsOfSpool(a).filter((e) => e.type === "print_use");
    expect(printUses.length).toBe(2);
    expect(printUses.every((e) => e.printId === target)).toBe(true);
  });
});

const eventsOfSpool = (spoolId: number) =>
  db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();

describe("the merge of a print that is gone: refused, nothing written", () => {
  it("a source that no longer exists refuses the merge with its own error, and the other sources do not move", () => {
    const a = spoolWith("MG-GONE-1");
    const target = usePrint(a, "Cél", 40, "2026-08-01");
    const alive = usePrint(a, "Él", 30, "2026-08-02");
    const gone = usePrint(a, "Eltűnt", 20, "2026-08-03");
    // another tab removes the print while this one still ticks it
    db().delete(schema.spoolEvents).where(eq(schema.spoolEvents.printId, gone)).run();
    db().delete(schema.prints).where(eq(schema.prints.id, gone)).run();
    const targetBefore = loadPrint(target, db());
    expect(() => mergePrints(db(), target, [alive, gone])).toThrow("prints.error.mergeMissing");
    // nothing moved: the live source still owns its events, and the target is as it was
    expect(eventsOfPrint(alive).length).toBeGreaterThan(0);
    expect(eventsOfPrint(target).length).toBeGreaterThan(0);
    expect(loadPrint(target, db())).toEqual(targetBefore);
    expect(printsAll().map((p) => p.id)).toContain(alive);
  });

  it("the same merge with every source present still succeeds", () => {
    const a = spoolWith("MG-GONE-2");
    const target = usePrint(a, "Cél", 40, "2026-08-01");
    const src = usePrint(a, "Forrás", 30, "2026-08-02");
    mergePrints(db(), target, [src]);
    expect(printsAll().map((p) => p.id)).not.toContain(src);
  });
});
