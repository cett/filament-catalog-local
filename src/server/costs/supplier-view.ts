import { compareSuppliers, type SupplierComparison, type SupplierOrder, type SupplierStats } from "@/server/stats/suppliers";

// The Suppliers section reads this one view. It only shapes compareSuppliers's output into the three row groups the section
// renders (ranked, few orders, unknown seller) and keeps the window the section was asked for: the figures themselves are
// the model's, nothing is recomputed here.

export interface SupplierView extends SupplierComparison {
  /** the window this view was built for, as given: both null is all time */
  from: string | null;
  to: string | null;
  /** true once any purchase exists at all, regardless of the window: the window alone never hides the section */
  hasOrders: boolean;
  /** named sellers with enough orders to be in the comparison, spend descending */
  ranked: SupplierStats[];
  /** named sellers below the model's order threshold: shown, never marked cheapest */
  few: SupplierStats[];
  /** the orders with no seller entered, or null when none are in scope */
  unknown: SupplierStats | null;
}

/**
 * `window` is the page's period: both null is all time. Grouping is always by material family (the model's default): price
 * per kg is comparable only inside one material, and the per-profile view is out of this slice.
 */
export function buildSupplierView(
  allOrders: SupplierOrder[],
  currency: string,
  window: { from: string | null; to: string | null },
): SupplierView {
  const cmp = compareSuppliers(allOrders, { currency, from: window.from, to: window.to, by: "material" });
  const ranked = cmp.sellers.filter((s) => s.key !== null && s.ranked);
  const few = cmp.sellers.filter((s) => s.key !== null && !s.ranked);
  const unknown = cmp.sellers.find((s) => s.key === null) ?? null;
  return { ...cmp, from: window.from, to: window.to, hasOrders: allOrders.length > 0, ranked, few, unknown };
}
