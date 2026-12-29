import type { ConvertPlan } from "@/server/location-convert";
import type { FormState } from "./form-state";

/**
 * What the two conversion actions hand back to the page (useActionState): the errors, the plan with the exact choice it was made
 * from (the apply step sends both back, and the server computes the plan again), and after an apply what was written.
 */
export interface ConvertFormState extends FormState {
  review?: { plan: ConvertPlan; choice: string };
  done?: ConvertPlan["counts"];
}
