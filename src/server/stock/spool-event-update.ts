import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import type { TFn } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { spoolEventKey } from "@/lib/fields";
import { audit } from "../audit";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { storedEventCost } from "./cost";
import { NO_OUTCOME_FACTS, resolveFacts } from "./print-waste";
import { createPrint, pruneEmptyPrints, renamePrint, withPrintNames } from "./prints";
import { spoolEventEditInput, spoolEventInput, spoolStepContext, storedEventNote, writeDerivedSpool } from "./spools";
import {
  BASE_EVENT_STATE,
  EVENT_STATE_FIELDS,
  deriveSpoolState,
  eventInputFromRow,
  eventStateOf,
  spoolDrift,
  type DerivedSpool,
  type EventInput,
  type EventSnapshot,
} from "./spool-state";

// ---- editing and deleting a spool event: a pure plan, shown to the user, then the very same plan applied -----------------------
//
// The same shape as the purchase update: `planSpoolEventChange` reads and never writes; `applySpoolEventChange` recomputes the
// plan inside its transaction with the same function, refuses to run if the situation changed since the user saw the summary
// (fingerprint), and then writes exactly what the plan says. The effect of the events on the spool is always the shared
// replay (spool-state.ts): the list of events is the truth, the spool is what the list gives from the base state.

export type SpoolEventChange =
  | { kind: "edit"; eventId: number; input: z.input<typeof spoolEventInput> }
  | { kind: "delete"; eventId: number }
  /** a new event that goes BEFORE a stored one (one that goes last is written by addSpoolEvent, no summary needed) */
  | { kind: "add"; input: z.input<typeof spoolEventInput> };

/** An event as the summary shows it: what the user typed (or would type) for it. */
export interface EventView {
  type: string;
  at: string;
  remainingG: number | null;
  usedG: number | null;
  isEstimate: boolean;
  dryTempC: number | null;
  dryHours: number | null;
  newStatus: string | null;
  note: string | null;
}

export type EventStateField = (typeof EVENT_STATE_FIELDS)[number];
type FieldValue = string | number | null;

export interface SpoolEventPlan {
  kind: "edit" | "delete" | "add";
  spool: { id: number; code: string };
  event: { id: number | null; before: EventView | null; after: EventView | null };
  /** the changed event's own snapshot (change in grams, remaining after it) before and after; `after` is null for a delete */
  snapshot: { before: EventSnapshot | null; after: EventSnapshot | null };
  /** the six fields events manage, as stored now and as they will be; every field is listed, `changed` marks the real changes */
  fields: { field: EventStateField; before: FieldValue; after: FieldValue; changed: boolean }[];
  /** the OTHER events whose snapshot changes, in replay order */
  laterEvents: { id: number; at: string; type: string; before: EventSnapshot; after: EventSnapshot }[];
  /** the fields where the stored spool already differed from its own event list (edited by hand), with the value the save writes */
  drift: { field: EventStateField; stored: FieldValue; after: FieldValue }[];
  /** events whose status is unknown (the note carries no status label): the replay cannot be done, nothing is saved */
  blocked: { reason: "statusUnknown"; eventIds: number[] }[];
  /** the facts of the print this change creates, as they will be stored; null when it creates none */
  print: { failed: boolean; wasteG: number | null; failReason: string | null; project: string | null } | null;
  fingerprint: string;
}

/**
 * An event as the summary shows it, BOTH sides (the stored event and the edited form) through this one function: it keeps only
 * what the type of the event takes as input. A stored print carries `isEstimate: true`, but that is a RESULT of the replay, not
 * something the user typed; a form for a print has the box unticked. Compared as they come, an untouched print would show a false
 * "estimate: yes -> no" row. What is an input per type: measure: remaining and the estimate flag; print_use: the used amount;
 * status: the new status; dry: the temperature and the hours (stored whatever the type, so kept for every type); the date and
 * the note belong to every type.
 */
const viewOf = (e: EventInput): EventView => ({
  type: e.type,
  at: e.at,
  remainingG: e.type === "measure" ? e.remainingG : null,
  usedG: e.type === "print_use" ? e.usedG : null,
  isEstimate: e.type === "measure" && e.isEstimate,
  dryTempC: e.dryTempC,
  dryHours: e.dryHours,
  newStatus: e.type === "status" ? e.newStatus : null,
  note: e.note,
});

const snapshotOf = (r: { deltaG: number | null; remainingG: number | null; isEstimate: boolean }): EventSnapshot => ({
  deltaG: r.deltaG,
  remainingG: r.remainingG,
  isEstimate: r.isEstimate,
});
const sameSnapshot = (a: EventSnapshot, b: EventSnapshot) =>
  a.deltaG === b.deltaG && a.remainingG === b.remainingG && a.isEstimate === b.isEstimate;

/** The input of the edited event, read from the form values: the same fields a new event has, under the id of the stored one. */
function editedInput(eventId: number | null, raw: z.input<typeof spoolEventInput>, newPrint: boolean): EventInput {
  // a NEW print needs its name; an edit of an existing print may leave it empty (a print stored without a name stays editable)
  const v = (newPrint ? spoolEventInput : spoolEventEditInput).parse(raw);
  return {
    id: eventId,
    type: v.type,
    at: v.at,
    remainingG: v.remainingG,
    usedG: v.usedG,
    isEstimate: v.isEstimate,
    newStatus: v.newStatus,
    dryTempC: v.dryTempC,
    dryHours: v.dryHours,
    note: v.note,
  };
}

/** What the plan and the application share: the plan, and the replay result the application writes. */
interface Computed {
  plan: SpoolEventPlan;
  /** the replay of the event list after the change: the spool state and the snapshot of every remaining event */
  derived: DerivedSpool;
  edited: EventInput | null;
  spool: schema.Spool;
  rows: schema.SpoolEvent[];
}

/**
 * Reads the spool and its events and computes everything: ONE function, called by the plan and by the application, so what the
 * summary shows is what the save writes. Throws AppError for an unknown spool or event and ZodError for an input that does not
 * pass `spoolEventInput`; a block is part of the returned plan.
 */
/**
 * The stored cost of the print_use event an add or an edit writes (null for any other type). A new event, or one that just
 * became print_use, takes the price in force now. An edit of a print_use with a known cost scales the frozen amount by the new
 * grams over the old ones (the Ft/g it was frozen at stays); with no old grams, or an unknown cost, the price in force now.
 */
function printEventCost(
  db: DBX,
  spoolId: number,
  usedG: number | null,
  target: { type: string; deltaG: number | null; costAmount: number | null; costCurrency: string | null } | null | undefined,
): { costAmount: number | null; costCurrency: string | null } {
  if (usedG === null) return { costAmount: null, costCurrency: null };
  const oldG = target?.type === "print_use" && target.deltaG !== null ? -target.deltaG : 0;
  if (target?.type === "print_use" && target.costAmount !== null && target.costCurrency !== null && oldG > 0) {
    return { costAmount: (target.costAmount * usedG) / oldG, costCurrency: target.costCurrency };
  }
  return storedEventCost(db, spoolId, usedG);
}

function computeChange(spoolId: number, change: SpoolEventChange, db: DBX): Computed {
  const S = schema;
  const spool = db.select().from(S.spools).where(eq(S.spools.id, spoolId)).get();
  if (!spool) throw new AppError("stock.error.spoolNotFound");
  // the rows read the name of a print_use event from its print (its note), the same way the event list does
  const rows = withPrintNames(
    db,
    db.select().from(S.spoolEvents).where(eq(S.spoolEvents.spoolId, spoolId)).orderBy(asc(S.spoolEvents.id)).all(),
  );
  const target = change.kind === "add" ? null : (rows.find((r) => r.id === change.eventId) ?? null);
  if (change.kind !== "add" && !target) throw new AppError("stock.error.eventNotFound");

  const ctx = spoolStepContext(spool.initialWeightG, storedT(db));
  const stored = rows.map((row) => ({ row, input: eventInputFromRow(row) }));
  const unknownOthers = stored.filter((x) => x.input === null && x.row.id !== target?.id).map((x) => x.row.id);

  // the form creates a new print unless it edits a print_use event that already has its print
  const newPrint = change.kind === "add" || target?.type !== "print_use" || target.printId == null;
  const typed = change.kind === "delete" ? null : editedInput(target?.id ?? null, change.input, newPrint);
  // A new print's waste and reason are judged here too: the summary must not offer a change the save would refuse. The same
  // parsed values are what the summary shows of the new print.
  let newFacts: SpoolEventPlan["print"] = null;
  if (newPrint && change.kind !== "delete" && typed?.type === "print_use") {
    const print = spoolEventInput.parse(change.input);
    const facts = { failed: print.printFailed, wasteG: print.printWasteG ?? null, failReason: print.printFailReason };
    const { wasteG, failReason } = resolveFacts(NO_OUTCOME_FACTS, facts, typed.usedG ?? 0);
    newFacts = { failed: print.printFailed, wasteG, failReason, project: print.printProject ?? null };
  }
  // The edit form holds the DATE of the stored event (YYYY-MM-DD). A stored date that carries a time (an import) is kept as it
  // is when the date is the same, so an untouched event is not rewritten and shows no false date row.
  const edited = typed && target && typed.at === target.at.slice(0, 10) ? { ...typed, at: target.at } : typed;

  const keep = stored.filter((x) => x.row.id !== target?.id && x.input !== null).map((x) => x.input as EventInput);
  const after = deriveSpoolState(BASE_EVENT_STATE, edited ? [...keep, edited] : keep, ctx);
  // the "before" replay needs every event readable, the target included
  const allReadable = stored.every((x) => x.input !== null);
  const before = allReadable
    ? deriveSpoolState(
        BASE_EVENT_STATE,
        stored.map((x) => x.input as EventInput),
        ctx,
      )
    : null;

  const storedState = eventStateOf(spool);
  // A status and an opening date typed in by hand are not made by an event alone: the replay would give them what the events
  // say, and a change of any other event would overwrite them. When the stored status is not sealed, the replay before and after
  // the change agree on the status, the stored status stays, in the save and in the preview (no drift is reported for it).
  const keptStatus = before !== null && storedState.status !== "sealed" && before.state.status === after.state.status;
  if (keptStatus) after.state.status = storedState.status;
  // The stored opening date stays under the same kind of rule, when it is set (not null), the replay before and after agree on
  // the date, and the spool is not sealed. A stored null is not kept: the replay's date is what the save writes then.
  const keptOpenedAt =
    storedState.openedAt !== null && before !== null && before.state.openedAt === after.state.openedAt && after.state.status !== "sealed";
  if (keptOpenedAt) after.state.openedAt = storedState.openedAt;
  const fields = EVENT_STATE_FIELDS.map((field) => ({
    field,
    before: storedState[field] as FieldValue,
    after: after.state[field] as FieldValue,
    changed: storedState[field] !== after.state[field],
  }));
  const drift = before
    ? spoolDrift(storedState, before.state)
        .filter((d) => !(keptStatus && d.field === "status") && !(keptOpenedAt && d.field === "openedAt"))
        .map((d) => ({ field: d.field, stored: d.stored, after: after.state[d.field] as FieldValue }))
    : [];

  const storedSnapshot = new Map(rows.map((r) => [r.id, snapshotOf(r)]));
  const laterEvents: SpoolEventPlan["laterEvents"] = [];
  for (const e of after.events) {
    if (e.id === null || e.id === target?.id) continue;
    const old = storedSnapshot.get(e.id) as EventSnapshot;
    if (sameSnapshot(old, e.snapshot)) continue;
    const row = rows.find((r) => r.id === e.id) as (typeof rows)[number];
    laterEvents.push({ id: e.id, at: row.at, type: row.type, before: old, after: e.snapshot });
  }

  const beforeInput = stored.find((x) => x.row.id === target?.id)?.input;
  const beforeView: EventView | null = !target
    ? null
    : beforeInput
      ? viewOf(beforeInput)
      : {
          type: target.type,
          at: target.at,
          remainingG: null,
          usedG: null,
          isEstimate: target.type === "measure" && target.isEstimate,
          dryTempC: target.dryTempC,
          dryHours: target.dryHours,
          newStatus: null,
          note: target.note,
        };

  const plan: SpoolEventPlan = {
    kind: change.kind,
    spool: { id: spool.id, code: spool.code },
    event: { id: target?.id ?? null, before: beforeView, after: edited ? viewOf(edited) : null },
    snapshot: {
      before: target ? snapshotOf(target) : null,
      after: edited ? (after.events.find((e) => e.id === (target?.id ?? null))?.snapshot ?? null) : null,
    },
    fields,
    laterEvents,
    drift,
    blocked: unknownOthers.length ? [{ reason: "statusUnknown", eventIds: unknownOthers }] : [],
    print: newFacts,
    fingerprint: "",
  };

  // fingerprint: the managed state of the spool, every event row and the plan itself. A hand edit of the spool, an event
  // added, edited or deleted elsewhere, or a language switch that changes the moisture text all change it.
  plan.fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        spool: [spool.id, spool.code, spool.initialWeightG, ...EVENT_STATE_FIELDS.map((f) => spool[f])],
        events: rows.map((r) => [r.id, r.type, r.at, r.deltaG, r.remainingG, r.isEstimate, r.dryTempC, r.dryHours, r.note]),
        change,
        plan: { ...plan, fingerprint: undefined },
      }),
    )
    .digest("hex");
  return { plan, derived: after, edited, spool, rows };
}

/**
 * The plan of one change, for the summary the user confirms. Reads, never writes. Throws AppError for an unknown spool or event
 * and ZodError for an input that does not pass `spoolEventInput`; a block is part of the returned plan.
 */
export function planSpoolEventChange(spoolId: number, change: SpoolEventChange, db: DBX = getDb()): SpoolEventPlan {
  return computeChange(spoolId, change, db).plan;
}

/** A short human description of an event for the audit line (the type, the date and the amounts that matter). */
function describeEvent(e: EventView, st: TFn): string {
  const parts = [st(spoolEventKey(e.type)), e.at.slice(0, 10)];
  if (e.remainingG !== null) parts.push(`${e.remainingG} g`);
  if (e.usedG !== null) parts.push(`-${e.usedG} g`);
  if (e.newStatus) parts.push(st(`spoolStatus.${e.newStatus}`));
  return parts.join(" ");
}

/**
 * Applies a plan in one transaction. Refuses (AppError) when the plan has a block, or when the fingerprint differs from the one
 * the user confirmed (an event or the spool changed meanwhile): nothing is written then. Returns the plan that was carried out.
 */
export function applySpoolEventChange(
  spoolId: number,
  change: SpoolEventChange,
  expectedFingerprint: string,
  db: DBX = getDb(),
): SpoolEventPlan {
  const S = schema;
  const run = (tx: DBX): SpoolEventPlan => {
    const { plan, derived, edited, spool, rows } = computeChange(spoolId, change, tx);
    if (plan.blocked.length) throw new AppError("stock.error.eventChangeBlocked");
    if (plan.fingerprint !== expectedFingerprint) throw new AppError("stock.error.eventPlanChanged");
    const st = storedT(tx);

    const eventId = change.kind === "add" ? null : change.eventId;
    if (edited) {
      const snap = derived.events.find((e) => e.id === eventId)?.snapshot as EventSnapshot;
      const target = eventId === null ? null : (rows.find((r) => r.id === eventId) ?? null);
      // A print_use event belongs to a print. An edit renames the print it already has (its note, project, failed flag, waste and
      // reason are not on this form); a new print_use event, or one that just became print_use, creates its print with the form's.
      const printed = edited.type === "print_use";
      let printId: number | null = null;
      if (printed) {
        if (target?.printId != null && target.type === "print_use") {
          renamePrint(tx, target.printId, edited.note ?? "");
          printId = target.printId;
        } else {
          // a new print: the form carries its name, its note and its flag (the plan already refused an unnamed one)
          const print = spoolEventInput.parse("input" in change ? change.input : {});
          printId = createPrint(tx, {
            name: edited.note ?? "",
            note: print.printNote ?? null,
            project: print.printProject,
            failed: print.printFailed,
            wasteG: print.printWasteG ?? null,
            failReason: print.printFailReason,
            totalG: edited.usedG ?? 0,
          });
        }
      }
      const values = {
        type: edited.type,
        at: edited.at,
        dryTempC: edited.dryTempC,
        dryHours: edited.dryHours,
        note: printed ? null : storedEventNote(edited.type, edited.newStatus, edited.note, st),
        printId,
        deltaG: snap.deltaG,
        remainingG: snap.remainingG,
        isEstimate: snap.isEstimate,
        ...printEventCost(tx, spoolId, printed ? edited.usedG : null, target),
      };
      if (eventId === null)
        tx.insert(S.spoolEvents)
          .values({ spoolId, ...values })
          .run();
      else tx.update(S.spoolEvents).set(values).where(eq(S.spoolEvents.id, eventId)).run();
    } else {
      tx.delete(S.spoolEvents)
        .where(eq(S.spoolEvents.id, eventId as number))
        .run();
    }
    // a print left without events (its only event was deleted, or changed to another type) is removed in this transaction
    pruneEmptyPrints(tx);
    const remaining = rows.filter((r) => r.id !== eventId || edited);
    writeDerivedSpool(spoolId, derived, remaining, tx);

    const afterText = plan.event.after ? describeEvent(plan.event.after, st) : "";
    const beforeText = plan.event.before ? describeEvent(plan.event.before, st) : "";
    audit(
      "spool",
      spoolId,
      `event_${change.kind}`,
      change.kind === "edit"
        ? st("audit.spool.eventEdit", { code: spool.code, before: beforeText, after: afterText })
        : change.kind === "add"
          ? st("audit.spool.eventAdd", { code: spool.code, after: afterText })
          : st("audit.spool.eventDelete", { code: spool.code, before: beforeText }),
      tx,
    );
    reindexProfile(spool.profileId, tx);
    return plan;
  };
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}
