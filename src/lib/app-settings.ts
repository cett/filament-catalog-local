// The app settings the settings page edits (cett/filament-catalog-local#58, slice 1a). One key of the `settings` table each.
// A missing or invalid stored value falls back to the default of that key only; the writer never stores a bad value.

import { checkCatalogAddress, DEFAULT_SPOOLMANDB_URL } from "@/lib/catalog-address";
import { LOW_STOCK_G } from "@/lib/fields";

export const LOW_STOCK_KEY = "low_stock_g";

// The SpoolmanDB catalogue search (slice 2): the address of the list, and a switch that turns the search on or off.
export const CATALOG_ADDRESS_KEY = "catalog_address";
export const CATALOG_ENABLED_KEY = "catalog_enabled";
/** The default address of the list: the public SpoolmanDB file. */
export const CATALOG_ADDRESS_DEFAULT = DEFAULT_SPOOLMANDB_URL;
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

/**
 * The stored address as the catalogue address: the stored value when it passes checkCatalogAddress, the default for anything
 * else (missing, or a value that was changed by hand in the database). The download checks the address again before it uses it.
 */
export function parseCatalogAddress(value: string | null | undefined): string {
  if (value == null) return CATALOG_ADDRESS_DEFAULT;
  const check = checkCatalogAddress(value);
  return check.ok ? check.url : CATALOG_ADDRESS_DEFAULT;
}

/** The stored switch: "0" is off; a missing or any other value is on (the search is on by default). */
export function parseCatalogEnabled(value: string | null | undefined): boolean {
  return value !== "0";
}
