import { getDb, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { checkCatalogAddress } from "@/lib/catalog-address";
import {
  CATALOG_ADDRESS_KEY,
  CATALOG_ENABLED_KEY,
  LOW_STOCK_KEY,
  LOW_STOCK_MAX_G,
  LOW_STOCK_MIN_G,
  parseCatalogAddress,
  parseCatalogEnabled,
  parseLowStockG,
  parseLowStockText,
} from "@/lib/app-settings";
import { getSetting, setSetting } from "@/server/settings";

/** The low-stock limit in effect. Read on every call, no process-level cache (see getSystemCurrency). */
export function getLowStockG(db: DBX = getDb()): number {
  return parseLowStockG(getSetting(LOW_STOCK_KEY, db));
}

/** Saves the limit. AppError("settings.lowStock.invalid") for anything but a whole number of grams in the range. */
export function saveLowStockG(text: string, db: DBX = getDb()): void {
  const g = parseLowStockText(text);
  if (g === null) throw new AppError("settings.lowStock.invalid", { min: LOW_STOCK_MIN_G, max: LOW_STOCK_MAX_G });
  setSetting(LOW_STOCK_KEY, String(g), db);
}

/** The catalogue address in effect (see parseCatalogAddress). Read on every call, no process-level cache. */
export function getCatalogAddress(db: DBX = getDb()): string {
  return parseCatalogAddress(getSetting(CATALOG_ADDRESS_KEY, db));
}

/**
 * Saves the catalogue address after the same check the download makes. AppError("settings.catalog.invalid") for anything the
 * check refuses; nothing is stored then. The stored value is the normalised address the check returns.
 */
export function saveCatalogAddress(text: string, db: DBX = getDb()): void {
  const check = checkCatalogAddress(text);
  if (!check.ok) throw new AppError("settings.catalog.invalid");
  setSetting(CATALOG_ADDRESS_KEY, check.url, db);
}

/** Whether the catalogue search is on. On by default (a missing key). Read on every call. */
export function getCatalogEnabled(db: DBX = getDb()): boolean {
  return parseCatalogEnabled(getSetting(CATALOG_ENABLED_KEY, db));
}

/** Turns the catalogue search on or off. Stored as "1" or "0". */
export function saveCatalogEnabled(on: boolean, db: DBX = getDb()): void {
  setSetting(CATALOG_ENABLED_KEY, on ? "1" : "0", db);
}
