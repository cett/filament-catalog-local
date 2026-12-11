import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveLowStockAction, saveSystemCurrencyAction } from "@/app/settings-actions";
import { getDb, getSqlite, schema } from "@/db/client";
import { LOW_STOCK_KEY } from "@/lib/app-settings";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { getLowStockG } from "@/server/app-settings";
import { getSystemCurrency } from "@/server/system-currency";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

// The settings page's form action: a valid limit is saved and reported as ok; an invalid one fails with its message and hands the
// typed text back, and the stored limit does not change.

const form = (low_stock_g: string) => {
  const fd = new FormData();
  fd.set("low_stock_g", low_stock_g);
  return fd;
};

beforeEach(() => {
  getSqlite().prepare("delete from settings where key = ?").run(LOW_STOCK_KEY);
});

describe("saveLowStockAction", () => {
  it("saves a valid limit and reports ok", async () => {
    const r = await saveLowStockAction({ ok: false, errors: [] }, form("350"));
    expect(r).toEqual({ ok: true, errors: [] });
    expect(getLowStockG()).toBe(350);
  });

  it("fails an invalid limit with its message, hands the text back, and keeps the stored value", async () => {
    await saveLowStockAction({ ok: false, errors: [] }, form("350"));
    const r = await saveLowStockAction({ ok: false, errors: [] }, form("0"));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toMatch(/100000/);
    expect(r.values).toEqual({ low_stock_g: "0" });
    expect(getLowStockG()).toBe(350);
  });

  it("fails an empty field", async () => {
    const r = await saveLowStockAction({ ok: false, errors: [] }, form(""));
    expect(r.ok).toBe(false);
    expect(getLowStockG()).toBe(200);
  });
});

describe("saveSystemCurrencyAction", () => {
  const currencyForm = (system_currency: string) => {
    const fd = new FormData();
    fd.set("system_currency", system_currency);
    return fd;
  };

  beforeEach(() => {
    getSqlite().prepare("delete from purchases").run();
    getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
  });

  it("saves a known currency while there is no purchase", async () => {
    const r = await saveSystemCurrencyAction({ ok: false, errors: [] }, currencyForm("EUR"));
    expect(r).toEqual({ ok: true, errors: [] });
    expect(getSystemCurrency()).toBe("EUR");
  });

  it("fails a change once a purchase exists, and keeps the stored currency", async () => {
    getDb().insert(schema.purchases).values({ purchasedAt: "2026-05-01", seller: "Shop A" }).run();
    const r = await saveSystemCurrencyAction({ ok: false, errors: [] }, currencyForm("USD"));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBe(1);
    expect(r.values).toEqual({ system_currency: "USD" });
    expect(getSystemCurrency()).toBe("HUF");
  });

  it("fails an unknown currency with its message", async () => {
    const r = await saveSystemCurrencyAction({ ok: false, errors: [] }, currencyForm("GBP"));
    expect(r.ok).toBe(false);
    expect(getSystemCurrency()).toBe("HUF");
  });
});
