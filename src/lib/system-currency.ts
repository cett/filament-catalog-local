// The system currency (cett/filament-catalog-local#58, slice 1a). One currency for the whole database: every price,
// unit price and material cost is stored in it, without conversion. Stored under one key of the `settings` table;
// `getSystemCurrency` (server/system-currency.ts) is the only reader.

export const SYSTEM_CURRENCIES = ["HUF", "USD", "EUR"] as const;
export type SystemCurrency = (typeof SYSTEM_CURRENCIES)[number];

export const SYSTEM_CURRENCY_KEY = "system_currency";
export const DEFAULT_SYSTEM_CURRENCY: SystemCurrency = "HUF";

/** The stored text as a currency: a known code, or the default when the key is missing or holds anything else. */
export function parseSystemCurrency(value: string | null | undefined): SystemCurrency {
  return SYSTEM_CURRENCIES.find((c) => c === value) ?? DEFAULT_SYSTEM_CURRENCY;
}
