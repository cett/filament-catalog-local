import { LOCALES, tFor } from "@/i18n/core";
import { SPOOL_STATUSES, spoolStatusKey, type SpoolEventType, type SpoolStatus } from "@/lib/fields";

// ---- the one calculation of what spool events do to a spool ---------------------------------------------------------------
//
// An event does two things: it changes the spool (remaining amount and its origin, last measurement, status, opening date,
// moisture state) and it keeps a snapshot of its own (the change in grams, the remaining amount after it, whether that is an
// estimate). `stepSpoolState` is that rule for ONE event, `deriveSpoolState` folds it over a whole list in date order. Recording,
// editing and deleting an event all use these two, so "a corrected event gives what a rightly recorded one would have given"
// holds by construction. The module is pure: no database, no clock, no language (the moisture text comes in as a function).

/** The six fields of a spool that events manage. Everything else on the spool (code, place, storage, notes, weight) is the user's. */
export interface SpoolEventState {
  status: SpoolStatus;
  remainingG: number | null;
  remainingOrigin: "measured" | "estimate" | null;
  lastMeasuredAt: string | null;
  openedAt: string | null;
  moistureState: string | null;
  /**
   * The latest dry event (the cache of it on the spool). Replayed like every other field: the last dry event in replay order
   * (by date, ties by id) sets them, so a back-dated or deleted dry event gives the earlier one, with no extra rule.
   */
  lastDriedAt: string | null;
  lastDryTempC: number | null;
  lastDryHours: number | null;
}
export const EVENT_STATE_FIELDS = ["status", "remainingG", "remainingOrigin", "lastMeasuredAt", "openedAt", "moistureState"] as const;

/**
 * The base state, from which the event list is replayed: sealed, nothing measured or opened, no moisture note. It is what a
 * spool made by a purchase looks like before its first event. (A spool entered by hand may have started differently; the
 * drift check tells the user when the stored spool does not match its own event list.)
 */
export const BASE_EVENT_STATE: Readonly<SpoolEventState> = Object.freeze({
  status: "sealed",
  remainingG: null,
  remainingOrigin: null,
  lastMeasuredAt: null,
  openedAt: null,
  moistureState: null,
  lastDriedAt: null,
  lastDryTempC: null,
  lastDryHours: null,
});

/** What an event needs, with its type-specific input already read (see `eventInputFromRow` for a stored row). */
export interface EventFacts {
  /** null for an event that is not stored yet: it sorts after every stored event of the same date */
  id: number | null;
  type: SpoolEventType;
  at: string;
  /** measure: the measured (or explicitly estimated) remaining amount */
  remainingG: number | null;
  /** print_use: the used amount */
  usedG: number | null;
  isEstimate: boolean;
  /** status: the status the spool gets */
  newStatus: SpoolStatus | null;
  /** dry: the temperature and the hours of the drying (kept for every type, as stored) */
  dryTempC: number | null;
  dryHours: number | null;
}

/** The snapshot an event stores about itself. */
export interface EventSnapshot {
  deltaG: number | null;
  remainingG: number | null;
  isEstimate: boolean;
}

export interface StepContext {
  /** the weight of the full spool: the print base of a spool that has no remaining value yet */
  initialWeightG: number | null;
  /** the moisture-state text a drying on `date` (YYYY-MM-DD) leaves on the spool */
  moistureText: (date: string) => string;
}

/** One event applied to a state. Never mutates its input. The rules are those of the first version of `addSpoolEvent`. */
export function stepSpoolState(
  prev: SpoolEventState,
  ev: EventFacts,
  ctx: StepContext,
): { state: SpoolEventState; snapshot: EventSnapshot } {
  const state: SpoolEventState = { ...prev };
  let remainingAfter: number | null = null;
  let deltaG: number | null = null;
  let isEstimate = ev.isEstimate;

  if (ev.type === "measure") {
    remainingAfter = ev.remainingG;
    state.remainingG = ev.remainingG;
    state.remainingOrigin = ev.isEstimate ? "estimate" : "measured";
    // an estimate is not a measurement: it never moves the "last measured" date
    if (!ev.isEstimate) state.lastMeasuredAt = ev.at;
    if (prev.remainingG !== null && ev.remainingG !== null) deltaG = ev.remainingG - prev.remainingG;
  } else if (ev.type === "print_use") {
    const used = ev.usedG as number;
    deltaG = used === 0 ? 0 : -used;
    // the remaining amount is never invented: a spool with no remaining value prints from its full weight only while it is
    // still sealed or its origin is unknown; otherwise the remaining amount stays unknown
    const base = prev.remainingG ?? (prev.status === "sealed" || prev.remainingOrigin === null ? ctx.initialWeightG : null);
    if (base !== null && base !== undefined) {
      remainingAfter = Math.max(0, base - used);
      state.remainingG = remainingAfter;
      state.remainingOrigin = "estimate";
    }
    isEstimate = true;
    if (prev.status === "sealed") {
      state.status = "open";
      state.openedAt = prev.openedAt ?? ev.at.slice(0, 10);
    }
  } else if (ev.type === "status" && ev.newStatus) {
    state.status = ev.newStatus;
    if (ev.newStatus === "open" && !prev.openedAt) state.openedAt = ev.at.slice(0, 10);
    if (ev.newStatus === "empty") {
      state.remainingG = 0;
      state.remainingOrigin = "measured";
      remainingAfter = 0;
    }
  } else if (ev.type === "dry") {
    state.moistureState = ctx.moistureText(ev.at.slice(0, 10));
    state.lastDriedAt = ev.at;
    state.lastDryTempC = ev.dryTempC;
    state.lastDryHours = ev.dryHours;
  }
  return { state, snapshot: { deltaG, remainingG: remainingAfter, isEstimate } };
}

/** The order events are replayed in: by date, and by id within one date (a not yet stored event comes last). */
export function compareEvents(a: Pick<EventFacts, "id" | "at">, b: Pick<EventFacts, "id" | "at">): number {
  const ta = Date.parse(a.at);
  const tb = Date.parse(b.at);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
  if (Number.isNaN(ta) !== Number.isNaN(tb)) return Number.isNaN(ta) ? 1 : -1;
  if (Number.isNaN(ta) && a.at !== b.at) return a.at < b.at ? -1 : 1;
  return (a.id ?? Infinity) === (b.id ?? Infinity) ? 0 : (a.id ?? Infinity) < (b.id ?? Infinity) ? -1 : 1;
}

export interface DerivedSpool {
  state: SpoolEventState;
  /** in replay order; `id` is the id of the event (null for one that is not stored yet) */
  events: { id: number | null; snapshot: EventSnapshot }[];
}

/** Replays `events` (any order in, replay order out) over `base`. */
export function deriveSpoolState(base: SpoolEventState, events: readonly EventFacts[], ctx: StepContext): DerivedSpool {
  let state: SpoolEventState = { ...base };
  const out: DerivedSpool["events"] = [];
  for (const ev of [...events].sort(compareEvents)) {
    const step = stepSpoolState(state, ev, ctx);
    state = step.state;
    out.push({ id: ev.id, snapshot: step.snapshot });
  }
  return { state, events: out };
}

/** The managed fields of a spool row. */
export function eventStateOf(
  spool: Omit<SpoolEventState, "status" | "remainingOrigin"> & { status: string; remainingOrigin: string | null },
): SpoolEventState {
  return {
    status: spool.status as SpoolStatus,
    remainingG: spool.remainingG,
    remainingOrigin: spool.remainingOrigin as SpoolEventState["remainingOrigin"],
    lastMeasuredAt: spool.lastMeasuredAt,
    openedAt: spool.openedAt,
    moistureState: spool.moistureState,
    lastDriedAt: spool.lastDriedAt,
    lastDryTempC: spool.lastDryTempC,
    lastDryHours: spool.lastDryHours,
  };
}

// ---- drift: the stored spool against its own event list --------------------------------------------------------------------

/** The moisture text of a drying in every language the app has: the stored text is in the language of its time. */
function moistureTextsAnyLanguage(date: string): string[] {
  return LOCALES.map((l) => tFor(l)("stock.moistureDried", { date }));
}

export interface DriftField {
  field: (typeof EVENT_STATE_FIELDS)[number];
  stored: string | number | null;
  derived: string | number | null;
}

/**
 * The fields where the stored spool differs from what its event list gives: the spool was edited by hand, or it was entered
 * by hand in a state the base does not describe. An empty result means the event list explains the spool completely. The
 * moisture text counts as equal when it is the drying text of the same date in ANY language (the language may have been
 * changed since the event was recorded).
 */
export function spoolDrift(stored: SpoolEventState, derived: SpoolEventState): DriftField[] {
  const out: DriftField[] = [];
  for (const field of EVENT_STATE_FIELDS) {
    if (stored[field] === derived[field]) continue;
    if (field === "moistureState" && stored.moistureState !== null && derived.moistureState !== null) {
      const date = /(\d{4}-\d{2}-\d{2})/.exec(derived.moistureState)?.[1];
      if (date && moistureTextsAnyLanguage(date).includes(stored.moistureState)) continue;
    }
    out.push({ field, stored: stored[field], derived: derived[field] });
  }
  return out;
}

// ---- the status of a status event ------------------------------------------------------------------------------------------
//
// The event row has no column for the status it set: the note starts with the status label, in the language the app was
// set to when the event was recorded ("Open", or "Open – the user's own note"). These two functions are the only place that
// writes and reads that format.

const NOTE_SEPARATOR = " – ";

/** The note a status event stores: the label of the new status, then the user's own note if there is one. */
export function composeStatusNote(label: string, note: string | null): string {
  return [label, note].filter(Boolean).join(NOTE_SEPARATOR);
}

/**
 * The status and the user's own note of a stored status event, or null when no label of any language starts the note (a
 * note that was edited elsewhere, or a language the app does not know). Longest label first, so one label that starts with
 * another cannot take its place.
 */
export function readStatusNote(stored: string | null): { status: SpoolStatus; note: string | null } | null {
  if (stored === null) return null;
  const labels = LOCALES.flatMap((l) => SPOOL_STATUSES.map((status) => ({ status, label: tFor(l)(spoolStatusKey(status)) })));
  labels.sort((a, b) => b.label.length - a.label.length);
  for (const { status, label } of labels) {
    if (stored === label) return { status, note: null };
    if (stored.startsWith(label + NOTE_SEPARATOR)) return { status, note: stored.slice(label.length + NOTE_SEPARATOR.length) };
  }
  return null;
}

// ---- an event as it is stored, read back as input --------------------------------------------------------------------------

/** The columns of a stored event that the calculation and the edit form need. */
export interface EventRowLike {
  id: number;
  type: string;
  at: string;
  deltaG: number | null;
  remainingG: number | null;
  isEstimate: boolean;
  dryTempC: number | null;
  dryHours: number | null;
  note: string | null;
}

/** What the user typed for a stored event: the facts of the calculation plus the parts that only the row and the form keep. */
export interface EventInput extends EventFacts {
  dryTempC: number | null;
  dryHours: number | null;
  /** the user's own note, without the status label a status event carries in its stored note */
  note: string | null;
}

/**
 * The input a stored event was made from: a measurement's remaining amount is the amount it stored, a print's used amount is
 * the minus of its change, a status event's status is read from its note. Returns null for a status event whose note carries
 * no status label (the status it set is unknown, and is never guessed).
 */
export function eventInputFromRow(row: EventRowLike): EventInput | null {
  const type = row.type as SpoolEventType;
  const base = {
    id: row.id,
    type,
    at: row.at,
    isEstimate: row.isEstimate,
    dryTempC: row.dryTempC,
    dryHours: row.dryHours,
  };
  if (type === "status") {
    const read = readStatusNote(row.note);
    if (!read) return null;
    return { ...base, remainingG: null, usedG: null, newStatus: read.status, note: read.note };
  }
  return {
    ...base,
    remainingG: type === "measure" ? row.remainingG : null,
    usedG: type === "print_use" && row.deltaG !== null ? 0 - row.deltaG : null,
    newStatus: null,
    note: row.note,
  };
}
