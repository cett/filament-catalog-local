import type { FormState } from "@/lib/form-state";
import type { PurchasePlan } from "@/server/stock";

/**
 * What the two purchase-update actions hand back to the form (useActionState): the usual errors/values plus, when there is a
 * summary to confirm, the plan and the exact input it was computed from. The apply step sends both back as hidden fields, so
 * the server recomputes the very same plan and compares its fingerprint.
 */
export interface PurchaseReview {
  plan: PurchasePlan;
  /** the update input as JSON text (header, items with their stored ids) */
  input: string;
}
export interface PurchaseReviewState extends FormState {
  review?: PurchaseReview;
}
