import { eq, inArray, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { audit } from "../audit";
import { storedT } from "../settings";
import { optProject } from "./input";
import { cleanProject } from "./print-project";
import { NO_OUTCOME_FACTS, resolveFacts } from "./print-waste";

// The prints (one print = a name, a note, a failed flag and its waste grams or failure reason; each of its spool events is one
// spool's share of it).
// The event table is written by the event writers only (spools.ts, spool-event-update.ts, import-json.ts): the merge that
// re-points events lives in spools.ts. Every path that deletes events calls pruneEmptyPrints in the same transaction, so a
// print without events never stays behind (the rule the migration 0005 starts).

export interface PrintFacts {
  name: string;
  note: string | null;
  failed: boolean;
  /** the printer profile the print was made on; null for none, undefined leaves it as it is (update only) */
  printerProfileId?: number | null;
  /** grams of a successful print that went to waste, and why a failed one failed (print-waste.ts holds the rules); null
   * clears, undefined keeps the stored value (update only) */
  wasteG?: number | null;
  failReason?: string | null;
  /** the project of the print; null or a blank text is none, undefined leaves it as it is (update only) */
  project?: string | null;
}

/** A new print. A waste figure is checked against the grams the print uses (`totalG`), so the two come together. */
export type NewPrint = PrintFacts & ({ wasteG?: null; totalG?: number } | { wasteG: number | null; totalG: number });

/** The longest name or note a print keeps (the merge joins notes up to this length, the edit refuses longer text). */
export const PRINT_TEXT_MAX = 2000;

/** The printer of a print made without one named: the only printer profile there is, and none when there are zero or several. */
function onlyPrinterId(db: DBX): number | null {
  const rows = db.select({ id: schema.printerProfiles.id }).from(schema.printerProfiles).limit(2).all();
  return rows.length === 1 ? (rows[0]?.id ?? null) : null;
}

/** A printer profile id must name a profile that exists: an unknown one is refused (null or undefined means no printer). */
function assertPrinter(db: DBX, printerProfileId: number | null | undefined) {
  if (printerProfileId == null) return;
  const printer = db
    .select({ id: schema.printerProfiles.id })
    .from(schema.printerProfiles)
    .where(eq(schema.printerProfiles.id, printerProfileId))
    .get();
  if (!printer) throw new AppError("prints.error.printerUnknown");
}

/** The name a print shows in the log: its own, or the label of the unnamed print. */
function printLabel(db: DBX, name: string): string {
  return name.trim() || storedT(db)("prints.unnamed");
}

/** Logs a print that was recorded on the print entry form. */
export function logPrintCreated(db: DBX, printId: number, name: string) {
  audit("print", printId, "print-create", storedT(db)("audit.print.create", { name: printLabel(db, name) }), db);
}

/** Logs the merge of `count` prints into the target. */
export function logPrintsMerged(db: DBX, targetId: number, name: string, count: number) {
  audit("print", targetId, "print-merge", storedT(db)("audit.print.merge", { name: printLabel(db, name), count }), db);
}

/** The grams a print used: the sum over its spool events (an event without a change in grams, an old import, counts as 0). */
export function printTotalG(db: DBX, printId: number): number {
  const row = db
    .select({ usedG: sql<number>`-COALESCE(SUM(${schema.spoolEvents.deltaG}), 0)` })
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.printId, printId))
    .get();
  return row?.usedG ?? 0;
}

/** Writes a new print and returns its id. */
export function createPrint(db: DBX, p: NewPrint): number {
  // a caller that names no printer gets the only printer there is (exactly one profile); an explicit null stays none
  const printerProfileId = p.printerProfileId === undefined ? onlyPrinterId(db) : p.printerProfileId;
  assertPrinter(db, printerProfileId);
  const facts = resolveFacts(NO_OUTCOME_FACTS, p, p.totalG ?? 0);
  return db
    .insert(schema.prints)
    .values({ name: p.name, note: p.note, failed: p.failed, printerProfileId, project: cleanProject(p.project), ...facts })
    .returning({ id: schema.prints.id })
    .get().id;
}

/** Renames a print. Only the name: the note and the failed flag are edited on the print list, not on the event form. */
export function renamePrint(db: DBX, printId: number, name: string) {
  db.update(schema.prints).set({ name }).where(eq(schema.prints.id, printId)).run();
}

/**
 * Edits a print's own facts: its name, its note, its failed flag, its waste grams and its failure reason. An unknown print is
 * refused. An empty name is allowed: it is the unnamed print, the list shows its fallback label.
 */
export function updatePrintFacts(db: DBX, printId: number, p: PrintFacts) {
  const row = db
    .select({ wasteG: schema.prints.wasteG, failReason: schema.prints.failReason })
    .from(schema.prints)
    .where(eq(schema.prints.id, printId))
    .get();
  if (!row) throw new AppError("prints.error.notFound");
  if (Array.from(p.name).length > PRINT_TEXT_MAX || Array.from(p.note ?? "").length > PRINT_TEXT_MAX) {
    throw new AppError("prints.error.tooLong");
  }
  assertPrinter(db, p.printerProfileId);
  const printer = p.printerProfileId === undefined ? {} : { printerProfileId: p.printerProfileId };
  const facts = resolveFacts(row, p, printTotalG(db, printId));
  const project = p.project === undefined ? {} : { project: cleanProject(p.project) };
  db.update(schema.prints)
    .set({ name: p.name, note: p.note, failed: p.failed, ...printer, ...project, ...facts })
    .where(eq(schema.prints.id, printId))
    .run();
}

/**
 * Sets the project of several prints at once; null clears it. All or nothing: every id must name a print, and a blank or too
 * long text is refused before anything is written (a blank one is not "clear", so a caller cannot mass-clear by accident).
 * One audit row per call.
 */
export function setPrintsProject(db: DBX, printIds: number[], project: string | null) {
  const ids = [...new Set(printIds)];
  if (ids.length === 0) throw new AppError("prints.error.noneTicked");
  if (project !== null && cleanProject(project) === null) throw new AppError("prints.error.projectEmpty");
  const value = optProject.parse(project);
  const write = (tx: DBX) => {
    const found = tx.select({ id: schema.prints.id }).from(schema.prints).where(inArray(schema.prints.id, ids)).all();
    if (found.length !== ids.length) throw new AppError("prints.error.notFound");
    tx.update(schema.prints).set({ project: value }).where(inArray(schema.prints.id, ids)).run();
    const st = storedT(tx);
    const summary =
      value === null
        ? st("audit.print.projectClear", { count: ids.length })
        : st("audit.print.projectSet", { count: ids.length, project: value });
    audit("print", ids.length === 1 ? (ids[0] ?? null) : null, "print-project", summary, tx);
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
}

/** setPrintsProject on the application database (the form action and the capability call this). */
export function setListedPrintsProject(printIds: number[], project: string | null) {
  setPrintsProject(getDb(), printIds, project);
}

/** Deletes the prints no spool event refers to any more. Idempotent: a call where nothing is orphaned is a no-op. */
export function pruneEmptyPrints(db: DBX) {
  db.delete(schema.prints)
    .where(sql`NOT EXISTS (SELECT 1 FROM ${schema.spoolEvents} WHERE ${schema.spoolEvents.printId} = ${schema.prints.id})`)
    .run();
}

/**
 * The read view of a spool event list: a print_use event shows its print's name as its note, which is where the form and the
 * event list read the name from. Other events are returned as they are. The rows are copies; the stored rows are not touched.
 */
export function withPrintNames<T extends { type: string; printId: number | null; note: string | null }>(db: DBX, rows: T[]): T[] {
  const ids = [...new Set(rows.flatMap((r) => (r.printId === null ? [] : [r.printId])))];
  if (!ids.length) return rows;
  const names = new Map(
    db
      .select({ id: schema.prints.id, name: schema.prints.name })
      .from(schema.prints)
      .where(inArray(schema.prints.id, ids))
      .all()
      .map((p) => [p.id, p.name] as const),
  );
  return rows.map((r) => (r.printId !== null && names.has(r.printId) ? { ...r, note: names.get(r.printId) ?? null } : r));
}

/**
 * The notes of merged prints, one under the other: the first is the target's, the others follow in the order given. An empty
 * note and a note already in the text are skipped. Null when nothing is left. The length is not cut here: a merge whose joined
 * note is longer than PRINT_TEXT_MAX is refused by mergePrints, so no note is ever shortened without the user knowing.
 */
export function joinNotes(notes: (string | null)[]): string | null {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const n of notes) {
    const t = (n ?? "").trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    parts.push(t);
  }
  return parts.length === 0 ? null : parts.join("\n");
}

/**
 * The edit page's save, on the application database (the form action and the capability call this, as the merge does). The
 * text is normalised here, not in the caller: the name is trimmed (an empty name is the unnamed print), an empty note is none.
 */
export function updateListedPrintFacts(printId: number, p: PrintFacts) {
  const db = getDb();
  const name = p.name.trim();
  // the same rule as every other input: cleaned, a blank one clears, a too long one is refused; left out keeps the stored one
  const project = p.project === undefined ? undefined : optProject.parse(p.project);
  db.transaction((tx) => {
    updatePrintFacts(tx, printId, { ...p, name, note: p.note?.trim() || null, project });
    audit("print", printId, "print-update", storedT(tx)("audit.print.update", { name: printLabel(tx, name) }), tx);
  });
}
