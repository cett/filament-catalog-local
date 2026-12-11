// The drying thresholds the user may set on the Equipment page (filament-catalog-local#3, slice S5).
//
// The field list and the form-text parse live here, next to the equipment lib, so the server (validation, storage) and the
// client form share one definition. Storage: one key of the `settings` table per level, an integer number of days.

import { HYGROSCOPIC_LEVELS, DEFAULT_DRYING_THRESHOLDS, type HygroscopicLevel } from "@/lib/drying";

export const DRYING_SETTING_KEYS: Readonly<Record<HygroscopicLevel, string>> = {
  low: "drying_days_low",
  medium: "drying_days_medium",
  high: "drying_days_high",
  very_high: "drying_days_very_high",
};

export const DRYING_MIN_DAYS = 1;
export const DRYING_MAX_DAYS = 365;

/** One row per level, in the order the form shows them. */
export const DRYING_FIELDS = HYGROSCOPIC_LEVELS.map((level) => ({
  level,
  key: DRYING_SETTING_KEYS[level],
  defaultDays: DEFAULT_DRYING_THRESHOLDS[level],
}));

/**
 * The text of one threshold field as a value:
 *  - empty (or only spaces) -> null: "use the default" (the caller deletes the key)
 *  - a whole number from DRYING_MIN_DAYS to DRYING_MAX_DAYS -> that number
 *  - anything else ("1.5", "abc", "0", "400", "-3") -> "invalid"
 */
export function parseDryingDaysText(text: string): number | null | "invalid" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return "invalid";
  const days = Number(trimmed);
  return days >= DRYING_MIN_DAYS && days <= DRYING_MAX_DAYS ? days : "invalid";
}
