// The drying thresholds the user may set.
//
// Four keys of the `settings` table, one per hygroscopicity level, each an integer number of days. A missing, non-integer,
// below 1 or above 365 value falls back to the default of THAT key only (the reader). The writer never stores a bad value:
// all four fields are checked first, and an empty field deletes its key, so a later change of the default reaches everyone.

import { z } from "zod";
import { getDb, type DBX } from "@/db/client";
import { tk } from "@/i18n/core";
import { appMsg } from "@/i18n/errors";
import { DEFAULT_DRYING_THRESHOLDS, HYGROSCOPIC_LEVELS, type DryingThresholds, type HygroscopicLevel } from "@/lib/drying";
import { DRYING_FIELDS, DRYING_MAX_DAYS, DRYING_MIN_DAYS, DRYING_SETTING_KEYS, parseDryingDaysText } from "@/lib/drying-thresholds";
import { audit } from "@/server/audit";
import { clearSetting, getSetting, setSetting, storedT } from "@/server/settings";

export { DRYING_SETTING_KEYS };

/** A stored threshold text as days: the integer when it is one in range, the fallback for anything else. */
export function parseDryingDays(value: string | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const days = parseDryingDaysText(value);
  return typeof days === "number" ? days : fallback;
}

/** The four thresholds in effect. Read once per page render and passed down; never cached across requests. */
export function getDryingThresholds(db: DBX = getDb()): DryingThresholds {
  const thresholds = { ...DEFAULT_DRYING_THRESHOLDS };
  for (const level of HYGROSCOPIC_LEVELS) {
    thresholds[level] = parseDryingDays(getSetting(DRYING_SETTING_KEYS[level], db), DEFAULT_DRYING_THRESHOLDS[level]);
  }
  return thresholds;
}

/** The stored text of each key for the form: null where nothing is stored (the form then shows an empty field). */
export function getStoredDryingTexts(db: DBX = getDb()): Record<HygroscopicLevel, string | null> {
  return Object.fromEntries(HYGROSCOPIC_LEVELS.map((level) => [level, getSetting(DRYING_SETTING_KEYS[level], db)])) as Record<
    HygroscopicLevel,
    string | null
  >;
}

/** One field: the form text becomes a number of days, null (use the default) or a translated error naming the level. */
const levelField = (level: HygroscopicLevel) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v : ""),
    z.string().transform((text, ctx) => {
      const days = parseDryingDaysText(text);
      if (days === "invalid") {
        ctx.addIssue({
          code: "custom",
          message: appMsg("drying.thresholds.invalid", {
            level: tk(`drying.level.${level}`),
            min: DRYING_MIN_DAYS,
            max: DRYING_MAX_DAYS,
          }),
        });
        return z.NEVER;
      }
      return days;
    }),
  );

/** All four fields at once: a bad field makes the whole input fail, so nothing is written. */
export const dryingThresholdsInput = z.object({
  low: levelField("low"),
  medium: levelField("medium"),
  high: levelField("high"),
  very_high: levelField("very_high"),
});

export type DryingThresholdsInput = Partial<Record<HygroscopicLevel, unknown>>;

/**
 * Saves the four thresholds in one transaction. ZodError on any invalid field, before anything is written.
 * An empty field deletes its key; a value (even one equal to the default) is stored as the number of days.
 */
export function saveDryingThresholds(input: DryingThresholdsInput, db: DBX = getDb()): void {
  const v = dryingThresholdsInput.parse(input);
  const run = (tx: DBX) => {
    for (const f of DRYING_FIELDS) {
      const days = v[f.level];
      if (days === null) clearSetting(f.key, tx);
      else setSetting(f.key, String(days), tx);
    }
    audit("settings", null, "drying", storedT(tx)("audit.settings.drying"), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

/** Deletes all four keys: the defaults apply again. */
export function clearDryingThresholds(db: DBX = getDb()): void {
  const run = (tx: DBX) => {
    for (const f of DRYING_FIELDS) clearSetting(f.key, tx);
    audit("settings", null, "drying", storedT(tx)("audit.settings.dryingReset"), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}
