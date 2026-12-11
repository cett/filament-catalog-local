import { getDb, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { LOW_STOCK_KEY, LOW_STOCK_MAX_G, LOW_STOCK_MIN_G, parseLowStockG, parseLowStockText } from "@/lib/app-settings";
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
