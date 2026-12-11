import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { fmtMoney, makeFormat, moneyCurrency, ROW_CURRENCY_SCOPE } from "@/lib/format";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { countPurchasesOutside, getMoneyScope, setSystemCurrency } from "@/server/system-currency";

// The money scope (cett/filament-catalog-local#58, slice 1a). The predicate "uniform": every purchase is in the system currency (an
// empty table counts). Uniform: an amount shows in the system currency. Not uniform: it shows the currency of its own row.
// Nothing is converted.

beforeEach(() => {
  getSqlite().prepare("delete from purchases").run();
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
});

const addPurchaseIn = (currency: string) =>
  getDb().insert(schema.purchases).values({ purchasedAt: "2026-05-01", seller: "Shop A", currency }).run();

describe("moneyCurrency", () => {
  it("is the system currency when every purchase is in it, the row currency otherwise", () => {
    expect(moneyCurrency("USD", { currency: "EUR", uniform: true })).toBe("EUR");
    expect(moneyCurrency("USD", { currency: "EUR", uniform: false })).toBe("USD");
  });
});

describe("makeFormat money with a scope", () => {
  it("shows an amount in the system currency when the purchases are uniform", () => {
    const f = makeFormat("hu", { currency: "EUR", uniform: true });
    expect(f.money(10, "HUF")).toBe(fmtMoney(10, "EUR", "hu"));
    expect(f.money(10, "HUF")).not.toBe(fmtMoney(10, "HUF", "hu"));
  });

  it("shows an amount in the currency of its own row when the purchases are not uniform", () => {
    const f = makeFormat("hu", { currency: "EUR", uniform: false });
    expect(f.money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
  });

  it("without a scope every amount shows the currency of its own row", () => {
    expect(makeFormat("hu").money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
    expect(makeFormat("hu", ROW_CURRENCY_SCOPE).money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
  });
});

describe("the uniform predicate: the purchases all in the system currency", () => {
  it("holds for an empty table, with HUF as the system currency", () => {
    expect(countPurchasesOutside("HUF")).toBe(0);
    expect(getMoneyScope()).toEqual({ currency: "HUF", uniform: true });
  });

  it("holds when the only currency of the purchases is the starting value, with no key stored", () => {
    addPurchaseIn("EUR");
    addPurchaseIn("EUR");
    expect(getMoneyScope()).toEqual({ currency: "EUR", uniform: true });
    expect(countPurchasesOutside("EUR")).toBe(0);
  });

  it("holds with a stored key that matches the purchases (key EUR, EUR rows)", () => {
    setSystemCurrency("EUR");
    addPurchaseIn("EUR");
    expect(getMoneyScope()).toEqual({ currency: "EUR", uniform: true });
    expect(makeFormat("hu", getMoneyScope()).money(10, "EUR")).toBe(fmtMoney(10, "EUR", "hu"));
  });

  it("does not hold with a single unsupported currency (GBP only): the system currency is HUF, the row shows GBP", () => {
    addPurchaseIn("GBP");
    const scope = getMoneyScope();
    expect(scope).toEqual({ currency: "HUF", uniform: false });
    expect(countPurchasesOutside("HUF")).toBe(1);
    expect(makeFormat("hu", scope).money(10, "GBP")).toBe(fmtMoney(10, "GBP", "hu"));
  });

  it("does not hold with a stored key that differs from the purchases (key HUF, EUR rows): the rows keep EUR", () => {
    setSystemCurrency("HUF");
    addPurchaseIn("EUR");
    addPurchaseIn("EUR");
    const scope = getMoneyScope();
    expect(scope).toEqual({ currency: "HUF", uniform: false });
    expect(countPurchasesOutside("HUF")).toBe(2);
    expect(makeFormat("hu", scope).money(10, "EUR")).toBe(fmtMoney(10, "EUR", "hu"));
  });

  it("does not hold when the purchases hold more than one currency, and counts the ones outside the starting value", () => {
    addPurchaseIn("EUR");
    addPurchaseIn("USD");
    expect(getMoneyScope()).toEqual({ currency: "HUF", uniform: false });
    expect(countPurchasesOutside("HUF")).toBe(2);
  });

  it("holds with a stored HUF and only HUF rows", () => {
    setSystemCurrency("HUF");
    addPurchaseIn("HUF");
    expect(getMoneyScope()).toEqual({ currency: "HUF", uniform: true });
  });
});
