import { eq, inArray, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";

// The prints (one print = a name, a note and a failed flag; each of its spool events is one spool's share of it).
// Every write of a print_use event goes through these helpers, and every path that deletes events calls
// pruneEmptyPrints in the same transaction, so a print without events never stays behind (the rule the migration 0005 starts).

export interface PrintFacts {
  name: string;
  note: string | null;
  failed: boolean;
}

/** The longest name or note a print keeps (the merge joins notes up to this length, the edit refuses longer text). */
export const PRINT_TEXT_MAX = 2000;

/** Writes a new print and returns its id. */
export function createPrint(db: DBX, p: PrintFacts): number {
  return db.insert(schema.prints).values({ name: p.name, note: p.note, failed: p.failed }).returning({ id: schema.prints.id }).get().id;
}

/** Renames a print. Only the name: the note and the failed flag are edited on the print list (Q3), not on the event form. */
export function renamePrint(db: DBX, printId: number, name: string) {
  db.update(schema.prints).set({ name }).where(eq(schema.prints.id, printId)).run();
}

/**
 * Edits a print's own facts (Q4, the print's page): its name, its note and its failed flag. An unknown print is refused. An empty
 * name is allowed: it is the unnamed print, the list shows its fallback label.
 */
export function updatePrintFacts(db: DBX, printId: number, p: PrintFacts) {
  const row = db.select({ id: schema.prints.id }).from(schema.prints).where(eq(schema.prints.id, printId)).get();
  if (!row) throw new AppError("prints.error.notFound");
  if (Array.from(p.name).length > PRINT_TEXT_MAX || Array.from(p.note ?? "").length > PRINT_TEXT_MAX) {
    throw new AppError("prints.error.tooLong");
  }
  db.update(schema.prints).set({ name: p.name, note: p.note, failed: p.failed }).where(eq(schema.prints.id, printId)).run();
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
 * Merges prints (Q4, the list's merge): every event of the sources moves to the target, then the prints left without events are
 * removed by the same prune every deletion uses. The target keeps its name and its failed flag. Its name is filled from the first
 * ticked print with a name when the target is unnamed; its note gets the notes of the sources below its own (see joinNotes).
 * One transaction; a target that does not exist is refused, and a source equal to the target is ignored. A joined note longer than
 * PRINT_TEXT_MAX refuses the whole merge before anything is written.
 */
export function mergePrints(db: DBX, targetId: number, sourceIds: number[]) {
  const sources = [...new Set(sourceIds)].filter((id) => id !== targetId);
  const write = (tx: DBX) => {
    const target = tx
      .select({ id: schema.prints.id, name: schema.prints.name, note: schema.prints.note })
      .from(schema.prints)
      .where(eq(schema.prints.id, targetId))
      .get();
    if (!target) throw new AppError("prints.error.notFound");
    if (sources.length === 0) return;
    const rows = tx
      .select({ id: schema.prints.id, name: schema.prints.name, note: schema.prints.note })
      .from(schema.prints)
      .where(inArray(schema.prints.id, sources))
      .all();
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    const ordered = sources.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const name = target.name.trim() ? target.name : (ordered.find((s) => s.name.trim())?.name.trim() ?? target.name);
    const note = joinNotes([target.note, ...ordered.map((s) => s.note)]);
    if (note !== null && Array.from(note).length > PRINT_TEXT_MAX) throw new AppError("prints.error.mergeTooLong");
    tx.update(schema.prints).set({ name, note }).where(eq(schema.prints.id, targetId)).run();
    tx.update(schema.spoolEvents).set({ printId: targetId }).where(inArray(schema.spoolEvents.printId, sources)).run();
    pruneEmptyPrints(tx);
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
}

/** The list's merge, on the application database (the form action calls this: pages and actions do not reach the database). */
export function mergeListedPrints(targetId: number, sourceIds: number[]) {
  mergePrints(getDb(), targetId, sourceIds);
}

/** The edit page's save, on the application database (the form action calls this, as the merge does). */
export function updateListedPrintFacts(printId: number, p: PrintFacts) {
  updatePrintFacts(getDb(), printId, p);
}
