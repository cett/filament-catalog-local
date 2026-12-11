import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import {
  DEFAULT_SYSTEM_CURRENCY,
  SYSTEM_CURRENCIES,
  SYSTEM_CURRENCY_KEY,
  parseSystemCurrency,
  type SystemCurrency,
} from "@/lib/system-currency";
import { getSetting, setSetting } from "@/server/settings";

/**
 * The system currency in effect. No process-level cache: the server action, the route handler and the RSC can each hold
 * their own module instance, so a save in one would stay stale in another. One small read per call.
 */
export function getSystemCurrency(db: DBX = getDb()): SystemCurrency {
  return parseSystemCurrency(getSetting(SYSTEM_CURRENCY_KEY, db));
}

/**
 * True once any purchase exists. Every stored price is in the system currency without conversion, so a change after
 * this point would silently relabel them. purchase_items cannot exist without a purchase (foreign key, cascade), so the
 * purchases table alone is the check.
 */
export function hasFinancialData(db: DBX = getDb()): boolean {
  return db.select({ id: schema.purchases.id }).from(schema.purchases).limit(1).get() !== undefined;
}

/**
 * Sets the system currency. Throws AppError("system_currency.invalid") for a code outside SYSTEM_CURRENCIES, and
 * AppError("system_currency.locked") when the value would change while financial data exists. The check and the write
 * run in one transaction, so a purchase saved in between cannot slip past the lock. Saving the value already in effect
 * is always allowed.
 */
export function setSystemCurrency(value: string, db: DBX = getDb()): void {
  const next = SYSTEM_CURRENCIES.find((c) => c === value);
  if (next === undefined) throw new AppError("system_currency.invalid");
  const run = (tx: DBX) => {
    if (getSystemCurrency(tx) === next) return;
    if (hasFinancialData(tx)) throw new AppError("system_currency.locked");
    setSetting(SYSTEM_CURRENCY_KEY, next, tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

export { DEFAULT_SYSTEM_CURRENCY };
