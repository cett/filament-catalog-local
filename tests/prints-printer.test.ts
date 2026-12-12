import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { createPrint, updatePrintFacts } from "@/server/stock/prints";
import { mergePrints } from "@/server/stock/spools";
import { listPrinterChoices, loadPrint } from "@/server/prints";
import { profile } from "./helpers";

// The printer of a print (issue #73, slice 3): an optional printer profile per print. Unknown printers are refused, an update
// without the field keeps the printer, a deleted printer leaves its prints without one, a merge gives an empty target the first
// printer a source names, and migration 0006 sets the printer of the old prints only when there is exactly one printer profile.

const db = () => getDb();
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

function printer(name: string | null) {
  return db().insert(schema.printerProfiles).values({ name, active: true }).returning({ id: schema.printerProfiles.id }).get().id;
}

function spoolWith(sku: string) {
  const pid = createProfile(profile({ sku }));
  return addSpool(pid, { ...noSpool }).id;
}

function namedPrint(spoolId: number, name: string, usedG: number, at = "2026-08-01") {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: name, printFailed: false } as never);
  return db().select({ id: schema.prints.id }).from(schema.prints).where(eq(schema.prints.name, name)).get()?.id ?? 0;
}

function refusedKey(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.key : undefined;
  }
  return undefined;
}

beforeEach(() => {
  db().update(schema.prints).set({ printerProfileId: null }).run();
});

describe("the printer of a print: created, refused when unknown, kept or changed by an update", () => {
  it("a print is created with its printer, and loadPrint reads it back", () => {
    const p = printer("Prusa Alfa");
    const id = createPrint(db(), { name: "Nyomtatott", note: null, failed: false, printerProfileId: p });
    expect(loadPrint(id, db())?.printerProfileId).toBe(p);
  });

  it("an unknown printer is refused with the printerUnknown key, and nothing is written", () => {
    const before = db().select({ id: schema.prints.id }).from(schema.prints).all().length;
    expect(refusedKey(() => createPrint(db(), { name: "Idegen", note: null, failed: false, printerProfileId: 999999 }))).toBe(
      "prints.error.printerUnknown",
    );
    expect(db().select({ id: schema.prints.id }).from(schema.prints).all().length).toBe(before);
  });

  it("an update without the printer field keeps the printer; null clears it; a number sets it", () => {
    const a = printer("Prusa Beta");
    const b = printer("Prusa Gamma");
    const id = createPrint(db(), { name: "Frissites", note: null, failed: false, printerProfileId: a });
    updatePrintFacts(db(), id, { name: "Frissites", note: null, failed: false });
    expect(loadPrint(id, db())?.printerProfileId).toBe(a);
    updatePrintFacts(db(), id, { name: "Frissites", note: null, failed: false, printerProfileId: b });
    expect(loadPrint(id, db())?.printerProfileId).toBe(b);
    updatePrintFacts(db(), id, { name: "Frissites", note: null, failed: false, printerProfileId: null });
    expect(loadPrint(id, db())?.printerProfileId).toBeNull();
  });
});

describe("the printer of a print: a deleted printer, the merge, and the choice list", () => {
  it("deleting the printer profile leaves its prints without one (ON DELETE SET NULL), the print stays", () => {
    const p = printer("Prusa Delta");
    const id = createPrint(db(), { name: "Torolt-gep", note: null, failed: false, printerProfileId: p });
    db().delete(schema.printerProfiles).where(eq(schema.printerProfiles.id, p)).run();
    expect(loadPrint(id, db())).not.toBeNull();
    expect(loadPrint(id, db())?.printerProfileId).toBeNull();
  });

  it("a merge gives an empty target the first printer a source names; a target with a printer keeps it", () => {
    const s = spoolWith("PRINTER-MERGE");
    const p1 = printer("Prusa Epsilon");
    const p2 = printer("Prusa Zeta");
    const target = namedPrint(s, "Cel-nyomtato", 10, "2026-08-01");
    const src = namedPrint(s, "Forras-nyomtato", 5, "2026-08-02");
    updatePrintFacts(db(), src, { name: "Forras-nyomtato", note: null, failed: false, printerProfileId: p1 });
    mergePrints(db(), target, [src]);
    expect(loadPrint(target, db())?.printerProfileId).toBe(p1);

    const s2 = spoolWith("PRINTER-MERGE-2");
    const keep = namedPrint(s2, "Megtartott", 4, "2026-08-03");
    const other = namedPrint(s2, "Masik", 4, "2026-08-04");
    updatePrintFacts(db(), keep, { name: "Megtartott", note: null, failed: false, printerProfileId: p2 });
    updatePrintFacts(db(), other, { name: "Masik", note: null, failed: false, printerProfileId: p1 });
    mergePrints(db(), keep, [other]);
    expect(loadPrint(keep, db())?.printerProfileId).toBe(p2);
  });

  it("the choice list has every printer profile, with its name (or none), in id order", () => {
    const a = printer("Lista-A");
    const b = printer(null);
    const ids = listPrinterChoices(db())
      .map((c) => c.id)
      .filter((id) => id === a || id === b);
    expect(ids).toEqual([a, b]);
    expect(listPrinterChoices(db()).find((c) => c.id === b)?.name).toBeNull();
  });
});

describe("migration 0006: the data step gives the old prints the printer only with exactly one printer profile", () => {
  // the statement the migration file runs after the ALTER: read from the file, so the test checks what ships
  function dataStatement(): string {
    const file = fs.readFileSync(path.resolve(import.meta.dirname, "..", "drizzle", "0006_prints_printer.sql"), "utf8");
    const stmt = file
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^\s*--[^\n]*\n/gm, "").trim())
      .find((x) => x.startsWith("UPDATE"));
    if (!stmt) throw new Error("no UPDATE statement in 0006");
    return stmt;
  }

  it("one printer profile: every print without a printer gets it", () => {
    db().delete(schema.printerProfiles).run();
    const only = printer("Egyetlen");
    const s = spoolWith("MIG-ONE");
    const a = namedPrint(s, "Regi-egy", 3, "2026-07-01");
    const b = namedPrint(s, "Regi-ketto", 3, "2026-07-02");
    db().update(schema.prints).set({ printerProfileId: null }).run();
    db().run(sql.raw(dataStatement()));
    expect(loadPrint(a, db())?.printerProfileId).toBe(only);
    expect(loadPrint(b, db())?.printerProfileId).toBe(only);
  });

  it("two printer profiles: nothing is set, and zero profiles change nothing", () => {
    db().delete(schema.printerProfiles).run();
    const s = spoolWith("MIG-TWO");
    const a = namedPrint(s, "Regi-ket-gep", 3, "2026-07-03");
    printer("Elso");
    printer("Masodik");
    db().update(schema.prints).set({ printerProfileId: null }).run();
    db().run(sql.raw(dataStatement()));
    expect(loadPrint(a, db())?.printerProfileId).toBeNull();

    db().delete(schema.printerProfiles).run();
    db().run(sql.raw(dataStatement()));
    expect(loadPrint(a, db())?.printerProfileId).toBeNull();
  });
});

describe("a print made without a named printer gets the only printer, and none with two", () => {
  it("one printer profile: a print logged from a spool (its own new print) gets that printer", () => {
    db().delete(schema.printerProfiles).run();
    const only = printer("Egyedul-gep");
    const s = spoolWith("ONLY-SPOOL");
    const id = namedPrint(s, "Tekercs-oldali", 4, "2026-08-10");
    expect(loadPrint(id, db())?.printerProfileId).toBe(only);
  });

  it("two printer profiles: the same print from a spool gets none, since the choice is not made here", () => {
    db().delete(schema.printerProfiles).run();
    printer("Gep-egy");
    printer("Gep-ketto");
    const s = spoolWith("TWO-SPOOL");
    const id = namedPrint(s, "Ket-gep-tekercs", 4, "2026-08-11");
    expect(loadPrint(id, db())?.printerProfileId).toBeNull();
  });
});
