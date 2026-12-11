// Drying advice for a spool: how long a filament may sit open before it is worth drying again (theGoodOldDeveloper/filament-catalog-local#3, slice S1).
//
// Pure functions only: no database, no clock of its own (the caller passes `now`), no UI. Nothing here is user-visible yet.
//
// Dates: the app stores event times and the opened date as text. A date-only value (YYYY-MM-DD, what the forms write) is taken
// as it is. Any other value is read with Date.parse and its LOCAL calendar day is used. Ages count whole calendar days, so a
// DST change never moves a threshold by an hour's worth of days.

import { familyFromMaterial } from "@/lib/normalize";

export const HYGROSCOPIC_LEVELS = ["low", "medium", "high", "very_high"] as const;
export type HygroscopicLevel = (typeof HYGROSCOPIC_LEVELS)[number];

export type DryingThresholds = Record<HygroscopicLevel, number>;

/** Days a spool may stay open before drying is advised, per level. Owner decision of 2026-12-10 (very high set to 3 days). */
export const DEFAULT_DRYING_THRESHOLDS: Readonly<DryingThresholds> = { low: 30, medium: 7, high: 3, very_high: 3 };

/**
 * Material family (the values of MATERIAL_FAMILIES in src/lib/fields.ts) -> hygroscopicity level.
 * A family that is not listed has no level, so it never gets a warning.
 * Notes: the app stores polyamides as "PA/Nylon" and PVA and BVOH both as "PVA", so those are the keys here.
 * The levels follow the moisture rating of the Tuttirial (r[4], 1 to 5, src/data/tuttirial.ts): 2 low, 3 medium, 4 high,
 * 5 very high, 1 no level. The owner's review of 2026-12-10 set PET to medium (the compromise: PET absorbs little water),
 * TPE to medium (mostly SEBS, TPC and PEBA), and added PVB (high) and HIPS (low). PP and PPS stay without a level.
 * tests/drying-tuttirial-consistency.test.ts pins the levels against the Tuttirial and lists the exceptions.
 */
const FAMILY_LEVEL: ReadonlyMap<string, HygroscopicLevel> = new Map<string, HygroscopicLevel>([
  ["PLA", "low"],
  ["PLA+", "low"],
  ["ABS", "low"],
  ["ASA", "low"],
  ["HIPS", "low"],
  ["PETG", "medium"],
  ["PCTG", "medium"],
  ["PET", "medium"],
  ["TPE", "medium"],
  ["PVB", "high"],
  ["TPU", "high"],
  ["PC", "high"],
  ["PA/Nylon", "very_high"],
  ["PVA", "very_high"],
]);

/** The family the app gives every composite (carbon, glass, kevlar, aramid) material, whatever its matrix. */
const COMPOSITE_FAMILY = "Kompozit";

// Fibre tokens that the app's family rule turns into "Kompozit"; removed from a raw name to find its matrix.
const FIBRE_TOKEN = /(^|[^A-Za-z])(CF|GF|carbon|glass|kevlar|aramid)(?=[^A-Za-z]|$)/gi;

// Filler words that the app's family rule also turns into "Kompozit": it matches them as substrings (no word boundary), so
// "Metallic PLA" is a composite there too. Removed from a raw name after the fibre tokens, with the same substring rule.
const FILLER_WORD = /wood|metal|marble|stone/gi;

/**
 * The hygroscopicity level of a material, or null when it has none (unknown family, "Kompozit" without a usable matrix, ...).
 *  - A family other than "Kompozit" decides by itself: the raw name is not read.
 *  - A "Kompozit" family (the app's label for every composite, the matrix is lost there) takes the level of the matrix in the
 *    raw material name: the fibre tokens and the filler words are removed, the rest goes through the app's family rule, and
 *    the result is looked up. A name that gives no matrix ("Carbon fibre", "Marble") gives null.
 */
export function hygroscopicLevel(profile: {
  materialFamily: string | null | undefined;
  materialNameRaw?: string | null;
}): HygroscopicLevel | null {
  const family = profile.materialFamily?.trim() ?? "";
  if (family !== COMPOSITE_FAMILY) return FAMILY_LEVEL.get(family) ?? null;
  const raw = profile.materialNameRaw?.trim();
  if (!raw) return null;
  const matrix = raw.replace(FIBRE_TOKEN, " ").replace(FILLER_WORD, " ");
  return FAMILY_LEVEL.get(familyFromMaterial(matrix)) ?? null;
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
 */
export function dryingReferenceDate(input: { lastDriedAt: string | null; openedAt: string | null; status: string | null }): string | null {
  if (input.lastDriedAt) return input.lastDriedAt;
  if (input.status === "open") return input.openedAt;
  return null;
}

/**
 * The moisture sensitivity line of a profile: its level and the days the drying warning starts at (the threshold in effect for
 * that level). Null when the profile has no level, so the line is not shown (PP, PPS, a composite without a matrix, ...).
 */
export function moistureOf(
  profile: { materialFamily: string | null | undefined; materialNameRaw?: string | null },
  thresholds: DryingThresholds,
): { level: HygroscopicLevel; days: number } | null {
  const level = hygroscopicLevel(profile);
  return level ? { level, days: thresholds[level] } : null;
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

// A spool in these states is never advised: a sealed one is protected, an empty or discarded one is used up.
const NEVER_ADVISED_STATUSES: ReadonlySet<string> = new Set(["sealed", "empty", "discarded"]);

/**
 * Is drying advised for this spool now?
 *  - no hygroscopicity level (unknown family): unknown, even for a sealed, empty or discarded spool;
 *  - a sealed, empty or discarded spool: ok, never advised;
 *  - no usable reference date: unknown;
 *  - otherwise the age in whole local calendar days; advised from the threshold day on (age >= threshold), ok before it.
 * A reference date later than `now` (a back-dated entry, a time zone edge) counts as age 0.
 */
export function dryingStatus(input: DryingInput): DryingStatus {
  if (input.level === null) return { state: "unknown" };
  if (input.status !== null && NEVER_ADVISED_STATUSES.has(input.status)) return { state: "ok" };
  const referenceDay = calendarDayNumber(dryingReferenceDate(input));
  if (referenceDay === null) return { state: "unknown" };
  const days = Math.max(0, localDayNumber(input.now) - referenceDay);
  return days >= input.thresholds[input.level] ? { state: "advised", days } : { state: "ok" };
}
