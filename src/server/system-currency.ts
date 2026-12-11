import { getDb, type DBX } from "@/db/client";
import { DEFAULT_SYSTEM_CURRENCY, SYSTEM_CURRENCY_KEY, parseSystemCurrency, type SystemCurrency } from "@/lib/system-currency";
import { getSetting } from "@/server/settings";

/**
 * The system currency in effect. No process-level cache: the server action, the route handler and the RSC can each hold
 * their own module instance, so a save in one would stay stale in another. One small read per call.
 */
export function getSystemCurrency(db: DBX = getDb()): SystemCurrency {
  return parseSystemCurrency(getSetting(SYSTEM_CURRENCY_KEY, db));
}

export { DEFAULT_SYSTEM_CURRENCY };
