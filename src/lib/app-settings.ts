// The app settings the settings page edits. One key of the `settings` table each.
// A missing or invalid stored value falls back to the default of that key only; the writer never stores a bad value.

import { checkCatalogAddress, DEFAULT_SPOOLMANDB_URL } from "@/lib/catalog-address";
import { LOW_STOCK_G } from "@/lib/fields";
import { DEFAULT_FIT_TUNING } from "@/lib/fit";

export const LOW_STOCK_KEY = "low_stock_g";

// The base address the QR code of a label carries (see label-base-url.ts); absent: the address the app is viewed on.
export const LABEL_BASE_URL_KEY = "label_base_url";

// The SpoolmanDB catalogue search: the address of the list, and a switch that turns the search on or off.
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

/** The MCP endpoint switch. Off by default: only the stored value "1" turns it on (a missing or any other value is off). */
export const MCP_ENABLED_KEY = "mcp_enabled";
export function parseMcpEnabled(value: string | null | undefined): boolean {
  return value === "1";
}

/** The REST endpoint switch (`/api/v1/*`), separate from the MCP one. Off by default: only the stored value "1" turns it on. */
export const REST_ENABLED_KEY = "rest_enabled";
export function parseRestEnabled(value: string | null | undefined): boolean {
  return value === "1";
}

/** The stored switch: "0" is off; a missing or any other value is on (the search is on by default). */
export function parseCatalogEnabled(value: string | null | undefined): boolean {
  return value !== "0";
}

// ── Haladó blokk: four whole-number settings, collapsed on the settings page ──────────────────────────────────
// Each one is read on every call (no process-level cache), so the change is in effect at the next request. The build-time body size
// limit of the server actions (12 MB, next.config.ts) is above the top of the upload range, so the upload limit can be changed here.

/**
 * The advanced fields: the settings key (also the form field name), the error key of a refused value, the default and the range.
 * Every value is a whole number; the range is inclusive. The defaults are the values the app had before the block existed.
 */
export const ADVANCED_FIELDS = [
  { key: "cache_ttl_hours", errorKey: "settings.advanced.cacheTtl.invalid", def: 24, min: 1, max: 168 },
  { key: "fit_reserve_c", errorKey: "settings.advanced.fitReserve.invalid", def: DEFAULT_FIT_TUNING.reserveC, min: 0, max: 50 },
  { key: "fit_hard_ease", errorKey: "settings.advanced.fitHardEase.invalid", def: DEFAULT_FIT_TUNING.hardEase, min: 0, max: 5 },
  { key: "upload_max_mib", errorKey: "settings.advanced.uploadMax.invalid", def: 10, min: 1, max: 11 },
] as const;

export type AdvancedField = (typeof ADVANCED_FIELDS)[number];
export type AdvancedKey = AdvancedField["key"];
export type AdvancedValues = Record<AdvancedKey, number>;

export function advancedField(key: string): AdvancedField {
  const f = ADVANCED_FIELDS.find((x) => x.key === key);
  if (!f) throw new Error(`unknown advanced setting: ${key}`);
  return f;
}

/** The form text as a whole number from the range, or null (invalid). Surrounding spaces are allowed. */
export function parseWholeInRange(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}

/** The stored text of one advanced field: the whole number when it is one in range, the default for anything else. */
export function parseAdvancedValue(field: AdvancedField, value: string | null | undefined): number {
  if (value == null) return field.def;
  return parseWholeInRange(value, field.min, field.max) ?? field.def;
}
