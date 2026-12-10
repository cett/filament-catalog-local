// The drying thresholds the user may set (filament-catalog-local#3, slice S4 reads them, S5 writes them).
//
// Four keys of the `settings` table, one per hygroscopicity level, each an integer number of days. A missing, non-integer,
// below 1 or above 365 value falls back to the default of THAT key only.

import { getDb, type DBX } from "@/db/client";
import { DEFAULT_DRYING_THRESHOLDS, HYGROSCOPIC_LEVELS, type DryingThresholds, type HygroscopicLevel } from "@/lib/drying";
import { getSetting } from "@/server/settings";

export const DRYING_SETTING_KEYS: Readonly<Record<HygroscopicLevel, string>> = {
  low: "drying_days_low",
  medium: "drying_days_medium",
  high: "drying_days_high",
  very_high: "drying_days_very_high",
};

const MIN_DAYS = 1;
const MAX_DAYS = 365;

/** A stored threshold text as days: the integer when it is one in range, the fallback for anything else. */
export function parseDryingDays(value: string | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const text = value.trim();
  if (!/^\d+$/.test(text)) return fallback;
  const days = Number(text);
  return days >= MIN_DAYS && days <= MAX_DAYS ? days : fallback;
}

/** The four thresholds in effect. Read once per page render and passed down; never cached across requests. */
export function getDryingThresholds(db: DBX = getDb()): DryingThresholds {
  const thresholds = { ...DEFAULT_DRYING_THRESHOLDS };
  for (const level of HYGROSCOPIC_LEVELS) {
    thresholds[level] = parseDryingDays(getSetting(DRYING_SETTING_KEYS[level], db), DEFAULT_DRYING_THRESHOLDS[level]);
  }
  return thresholds;
}
