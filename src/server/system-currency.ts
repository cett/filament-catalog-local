import { ne, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { log } from "@/lib/log";
import { DEFAULT_SYSTEM_CURRENCY, SYSTEM_CURRENCIES, SYSTEM_CURRENCY_KEY, type SystemCurrency } from "@/lib/system-currency";
import { audit } from "@/server/audit";
import { getSetting, setSetting, storedT } from "@/server/settings";
import type { MoneyScope } from "@/lib/format";

/**
 * Where the system currency comes from:
 * - "stored": the settings key holds a known code;
 * - "purchases": the key is missing and every purchase is in one supported currency (that is the starting value);
 * - "default": the key is missing and there is no purchase, or the only one is in an unsupported currency: HUF;
 * - "mixed": the key is missing and the purchases hold more than one currency: HUF, and the settings page warns.
 */
export type SystemCurrencySource = "stored" | "purchases" | "default" | "mixed";

export type SystemCurrencyResolution = { currency: SystemCurrency; source: SystemCurrencySource };

/** The distinct currency codes the purchases hold. */
function purchaseCurrencies(db: DBX): string[] {
  return db
    .selectDistinct({ currency: schema.purchases.currency })
    .from(schema.purchases)
    .all()
    .map((row) => row.currency);
}

// An unknown stored value is treated as a missing key, and logged once per process. The value itself is not logged: it is
// stored text, and the log file has no need of it. A flag, not a cache of the currency: the currency is read on every call.
let unknownStoredLogged = false;

/**
 * The system currency in effect, with its source. No process-level cache of the value: the server action, the route handler
 * and the RSC can each hold their own module instance, so a save in one would stay stale in another. Reads the settings key
 * and, when it is missing, the purchases. Has no side effect: it writes nothing.
 */
export function resolveSystemCurrency(db: DBX = getDb()): SystemCurrencyResolution {
  const stored = getSetting(SYSTEM_CURRENCY_KEY, db);
  const known = SYSTEM_CURRENCIES.find((c) => c === stored);
  if (known !== undefined) return { currency: known, source: "stored" };
  if (stored !== null && !unknownStoredLogged) {
    unknownStoredLogged = true;
    log.warn("currency.unknown_stored");
  }
  const codes = purchaseCurrencies(db);
  if (codes.length > 1) return { currency: DEFAULT_SYSTEM_CURRENCY, source: "mixed" };
  const only = SYSTEM_CURRENCIES.find((c) => c === codes[0]);
  if (only !== undefined) return { currency: only, source: "purchases" };
  return { currency: DEFAULT_SYSTEM_CURRENCY, source: "default" };
}

export function getSystemCurrency(db: DBX = getDb()): SystemCurrency {
  return resolveSystemCurrency(db).currency;
}

/** The money scope of a request: the system currency, and whether every purchase is in it (see makeFormat). */
export function getMoneyScope(db: DBX = getDb()): MoneyScope {
  const currency = getSystemCurrency(db);
  return { currency, uniform: countPurchasesOutside(currency, db) === 0 };
}

/**
 * The one place that says whether there is financial data: it locks the system currency. Once any purchase exists, every stored
 * price is in the system currency without conversion, so a change would silently relabel them. Purchases now; the cost fields
 * join this check when they are added. purchase_items cannot exist without a purchase (foreign key, cascade), so the purchases
 * table alone is the check.
 */
export function hasFinancialData(db: DBX = getDb()): boolean {
  return db.select({ id: schema.purchases.id }).from(schema.purchases).limit(1).get() !== undefined;
}

/**
 * A purchase is recorded in the system currency only: the create and the update call this (the JSON import, a restore, keeps a purchase of another currency as it is: see import-json.ts). Another currency is
 * refused; nothing is converted.
 */
export function assertSystemCurrency(currency: string, db: DBX = getDb()): void {
  const system = getSystemCurrency(db);
  if (currency !== system) throw new AppError("system_currency.purchase_mismatch", { currency, system });
}

/** How many purchases are in a currency other than the given one. Zero means every purchase is in it (an empty table too): the
 * formatter then shows the system currency, and the settings page warns with the count otherwise. */
export function countPurchasesOutside(currency: string, db: DBX = getDb()): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(schema.purchases)
    .where(ne(schema.purchases.currency, currency))
    .get();
  return Number(row?.n ?? 0);
}

/**
 * Sets the system currency. Throws AppError("system_currency.invalid") for a code outside SYSTEM_CURRENCIES, and
 * AppError("system_currency.locked") when the value would change while financial data exists. The check and the write run
 * in one transaction, so a purchase saved in between cannot slip past the lock. Saving the value already in effect is always
 * allowed; saving it also stores the key, so a starting value taken from the purchases becomes an explicit choice.
 */
export function setSystemCurrency(value: string, db: DBX = getDb()): void {
  const next = SYSTEM_CURRENCIES.find((c) => c === value);
  if (next === undefined) throw new AppError("system_currency.invalid");
  const run = (tx: DBX) => {
    if (resolveSystemCurrency(tx).currency !== next && hasFinancialData(tx)) throw new AppError("system_currency.locked");
    if (getSetting(SYSTEM_CURRENCY_KEY, tx) !== next) {
      setSetting(SYSTEM_CURRENCY_KEY, next, tx);
      audit("settings", null, "currency", storedT(tx)("audit.settings.currency", { currency: next }), tx);
    }
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

export { DEFAULT_SYSTEM_CURRENCY };
