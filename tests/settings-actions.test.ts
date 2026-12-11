import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveAdvancedSettingsAction, saveLowStockAction, saveSystemCurrencyAction } from "@/app/settings-actions";
import { getDb, getSqlite, schema } from "@/db/client";
import { ADVANCED_FIELDS, LOW_STOCK_KEY } from "@/lib/app-settings";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { getAdvancedValues, getLowStockG } from "@/server/app-settings";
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

describe("saveAdvancedSettingsAction", () => {
  const advancedForm = (over: Record<string, string> = {}) => {
    const fd = new FormData();
    const values: Record<string, string> = {
      cache_ttl_hours: "24",
      fit_reserve_c: "10",
      fit_hard_ease: "2",
      upload_max_mib: "10",
      ...over,
    };
    for (const [k, v] of Object.entries(values)) fd.set(k, v);
    return fd;
  };

  beforeEach(() => {
    getSqlite()
      .prepare(`delete from settings where key in (${ADVANCED_FIELDS.map(() => "?").join(",")})`)
      .run(...ADVANCED_FIELDS.map((f) => f.key));
  });

  it("saves the four values together and reports ok", async () => {
    const r = await saveAdvancedSettingsAction({ ok: false, errors: [] }, advancedForm({ cache_ttl_hours: "48", fit_hard_ease: "0" }));
    expect(r).toEqual({ ok: true, errors: [] });
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 48, fit_reserve_c: 10, fit_hard_ease: 0, upload_max_mib: 10 });
  });

  it("refuses the whole save when one value is out of range: the error is that field's, the typed values come back, nothing is stored", async () => {
    await saveAdvancedSettingsAction({ ok: false, errors: [] }, advancedForm({ cache_ttl_hours: "48" }));
    const r = await saveAdvancedSettingsAction({ ok: false, errors: [] }, advancedForm({ cache_ttl_hours: "72", upload_max_mib: "12" }));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toMatch(/11/);
    expect(r.values).toEqual({ cache_ttl_hours: "72", fit_reserve_c: "10", fit_hard_ease: "2", upload_max_mib: "12" });
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 48, fit_reserve_c: 10, fit_hard_ease: 2, upload_max_mib: 10 });
  });

  it("a field missing from the form is refused, not read as the default", async () => {
    const fd = advancedForm();
    fd.delete("fit_reserve_c");
    const r = await saveAdvancedSettingsAction({ ok: false, errors: [] }, fd);
    expect(r.ok).toBe(false);
    expect(getAdvancedValues().fit_reserve_c).toBe(10);
  });
});
