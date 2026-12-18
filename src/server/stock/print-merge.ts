import { AppError } from "@/i18n/errors";
import { mergeListedPrints } from "./spools";

/**
 * The merge the list offers: the picked target and the ticked prints. The input rules live here, not in the form action: the
 * target must be a positive whole number (a form with no radio picked reads as NaN or 0) and at least one ticked print must be
 * another print than the target. The merge itself (mergePrints) re-checks that the prints exist.
 */
export function mergeSelectedPrints(targetId: number, ids: number[]): void {
  if (!Number.isInteger(targetId) || targetId <= 0) throw new AppError("prints.error.mergeNoTarget");
  if (!ids.some((id) => id !== targetId)) throw new AppError("prints.error.mergeFew");
  mergeListedPrints(targetId, ids);
}
