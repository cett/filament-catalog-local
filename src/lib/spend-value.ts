import type { SpendTotals } from "@/server/stats/spend";

/**
 * What a row's spend is: "unknown" when it has orders and none has a value (a dash, not 0), "partly" when some orders are of
 * unknown value (the figure is a lower bound), "known" otherwise (a month with no order is a known zero). Pure: the page and
 * the card import it, so it carries no database code.
 */
export function valueState(row: SpendTotals): "known" | "partly" | "unknown" {
  if (row.orders > 0 && row.ordersWithValue === 0) return "unknown";
  return row.unknownValueOrders > 0 ? "partly" : "known";
}
