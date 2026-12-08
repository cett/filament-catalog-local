import type { FormState } from "@/lib/form-state";
import type { EventView, SpoolEventPlan } from "@/server/stock";

/**
 * What the two spool-event actions hand back to the summary (useActionState): the usual errors/values plus, when there is a
 * summary to confirm, the plan and the exact change it was computed from. The apply step sends the change and the fingerprint
 * back as hidden fields, so the server recomputes the very same plan and compares its fingerprint.
 */
export interface SpoolEventReview {
  plan: SpoolEventPlan;
  /** the change (edit, delete or add) as JSON text */
  change: string;
}
export interface SpoolEventReviewState extends FormState {
  review?: SpoolEventReview;
}

/** The event fields the summary compares, in the order of the form. */
export const EVENT_ROWS = [
  "type",
  "at",
  "remainingG",
  "usedG",
  "isEstimate",
  "dryTempC",
  "dryHours",
  "newStatus",
  "note",
] as const satisfies readonly (keyof EventView)[];

/**
 * True when the plan changes nothing at all: same event (both sides come from the same view of an event, see `viewOf` on the
 * server), same spool fields, no later event moves, no hand edit to overwrite. Then the summary has nothing to approve.
 */
export function changesNothing(plan: SpoolEventPlan): boolean {
  if (plan.kind !== "edit" || !plan.event.before || !plan.event.after) return false;
  const same = EVENT_ROWS.every((k) => plan.event.before![k] === plan.event.after![k]);
  return same && plan.fields.every((f) => !f.changed) && plan.laterEvents.length === 0 && plan.drift.length === 0;
}
