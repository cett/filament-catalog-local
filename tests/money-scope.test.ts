import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { fmtMoney, makeFormat, moneyCurrency, ROW_CURRENCY_SCOPE } from "@/lib/format";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { getMoneyScope, setSystemCurrency } from "@/server/system-currency";
import { setSetting } from "@/server/settings";

// The money scope (cett/filament-catalog-local#58, slice 1a): with uniform purchases an amount shows in the system currency; with mixed
// purchases it shows the currency of its own row. Nothing is converted.

beforeEach(() => {
  getSqlite().prepare("delete from purchases").run();
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
});

const addPurchaseIn = (currency: string) =>
  getDb().insert(schema.purchases).values({ purchasedAt: "2026-05-01", seller: "Shop A", currency }).run();

describe("moneyCurrency", () => {
  it("is the system currency for uniform data and the row currency for mixed data", () => {
    expect(moneyCurrency("USD", { currency: "EUR", mixed: false })).toBe("EUR");
    expect(moneyCurrency("USD", { currency: "EUR", mixed: true })).toBe("USD");
  });
});

describe("makeFormat money with a scope", () => {
  it("shows an amount in the system currency when the data is uniform", () => {
    const f = makeFormat("hu", { currency: "EUR", mixed: false });
    expect(f.money(10, "HUF")).toBe(fmtMoney(10, "EUR", "hu"));
    expect(f.money(10, "HUF")).not.toBe(fmtMoney(10, "HUF", "hu"));
  });

  it("shows an amount in the currency of its own row when the data is mixed", () => {
    const f = makeFormat("hu", { currency: "EUR", mixed: true });
    expect(f.money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
  });

  it("without a scope every amount shows the currency of its own row", () => {
    expect(makeFormat("hu").money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
    expect(makeFormat("hu", ROW_CURRENCY_SCOPE).money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
  });
});

describe("getMoneyScope", () => {
  it("is HUF and uniform with no purchase", () => {
    expect(getMoneyScope()).toEqual({ currency: "HUF", mixed: false });
  });

  it("is the one currency of the purchases, uniform, while no key is stored", () => {
    addPurchaseIn("EUR");
    addPurchaseIn("EUR");
    expect(getMoneyScope()).toEqual({ currency: "EUR", mixed: false });
  });

  it("is mixed when the purchases hold more than one currency", () => {
    addPurchaseIn("EUR");
    addPurchaseIn("USD");
    expect(getMoneyScope()).toEqual({ currency: "HUF", mixed: true });
  });

  it("carries the stored system currency while the data is mixed", () => {
    setSystemCurrency("HUF");
    addPurchaseIn("EUR");
    addPurchaseIn("USD");
    setSetting(SYSTEM_CURRENCY_KEY, "HUF");
    expect(getMoneyScope()).toEqual({ currency: "HUF", mixed: true });
  });
});
