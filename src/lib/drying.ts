// Drying advice for a spool: how long a filament may sit open before it is worth drying again (issue #3, slice S1).
//
// Pure functions only: no database, no clock of its own (the caller passes `now`), no UI. Nothing here is user-visible yet.
//
// Dates: the app stores event times and the opened date as text. A date-only value (YYYY-MM-DD, what the forms write) is taken
// as it is. Any other value is read with Date.parse and its LOCAL calendar day is used. Ages count whole calendar days, so a
// DST change never moves a threshold by an hour's worth of days.

export const HYGROSCOPIC_LEVELS = ["low", "medium", "high", "very_high"] as const;
export type HygroscopicLevel = (typeof HYGROSCOPIC_LEVELS)[number];

export type DryingThresholds = Record<HygroscopicLevel, number>;

/** Days a spool may stay open before drying is advised, per level. Owner decision of 2026-12-10 (very high set to 3 days). */
export const DEFAULT_DRYING_THRESHOLDS: Readonly<DryingThresholds> = { low: 30, medium: 7, high: 3, very_high: 3 };

/**
 * Material family (the values of MATERIAL_FAMILIES in src/lib/fields.ts) -> hygroscopicity level.
 * A family that is not listed has no level, so it never gets a warning.
 * Notes: the app stores polyamides as "PA/Nylon" and PVA and BVOH both as "PVA", so those are the keys here.
 */
const FAMILY_LEVEL: ReadonlyMap<string, HygroscopicLevel> = new Map<string, HygroscopicLevel>([
  ["PLA", "low"],
  ["ABS", "low"],
  ["ASA", "low"],
  ["PETG", "medium"],
  ["TPU", "high"],
  ["PC", "high"],
  ["PA/Nylon", "very_high"],
  ["PVA", "very_high"],
]);

// A composite variant ("PA/Nylon-CF", "PLA CF", "PETG-GF") takes the level of its matrix.
const COMPOSITE_SUFFIX = /[\s-]+(CF|GF)$/i;

/** The hygroscopicity level of a material family, or null when the family has none (unknown, empty, "Kompozit", ...). */
export function hygroscopicLevel(family: string | null | undefined): HygroscopicLevel | null {
  if (!family) return null;
  const matrix = family.trim().replace(COMPOSITE_SUFFIX, "");
  return FAMILY_LEVEL.get(matrix) ?? null;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Days since 1970-01-01 of a calendar date, or null when the date does not exist (2026-02-30). */
function dayNumberOf(year: number, month: number, day: number): number | null {
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return ms / DAY_MS;
}

/** The local calendar day of an instant, as a day number. */
function localDayNumber(instant: Date): number {
  return Date.UTC(instant.getFullYear(), instant.getMonth(), instant.getDate()) / DAY_MS;
}

/**
 * The calendar day of a stored date text, as a day number (pure calendar arithmetic, so no time zone or DST in the difference).
 * A date-only value is its own day; any other value is its local calendar day. Returns null for an unreadable value.
 */
export function calendarDayNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = value.trim();
  const dateOnly = DATE_ONLY.exec(text);
  if (dateOnly) return dayNumberOf(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  return localDayNumber(new Date(ms));
}

/**
 * The date the drying age counts from: the last drying; if there is none, the opened date of an OPEN spool; otherwise none.
 * A sealed spool is never dried by this rule, and an empty or discarded spool counts from its last drying only.
 */
export function dryingReferenceDate(input: { lastDriedAt: string | null; openedAt: string | null; status: string | null }): string | null {
  if (input.lastDriedAt) return input.lastDriedAt;
  if (input.status === "open") return input.openedAt;
  return null;
}

export type DryingInput = {
  level: HygroscopicLevel | null;
  /** sealed | open | empty | discarded (the spool status) */
  status: string | null;
  lastDriedAt: string | null;
  openedAt: string | null;
  thresholds: DryingThresholds;
  now: Date;
};

export type DryingStatus = { state: "ok" } | { state: "advised"; days: number } | { state: "unknown" };

/**
 * Is drying advised for this spool now?
 *  - no hygroscopicity level (unknown family): unknown;
 *  - a sealed spool: ok, never advised;
 *  - no usable reference date: unknown;
 *  - otherwise the age in whole local calendar days; advised from the threshold day on (age >= threshold), ok before it.
 * A reference date later than `now` (a back-dated entry, a time zone edge) counts as age 0.
 */
export function dryingStatus(input: DryingInput): DryingStatus {
  if (input.level === null) return { state: "unknown" };
  if (input.status === "sealed") return { state: "ok" };
  const referenceDay = calendarDayNumber(dryingReferenceDate(input));
  if (referenceDay === null) return { state: "unknown" };
  const days = Math.max(0, localDayNumber(input.now) - referenceDay);
  return days >= input.thresholds[input.level] ? { state: "advised", days } : { state: "ok" };
}
