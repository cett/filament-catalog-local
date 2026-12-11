import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { DEFAULT_SYSTEM_CURRENCY, SYSTEM_CURRENCY_KEY, parseSystemCurrency } from "@/lib/system-currency";
import { getSystemCurrency, hasFinancialData, setSystemCurrency } from "@/server/system-currency";
import { clearSetting, setSetting } from "@/server/settings";

// The system currency: a known code is used as is; a missing key or anything else falls back to HUF. The getter reads
// the stored key on every call (no cache).

beforeEach(() => {
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
});

describe("parseSystemCurrency", () => {
  it("returns a known code as it is", () => {
    expect(parseSystemCurrency("USD")).toBe("USD");
    expect(parseSystemCurrency("EUR")).toBe("EUR");
    expect(parseSystemCurrency("HUF")).toBe("HUF");
  });

  it.each([null, undefined, "", "GBP", "huf", " EUR", "EUR "])("falls back to HUF for %j", (value) => {
    expect(parseSystemCurrency(value as string | null | undefined)).toBe(DEFAULT_SYSTEM_CURRENCY);
  });

  it("the default is HUF", () => {
    expect(DEFAULT_SYSTEM_CURRENCY).toBe("HUF");
  });
});

describe("getSystemCurrency", () => {
  it("is HUF while the key is missing", () => {
    expect(getSystemCurrency()).toBe("HUF");
  });

  it("reads the stored value on the next call, with no cache in between", () => {
    setSetting(SYSTEM_CURRENCY_KEY, "EUR");
    expect(getSystemCurrency()).toBe("EUR");
    setSetting(SYSTEM_CURRENCY_KEY, "USD");
    expect(getSystemCurrency()).toBe("USD");
  });

  it("falls back to HUF when the stored value is unknown", () => {
    setSetting(SYSTEM_CURRENCY_KEY, "XXX");
    expect(getSystemCurrency()).toBe("HUF");
  });

  it("is HUF again after the key is cleared", () => {
    setSetting(SYSTEM_CURRENCY_KEY, "USD");
    clearSetting(SYSTEM_CURRENCY_KEY);
    expect(getSystemCurrency()).toBe("HUF");
  });
});

// setSystemCurrency: a known code is stored, an unknown one is refused, and the value cannot change once a purchase exists
// (every price is stored in the system currency without conversion). Saving the value already in effect is always fine.

/** The AppError key a call throws, "" when it returns normally, "other" for any other error. */
const keyOf = (fn: () => void): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};

const addPurchase = () => getDb().insert(schema.purchases).values({ purchasedAt: "2026-05-01", seller: "Shop A" }).run();

describe("setSystemCurrency", () => {
  beforeEach(() => {
    getSqlite().prepare("delete from purchases").run();
    getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
  });

  it("stores a known code while there is no purchase", () => {
    expect(hasFinancialData()).toBe(false);
    setSystemCurrency("EUR");
    expect(getSystemCurrency()).toBe("EUR");
  });

  it("can change the value again while there is still no purchase", () => {
    setSystemCurrency("USD");
    setSystemCurrency("EUR");
    expect(getSystemCurrency()).toBe("EUR");
  });

  it("refuses a change once a purchase exists, and keeps the stored value", () => {
    setSystemCurrency("HUF");
    addPurchase();
    expect(hasFinancialData()).toBe(true);
    expect(keyOf(() => setSystemCurrency("EUR"))).toBe("system_currency.locked");
    expect(getSystemCurrency()).toBe("HUF");
  });

  it("accepts a save of the value already in effect while a purchase exists", () => {
    addPurchase();
    expect(keyOf(() => setSystemCurrency("HUF"))).toBe("");
    expect(getSystemCurrency()).toBe("HUF");
  });

  it("lifts the lock once every purchase is gone (the check reads the live table)", () => {
    addPurchase();
    expect(keyOf(() => setSystemCurrency("USD"))).toBe("system_currency.locked");
    getSqlite().prepare("delete from purchases").run();
    expect(hasFinancialData()).toBe(false);
    expect(keyOf(() => setSystemCurrency("USD"))).toBe("");
    expect(getSystemCurrency()).toBe("USD");
  });

  it.each(["GBP", "", "eur", " EUR", "EUR ", "XXX"])("refuses %j as invalid, with or without a purchase", (value) => {
    expect(keyOf(() => setSystemCurrency(value))).toBe("system_currency.invalid");
    addPurchase();
    expect(keyOf(() => setSystemCurrency(value))).toBe("system_currency.invalid");
    expect(getSystemCurrency()).toBe(DEFAULT_SYSTEM_CURRENCY);
  });

  it("rejects an invalid value before the lock is checked", () => {
    addPurchase();
    expect(keyOf(() => setSystemCurrency("GBP"))).toBe("system_currency.invalid");
  });
});
