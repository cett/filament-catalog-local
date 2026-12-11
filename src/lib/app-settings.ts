// The app settings the settings page edits (cett/filament-catalog-local#58, slice 1a). One key of the `settings` table each.
// A missing or invalid stored value falls back to the default of that key only; the writer never stores a bad value.

import { LOW_STOCK_G } from "@/lib/fields";

export const LOW_STOCK_KEY = "low_stock_g";
/** The default of the low-stock limit, in grams: a spool at or under it is "running low". */
export const LOW_STOCK_DEFAULT_G = LOW_STOCK_G;
export const LOW_STOCK_MIN_G = 1;
export const LOW_STOCK_MAX_G = 100000;

/** The form text as grams: a whole number from the range, or null (invalid). Surrounding spaces are allowed. */
export function parseLowStockText(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const g = Number(t);
  return g >= LOW_STOCK_MIN_G && g <= LOW_STOCK_MAX_G ? g : null;
}

/** The stored text as grams: the whole number when it is one in range, the default for anything else. */
export function parseLowStockG(value: string | null | undefined): number {
  if (value == null) return LOW_STOCK_DEFAULT_G;
  return parseLowStockText(value) ?? LOW_STOCK_DEFAULT_G;
}
