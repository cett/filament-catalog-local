import { AppError } from "@/i18n/errors";

// The rules of a print's two outcome facts: the waste grams and the failure reason. This is the only place that knows them; no
// write path repeats them. Pure (no database), so the forms can take the list of reasons from here.
//
// - The waste is a part of the grams used, not grams on top of them. A successful print keeps it, between 0 and its total.
// - A failed print is waste in full: it keeps no waste figure, it keeps the reason.
// - The flag decides which of the two a print keeps; the other one is cleared, also when a change does not name it.

export const FAIL_REASONS = [
  "adhesion",
  "spaghetti",
  "layer_shift",
  "clog",
  "filament",
  "quality",
  "design",
  "stopped",
  "printer",
  "other",
] as const;

export type FailReason = (typeof FAIL_REASONS)[number];

/** The translation key of a reason's label. */
export const failReasonKey = (reason: string) => `prints.reason.${reason}`;

/** The choice list of the forms. */
export const failReasonOptions = (t: (key: string) => string) => FAIL_REASONS.map((r) => ({ value: r, label: t(failReasonKey(r)) }));

export const isFailReason = (v: unknown): v is FailReason => (FAIL_REASONS as readonly unknown[]).includes(v);

/** The grams of a print are sums of decimals: waste equal to the total must pass, whatever the last bits say. */
export const WASTE_TOLERANCE_G = 1e-6;

/** What a print stores. */
export interface OutcomeFacts {
  wasteG: number | null;
  failReason: string | null;
}

/** A change of the facts: a value left out keeps the stored one, null clears it. `failed` is the flag the print will have. */
export interface OutcomeChange {
  failed: boolean;
  wasteG?: number | null;
  failReason?: string | null;
}

export const NO_OUTCOME_FACTS: OutcomeFacts = { wasteG: null, failReason: null };

/**
 * The facts a print has after the change, or an AppError when the change names a value that does not fit. `totalG` is the grams
 * the print used. A value equal to the stored one is not validated again: the total of a print can shrink after the waste was
 * entered (an event edited or deleted), and a form that sends the stored value back must still save.
 */
export function resolveFacts(stored: OutcomeFacts, change: OutcomeChange, totalG: number): OutcomeFacts {
  const { failed } = change;
  let wasteG = stored.wasteG;
  if (change.wasteG !== undefined && change.wasteG !== stored.wasteG) {
    wasteG = change.wasteG;
    if (wasteG !== null) {
      if (failed) throw new AppError("prints.error.wasteOnFailed");
      if (!(wasteG >= 0 && wasteG <= totalG + WASTE_TOLERANCE_G)) {
        throw new AppError("prints.error.wasteRange", { total: Math.round(totalG * 100) / 100 });
      }
    }
  }
  let failReason = stored.failReason;
  if (change.failReason !== undefined && change.failReason !== stored.failReason) {
    failReason = change.failReason;
    if (failReason !== null) {
      if (!isFailReason(failReason)) throw new AppError("prints.error.reasonUnknown");
      if (!failed) throw new AppError("prints.error.reasonOnSuccess");
    }
  }
  return { wasteG: failed ? null : wasteG, failReason: failed ? failReason : null };
}

/**
 * The facts a print of an imported file gets. A file is not refused for them: a value that does not fit the flag, a negative
 * figure or a reason this app does not know becomes none. A figure over the print's grams is kept (the total is not known while
 * the file is read, and a left-out spool can lower it); the reports clamp it.
 */
export function importedFacts(file: { failed: boolean; wasteG?: number | null; failReason?: string | null }): OutcomeFacts {
  const wasteG = !file.failed && typeof file.wasteG === "number" && file.wasteG >= 0 ? file.wasteG : null;
  const failReason = file.failed && isFailReason(file.failReason) ? file.failReason : null;
  return { wasteG, failReason };
}

/** The grams of the print that count as waste: all of a failed print, else the stored figure, never more than the total. */
export function effectiveWasteG(print: { failed: boolean; wasteG: number | null }, totalG: number): number {
  return print.failed ? totalG : Math.min(print.wasteG ?? 0, totalG);
}
