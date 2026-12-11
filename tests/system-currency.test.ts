import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { DEFAULT_SYSTEM_CURRENCY, SYSTEM_CURRENCY_KEY, parseSystemCurrency } from "@/lib/system-currency";
import { getSystemCurrency } from "@/server/system-currency";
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
