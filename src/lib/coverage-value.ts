/**
 * Whether a total built from a known and an unknown part is safe to show as a number: "unknown" when the total has items and
 * none of them is known (a dash, not a zero), "partly" when some items are unknown (the figure is only a lower bound, shown as
 * "at least"), "known" otherwise (a total with no items at all is a known zero). Pure, and generic over any count of total vs
 * known items, so a page's total, a group's total and this page's own totals read it the same way without sharing state.
 */
export function coverageState(total: number, known: number): "known" | "partly" | "unknown" {
  if (total > 0 && known === 0) return "unknown";
  return known < total ? "partly" : "known";
}
