import type { FormState } from "@/lib/form-state";
import type { SpoolEventPlan } from "@/server/stock";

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
