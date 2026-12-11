// What the user sees about drying for one spool: the advice, or nothing (filament-catalog-local#3, slice S4).
//
// Pure: no database, no clock of its own (the caller passes `now`), no UI. The rules are `dryingStatus` in src/lib/drying.ts;
// this file only turns its answer into the data the badge and the notice need, and returns null whenever nothing is shown.

import { dryingReferenceDate, dryingStatus, hygroscopicLevel, type DryingThresholds, type HygroscopicLevel } from "@/lib/drying";

export type DryingAdvice = {
  /** whole calendar days since the reference date */
  days: number;
  level: HygroscopicLevel;
  /** the threshold of the level, in days */
  threshold: number;
  /** what the age counts from: the last drying, or the opened date of an open spool that was never dried */
  reference: "dried" | "opened";
  /** the reference date as stored (YYYY-MM-DD or the stored text) */
  date: string;
};

export type DryingAdviceInput = {
  spool: { status: string | null; openedAt: string | null; lastDriedAt: string | null };
  profile: { materialFamily: string | null | undefined; materialNameRaw?: string | null };
  thresholds: DryingThresholds;
  now: Date;
};

/** The drying advice of a spool, or null when nothing is advised (ok, unknown, sealed, empty, discarded). */
export function dryingAdvice({ spool, profile, thresholds, now }: DryingAdviceInput): DryingAdvice | null {
  const level = hygroscopicLevel(profile);
  const status = dryingStatus({ level, status: spool.status, lastDriedAt: spool.lastDriedAt, openedAt: spool.openedAt, thresholds, now });
  if (status.state !== "advised" || level === null) return null;
  const date = dryingReferenceDate(spool);
  if (date === null) return null;
  return {
    days: status.days,
    level,
    threshold: thresholds[level],
    reference: spool.lastDriedAt ? "dried" : "opened",
    date,
  };
}

/** The advice of every spool of one profile, keyed by the spool id. A spool without advice is absent from the map. */
export function dryingAdviceMap(
  profile: DryingAdviceInput["profile"],
  spools: ReadonlyArray<{ id: number } & DryingAdviceInput["spool"]>,
  thresholds: DryingThresholds,
  now: Date,
): Map<number, DryingAdvice> {
  const advice = new Map<number, DryingAdvice>();
  for (const spool of spools) {
    const found = dryingAdvice({ spool, profile, thresholds, now });
    if (found) advice.set(spool.id, found);
  }
  return advice;
}
