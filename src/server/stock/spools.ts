import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import type { TFn } from "@/i18n/core";
import { AppError, appMsg } from "@/i18n/errors";
import { SPOOL_EVENT_TYPES, SPOOL_STATUSES, spoolStatusKey, type SpoolStatus } from "@/lib/fields";
import { todayIso } from "@/lib/format";
import { emptyToNull } from "@/lib/parse";
import { audit } from "../audit";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { createPrint, joinNotes, logPrintsMerged, PRINT_TEXT_MAX, printTotalG, pruneEmptyPrints } from "./prints";
import { effectiveWasteG } from "./print-waste";
import { optDate, optFailReason, optNum, optProject, optText } from "./input";
import { storedEventCost } from "./cost";
import { fillUnknownCosts } from "./fill-costs";
import { setSpoolLocation, spoolTargetOf } from "./spool-location";
import {
  BASE_EVENT_STATE,
  composeStatusNote,
  compareEvents,
  deriveSpoolState,
  eventInputFromRow,
  eventStateOf,
  stepSpoolState,
  type DerivedSpool,
  type EventFacts,
  type EventInput,
  type SpoolEventState,
  type StepContext,
} from "./spool-state";

export function nextSpoolCode(db: DBX): string {
  const row = db
    .select({ max: sql<number>`coalesce(max(${schema.spools.id}), 0)` })
    .from(schema.spools)
    .get();
  let n = (row?.max ?? 0) + 1;
  for (;;) {
    const code = `FC-${String(n).padStart(4, "0")}`;
    if (!db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.code, code)).get()) return code;
    n++;
  }
}

// ---- tekercs ----------------------------------------------------------------------------

export const spoolInput = z.object({
  status: z.enum(SPOOL_STATUSES).default("sealed"),
  initialWeightG: optNum(0, 20000),
  remainingG: optNum(0, 20000, "spool.form.remaining"),
  remainingOrigin: z.preprocess(emptyToNull, z.enum(["measured", "estimate"]).nullable()),
  receivedAt: optDate,
  openedAt: optDate,
  location: optText(200),
  /** a storage place of the tree; when given it wins over `location` */
  locationId: z.number().int().positive().nullable().optional(),
  storageMethod: optText(200),
  moistureState: optText(200),
  notes: optText(4000),
});

export function addSpool(
  profileId: number,
  input: z.input<typeof spoolInput>,
  opts: { isDemo?: boolean } = {},
  db: DBX = getDb(),
): { id: number; code: string } {
  const v = spoolInput.parse(input);
  if (v.remainingG !== null && !v.remainingOrigin) v.remainingOrigin = "estimate";
  if (v.remainingG === null) v.remainingOrigin = null;
  // the place is not part of the row written here: setSpoolLocation is its only writer
  const { location, locationId, ...fields } = v;
  const write = (tx: DBX) => {
    // a profile that does not exist is a refusal the caller can read (an agent names the id itself), not a foreign-key fault
    if (!tx.select({ id: schema.materialProfiles.id }).from(schema.materialProfiles).where(eq(schema.materialProfiles.id, profileId)).get())
      throw new AppError("stock.error.unknownProfile", { id: profileId });
    const code = nextSpoolCode(tx);
    const row = tx
      .insert(schema.spools)
      .values({ ...fields, code, profileId, isDemo: opts.isDemo ?? false })
      .returning({ id: schema.spools.id })
      .get();
    setSpoolLocation(tx, row.id, spoolTargetOf(locationId, location), { reindex: false });
    audit("spool", row.id, "create", storedT(tx)("audit.spool.create", { code }), tx);
    reindexProfile(profileId, tx);
    return { id: row.id, code };
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}

export function updateSpool(spoolId: number, input: z.input<typeof spoolInput>, db: DBX = getDb()) {
  const before = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!before) throw new AppError("stock.error.spoolNotFound");
  const v = spoolInput.parse(input);
  if (v.remainingG === null) v.remainingOrigin = null;
  else if (!v.remainingOrigin) v.remainingOrigin = "estimate";
  if (v.status === "open" && !v.openedAt && before.status === "sealed") v.openedAt = todayIso();
  // a new initial weight (or a new price, through the purchase) can make a print's cost known: the same transaction fills it
  const { location, locationId, ...fields } = v;
  const write = (tx: DBX) => {
    tx.update(schema.spools)
      .set({ ...fields, updatedAt: new Date().toISOString() })
      .where(eq(schema.spools.id, spoolId))
      .run();
    setSpoolLocation(tx, spoolId, spoolTargetOf(locationId, location), { reindex: false });
    fillUnknownCosts(tx, [spoolId]);
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
  if (before.status !== v.status) {
    const st = storedT(db);
    audit(
      "spool",
      spoolId,
      "status",
      st("audit.spool.status", { code: before.code, from: st(spoolStatusKey(before.status)), to: st(spoolStatusKey(v.status)) }),
      db,
    );
  }
  reindexProfile(before.profileId, db);
}

/** The fields of a spool that a partial update can change (all of the form's fields). */
export type SpoolPatch = Partial<z.input<typeof spoolInput>>;

/**
 * A field-partial update: the stored row is laid under the patch and the whole goes through updateSpool, so every rule of the form
 * (ranges, dates, the opened-at default, the audit line, the cost refill) applies unchanged. A field that is `undefined` keeps its
 * stored value; an explicit `null` clears it. The origin of the remaining weight follows the form's rule: a new `remainingG` with no
 * origin of its own is an estimate (the stored origin belongs to the old figure), and a patch without `remainingG` keeps the origin.
 */
export function patchSpool(spoolId: number, patch: SpoolPatch, db: DBX = getDb()) {
  const before = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!before) throw new AppError("stock.error.spoolNotFound");
  const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const stored = {
    status: before.status as SpoolStatus,
    initialWeightG: before.initialWeightG,
    remainingG: before.remainingG,
    remainingOrigin: before.remainingOrigin,
    receivedAt: before.receivedAt,
    openedAt: before.openedAt,
    location: before.location,
    storageMethod: before.storageMethod,
    moistureState: before.moistureState,
    notes: before.notes,
  };
  const newFigure = patch.remainingG !== undefined && patch.remainingOrigin === undefined;
  updateSpool(spoolId, { ...stored, ...(newFigure ? { remainingOrigin: null } : {}), ...given }, db);
}

export function deleteSpool(spoolId: number, db: DBX = getDb()) {
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) return;
  db.delete(schema.spools).where(eq(schema.spools.id, spoolId)).run();
  pruneEmptyPrints(db);
  audit("spool", spoolId, "delete", storedT(db)("audit.spool.delete", { code: s.code }), db);
  reindexProfile(s.profileId, db);
}

const spoolEventShape = z.object({
  type: z.enum(SPOOL_EVENT_TYPES),
  at: z
    .string()
    .trim()
    .min(8)
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), appMsg("validation.invalidDate")),
  /** mérésnél: a mért maradék (g) */
  remainingG: optNum(0, 20000, "spool.event.remaining"),
  /** nyomtatásnál: felhasznált mennyiség (g) */
  usedG: optNum(0, 20000, "spool.event.used"),
  isEstimate: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).default(false),
  dryTempC: optNum(20, 200),
  dryHours: optNum(0, 96),
  newStatus: z.preprocess(emptyToNull, z.enum(SPOOL_STATUSES).nullable()),
  /** print_use: the print's name (the item). Required for a new print; for the other types it is the event's note. */
  note: optText(2000),
  /** print_use, a new print only: its own note, its failed flag, its waste grams and its failure reason (the edit form does
   * not send them). */
  printNote: optText(2000).optional(),
  printProject: optProject.optional(),
  printFailed: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).default(false),
  printWasteG: optNum(0, 20000, "spool.event.waste").optional(),
  printFailReason: optFailReason.optional(),
});

/**
 * The rules of one event. `namedPrint`: a new print_use event needs its name (the add form). An edit does not: a print stored
 * without a name (an event from before the prints, or a rename to an empty name) must still be editable, e.g. its date.
 */
const eventRules = (namedPrint: boolean) =>
  spoolEventShape
    .superRefine((v, ctx) => {
      if (v.type === "measure" && v.remainingG === null)
        ctx.addIssue({ code: "custom", message: appMsg("validation.needRemaining"), path: ["remainingG"] });
      if (v.type === "print_use" && v.usedG === null)
        ctx.addIssue({ code: "custom", message: appMsg("validation.needUsed"), path: ["usedG"] });
      if (namedPrint && v.type === "print_use" && v.note === null)
        ctx.addIssue({ code: "custom", message: appMsg("validation.needPrintName"), path: ["note"] });
      if (v.type === "status" && v.newStatus === null)
        ctx.addIssue({ code: "custom", message: appMsg("validation.needStatus"), path: ["newStatus"] });
    })
    // The drying fields belong to dry events only, and the print fields to print_use events only: any other type stores them as
    // empty, whether it is added or edited.
    .transform((v) => {
      const out = v.type === "dry" ? v : { ...v, dryTempC: null, dryHours: null };
      return out.type === "print_use"
        ? out
        : { ...out, printNote: null, printProject: null, printFailed: false, printWasteG: null, printFailReason: null };
    });

/** A new event: the add form (its print needs a name). */
export const spoolEventInput = eventRules(true);
/** An edit: the edit form and the print an edit creates (its name may stay empty, see eventRules). */
export const spoolEventEditInput = eventRules(false);

/** The calculation context of one spool: its full weight and the moisture text in the language the app is set to. */
export function spoolStepContext(initialWeightG: number | null, st: TFn): StepContext {
  return { initialWeightG, moistureText: (date) => st("stock.moistureDried", { date }) };
}

/** The note a stored event carries: a status event starts it with the label of the status it sets. */
export function storedEventNote(type: string, newStatus: SpoolStatus | null, note: string | null, st: TFn): string | null {
  return type === "status" && newStatus ? composeStatusNote(st(spoolStatusKey(newStatus)), note) : note;
}

type StoredSnapshot = { id: number; deltaG: number | null; remainingG: number | null; isEstimate: boolean };

/**
 * Writes the result of a replay: the managed fields of the spool and the snapshot of every event whose snapshot changed. The
 * other columns of the spool and of the events are not touched.
 */
export function writeDerivedSpool(spoolId: number, derived: DerivedSpool, stored: StoredSnapshot[], db: DBX) {
  db.update(schema.spools)
    .set({ ...derived.state, updatedAt: new Date().toISOString() })
    .where(eq(schema.spools.id, spoolId))
    .run();
  for (const e of derived.events) {
    const old = stored.find((r) => r.id === e.id);
    if (!old) continue;
    const snap = e.snapshot;
    if (old.deltaG === snap.deltaG && old.remainingG === snap.remainingG && old.isEstimate === snap.isEstimate) continue;
    db.update(schema.spoolEvents)
      .set({ deltaG: snap.deltaG, remainingG: snap.remainingG, isEstimate: snap.isEstimate })
      .where(eq(schema.spoolEvents.id, e.id as number))
      .run();
  }
}

/**
 * Tekercsesemény rögzítése. A maradék SOHA nem kitalált érték:
 *  - mérés → mért (vagy kifejezetten becsültnek jelölt) érték;
 *  - nyomtatás → csak akkor számolunk maradékot, ha van kiinduló érték; az eredmény mindig „becslés”.
 *
 * Az esemény hatását a közös számítás adja (spool-state.ts), ugyanaz, mint a szerkesztésnél és a törlésnél.
 *  - Ha az új esemény nem előzi meg egyetlen tárolt eseményt sem (a megszokott eset: sorrendben vesszük fel), az eddigi
 *    tekercs-állapotból lépünk tovább: a kézzel átírt tekercs-adat megmarad, ahogy eddig is.
 *  - Ha visszamenőleges dátumú (egy tárolt esemény később van nála), NEM ír semmit (AppError eventBackdated): az újraszámolás
 *    összegzőt és jóváhagyást kér, lásd planSpoolEventChange / applySpoolEventChange `kind: "add"`.
 */
export function addSpoolEvent(
  spoolId: number,
  input: z.input<typeof spoolEventInput>,
  db: DBX = getDb(),
  // a print_use event joins this print instead of writing a new one (the multi-spool entry writes one print for all its lines)
  existingPrintId: number | null = null,
) {
  const v = spoolEventInput.parse(input);
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) throw new AppError("stock.error.spoolNotFound");
  const st = storedT(db);
  const ctx = spoolStepContext(s.initialWeightG, st);
  const facts: EventFacts = {
    id: null,
    type: v.type,
    at: v.at,
    remainingG: v.remainingG,
    usedG: v.usedG,
    isEstimate: v.isEstimate,
    newStatus: v.newStatus,
    dryTempC: v.dryTempC,
    dryHours: v.dryHours,
  };
  const stored = db.select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).all();
  // a back-dated event recalculates the later events and the spool: it never goes in silently, it needs the summary
  // (planSpoolEventChange with kind "add"), where the user sees what changes and confirms
  if (stored.some((e) => compareEvents(e, facts) > 0)) throw new AppError("stock.error.eventBackdated");
  const step = stepSpoolState(eventStateOf(s), facts, ctx);

  // a print_use event is one spool's share of a print: the print is written in the same transaction, and the event
  // carries no note of its own (the name is the print's)
  const write = (tx: DBX) => {
    // a spool event is data, not a log line: the print it starts is not logged here (the demo and the event form write many).
    // The print entry form logs its print once, in addPrintEntry.
    const printId =
      v.type === "print_use"
        ? (existingPrintId ??
          createPrint(tx, {
            name: v.note ?? "",
            note: v.printNote ?? null,
            project: v.printProject,
            failed: v.printFailed,
            wasteG: v.printWasteG ?? null,
            failReason: v.printFailReason,
            totalG: v.usedG ?? 0,
          }))
        : null;
    tx.insert(schema.spoolEvents)
      .values({
        spoolId,
        type: v.type,
        at: v.at,
        dryTempC: v.dryTempC,
        dryHours: v.dryHours,
        note: v.type === "print_use" ? null : storedEventNote(v.type, v.newStatus, v.note, st),
        printId,
        deltaG: step.snapshot.deltaG,
        remainingG: step.snapshot.remainingG,
        isEstimate: step.snapshot.isEstimate,
        // the print's material cost, frozen now: the price in force when the print is recorded
        ...(v.type === "print_use" && v.usedG !== null ? storedEventCost(tx, spoolId, v.usedG) : {}),
      })
      .run();
    tx.update(schema.spools)
      .set({ ...step.state, updatedAt: new Date().toISOString() })
      .where(eq(schema.spools.id, spoolId))
      .run();
    if (v.type === "status" && v.newStatus)
      audit(
        "spool",
        spoolId,
        "status",
        st("audit.spool.status", { code: s.code, from: st(spoolStatusKey(s.status)), to: st(spoolStatusKey(v.newStatus)) }),
        tx,
      );
    reindexProfile(s.profileId, tx);
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}

/**
 * Takes back events the slot view has just recorded (slot-ops.ts, its undo): removes them and writes the event-managed fields
 * back as they were before. No replay on purpose: a replay starts from the base state and would lose a remaining weight that
 * was typed by hand. Only for events that start no print (status, measure).
 */
export function revertSpoolEvents(spoolId: number, eventIds: readonly number[], state: SpoolEventState, db: DBX) {
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) throw new AppError("stock.error.spoolNotFound");
  db.delete(schema.spoolEvents)
    .where(and(eq(schema.spoolEvents.spoolId, spoolId), inArray(schema.spoolEvents.id, [...eventIds])))
    .run();
  db.update(schema.spools)
    .set({ ...state, updatedAt: new Date().toISOString() })
    .where(eq(schema.spools.id, spoolId))
    .run();
  if (s.status !== state.status) {
    const st = storedT(db);
    audit(
      "spool",
      spoolId,
      "status",
      st("audit.spool.status", { code: s.code, from: st(spoolStatusKey(s.status)), to: st(spoolStatusKey(state.status)) }),
      db,
    );
  }
  reindexProfile(s.profileId, db);
}

/**
 * Writes the drying cache (the three last-drying fields) of a spool from its stored event list. The same replay the other
 * writers use (spool-state.ts), and only those three fields are written: a bulk write of events (the JSON import) calls this
 * after its inserts, so the cache is never a second rule. A spool that is gone is a no-op.
 */
export function syncSpoolDrying(spoolId: number, db: DBX) {
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) return;
  const facts: EventInput[] = [];
  for (const row of db.select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).all()) {
    const input = eventInputFromRow(row);
    // a status event whose status label is unreadable has no input: it does not touch the drying fields either way
    if (input) facts.push(input);
  }
  const { state } = deriveSpoolState(BASE_EVENT_STATE, facts, spoolStepContext(s.initialWeightG, storedT(db)));
  db.update(schema.spools)
    .set({ lastDriedAt: state.lastDriedAt, lastDryTempC: state.lastDryTempC, lastDryHours: state.lastDryHours })
    .where(eq(schema.spools.id, spoolId))
    .run();
}

/**
 * Whether a new event would go to the END of the spool's event list (the usual case: `addSpoolEvent` writes it on the current
 * spool, as always) or before a stored one (it needs the summary first). The server decides, not the form.
 */
export function eventGoesLast(spoolId: number, input: z.input<typeof spoolEventInput>, db: DBX = getDb()): boolean {
  const v = spoolEventInput.parse(input);
  const facts = { id: null, at: v.at };
  return !db
    .select()
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, spoolId))
    .all()
    .some((e) => compareEvents(e, facts) > 0);
}

// The merge of prints: it re-points the events of the sources, so the event table is written here, with the other event writers.
/**
 * Merges prints: every event of the sources moves to the target, then the prints left without events are
 * removed by the same prune every deletion uses. The target keeps its name and its failed flag. Its name is filled from the first
 * ticked print with a name when the target is unnamed; its note gets the notes of the sources below its own (see joinNotes).
 * The target keeps its project; a target without one takes the first one a source names (a different one is dropped).
 * No waste is lost: a successful target takes the sum of what every print wasted (all grams of a failed source), a failed target
 * is waste in full and keeps its own reason, or the first one a source names.
 * One transaction; a target that does not exist is refused, and a source equal to the target is ignored. A joined note longer than
 * PRINT_TEXT_MAX refuses the whole merge before anything is written.
 */
export function mergePrints(db: DBX, targetId: number, sourceIds: number[]) {
  const sources = [...new Set(sourceIds)].filter((id) => id !== targetId);
  const write = (tx: DBX) => {
    const target = tx
      .select({
        id: schema.prints.id,
        name: schema.prints.name,
        note: schema.prints.note,
        printerProfileId: schema.prints.printerProfileId,
        failed: schema.prints.failed,
        wasteG: schema.prints.wasteG,
        failReason: schema.prints.failReason,
        project: schema.prints.project,
      })
      .from(schema.prints)
      .where(eq(schema.prints.id, targetId))
      .get();
    if (!target) throw new AppError("prints.error.notFound");
    if (sources.length === 0) return;
    const rows = tx
      .select({
        id: schema.prints.id,
        name: schema.prints.name,
        note: schema.prints.note,
        printerProfileId: schema.prints.printerProfileId,
        failed: schema.prints.failed,
        wasteG: schema.prints.wasteG,
        failReason: schema.prints.failReason,
        project: schema.prints.project,
      })
      .from(schema.prints)
      .where(inArray(schema.prints.id, sources))
      .all();
    // a source that is no longer there (another tab removed it) refuses the whole merge: dropping it would report a merge that
    // moved nothing for it, and the list would show the prints as they are now
    if (rows.length !== sources.length) throw new AppError("prints.error.mergeMissing");
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    const ordered = sources.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const name = target.name.trim() ? target.name : (ordered.find((s) => s.name.trim())?.name.trim() ?? target.name);
    const note = joinNotes([target.note, ...ordered.map((s) => s.note)]);
    if (note !== null && Array.from(note).length > PRINT_TEXT_MAX) throw new AppError("prints.error.mergeTooLong");
    // the printer: an empty target takes the first printer a source names, like the name; a target that has one keeps it
    const printerProfileId = target.printerProfileId ?? ordered.find((x) => x.printerProfileId != null)?.printerProfileId ?? null;
    // worked out while every print still has its own events: after the re-point the grams of the sources are the target's
    const merged = [target, ...ordered];
    const wasted = target.failed ? 0 : merged.reduce((sum, p) => sum + effectiveWasteG(p, printTotalG(tx, p.id)), 0);
    // rounded, so a sum of decimals is stored as the figure the user added up; nothing wasted is stored as no figure
    const wasteG = Math.round(wasted * 1e6) / 1e6 || null;
    const failReason = target.failed ? (merged.find((p) => p.failReason)?.failReason ?? null) : null;
    const project = target.project ?? ordered.find((x) => x.project != null)?.project ?? null;
    tx.update(schema.prints).set({ name, note, printerProfileId, wasteG, failReason, project }).where(eq(schema.prints.id, targetId)).run();
    tx.update(schema.spoolEvents).set({ printId: targetId }).where(inArray(schema.spoolEvents.printId, sources)).run();
    pruneEmptyPrints(tx);
    logPrintsMerged(tx, targetId, name, sources.length);
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
}

/** The list's merge, on the application database (the form action calls this: pages and actions do not reach the database). */
export function mergeListedPrints(targetId: number, sourceIds: number[]) {
  mergePrints(getDb(), targetId, sourceIds);
}
