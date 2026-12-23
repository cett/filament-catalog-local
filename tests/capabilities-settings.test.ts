import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  saveAdvancedSettingsAction,
  saveCatalogSettingsAction,
  saveLowStockAction,
  saveSystemCurrencyAction,
} from "@/app/settings-actions";
import { getAdvancedValues, getCatalogAddress, getCatalogEnabled, getLowStockG } from "@/server/app-settings";
import { execute } from "@/server/capabilities/execute";
import { settingsCapabilities } from "@/server/capabilities/settings";
import type { CapabilityContext } from "@/server/capabilities/types";
import { setSetting } from "@/server/settings";
import { getSystemCurrency } from "@/server/system-currency";

// PARITY of the settings capabilities with the settings form actions: the same value through the action (FormData, a text) and
// through the capability (a typed value), and the same refusal. The settings are global, so each case reads the stored value back.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const cap = (name: string) => settingsCapabilities.find((c) => c.name === name)!;
const call = (name: string, input: unknown) => execute(cap(name), input, ctx);
const NO_STATE = { ok: false, errors: [] } as never;
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};
const refusedMessage = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string } }).error;
};

describe("a missing field is refused and clears nothing; a blank text is refused", () => {
  const failure = (r: Awaited<ReturnType<typeof call>>) => {
    expect(r.ok).toBe(false);
    return (r as { ok: false; error: { code: string; message: string } }).error;
  };

  it("each save refuses a missing field and a blank text, and the stored value stays", async () => {
    await saveLowStockAction(NO_STATE, form({ low_stock_g: "600" }));
    expect(failure(await call("settings_low_stock_save", {})).code).toBe("invalid_input");
    expect(failure(await call("settings_low_stock_save", { low_stock_g: "" })).code).toBe("invalid_input");
    expect(getLowStockG()).toBe(600);

    await saveCatalogSettingsAction(NO_STATE, form({ catalog_address: "https://catalog.example.org/a.json", catalog_enabled: "on" }));
    expect(failure(await call("settings_catalog_save", { catalog_enabled: false })).code).toBe("invalid_input");
    expect(failure(await call("settings_catalog_save", { catalog_address: "", catalog_enabled: false })).code).toBe("invalid_input");
    expect(getCatalogAddress()).toBe("https://catalog.example.org/a.json");
    expect(getCatalogEnabled()).toBe(true);

    await saveSystemCurrencyAction(NO_STATE, form({ system_currency: "EUR" }));
    expect(failure(await call("settings_system_currency_save", {})).code).toBe("invalid_input");
    expect(failure(await call("settings_system_currency_save", { system_currency: " " })).code).toBe("invalid_input");
    expect(getSystemCurrency()).toBe("EUR");

    await saveAdvancedSettingsAction(
      NO_STATE,
      form({ cache_ttl_hours: "12", fit_reserve_c: "3", fit_hard_ease: "1", upload_max_mib: "5" }),
    );
    expect(failure(await call("settings_advanced_save", { cache_ttl_hours: 6, fit_reserve_c: 4, fit_hard_ease: 2 })).code).toBe(
      "invalid_input",
    );
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 12, fit_reserve_c: 3, fit_hard_ease: 1, upload_max_mib: 5 });
  });
});

describe("settings_low_stock_save", () => {
  it("stores the threshold as the form action does, and refuses an invalid one with the same message", async () => {
    const a = await saveLowStockAction(NO_STATE, form({ low_stock_g: "600" }));
    expect(a.ok).toBe(true);
    expect(getLowStockG()).toBe(600);

    const c = await call("settings_low_stock_save", { low_stock_g: 650 });
    expect(c.ok).toBe(true);
    expect(getLowStockG()).toBe(650);

    const badA = await saveLowStockAction(NO_STATE, form({ low_stock_g: "abc" }));
    expect(badA.ok).toBe(false);
    const badC = refusedMessage(await call("settings_low_stock_save", { low_stock_g: "abc" }));
    expect(badC.code).toBe("invalid_input");
    expect(badA.errors[0]).toBe(badC.message);
    expect(getLowStockG()).toBe(650);
  });
});

describe("settings_catalog_save", () => {
  it("stores the address and the switch together, as the form action does", async () => {
    const a = await saveCatalogSettingsAction(
      NO_STATE,
      form({ catalog_address: "https://catalog.example.org/filaments.json", catalog_enabled: "on" }),
    );
    expect(a.ok).toBe(true);
    expect(getCatalogAddress()).toBe("https://catalog.example.org/filaments.json");
    expect(getCatalogEnabled()).toBe(true);

    const c = await call("settings_catalog_save", { catalog_address: "https://catalog.example.org/other.json", catalog_enabled: false });
    expect(c.ok).toBe(true);
    expect(getCatalogAddress()).toBe("https://catalog.example.org/other.json");
    expect(getCatalogEnabled()).toBe(false);
  });

  it("refuses a bad address with the form's message, and then stores neither the address nor the switch", async () => {
    const before = getCatalogAddress();
    const a = await saveCatalogSettingsAction(NO_STATE, form({ catalog_address: "ftp://catalog.example.org/x", catalog_enabled: "on" }));
    expect(a.ok).toBe(false);
    const c = refusedMessage(
      await call("settings_catalog_save", { catalog_address: "ftp://catalog.example.org/x", catalog_enabled: true }),
    );
    expect(a.errors[0]).toBe(c.message);
    expect(getCatalogAddress()).toBe(before);
    expect(getCatalogEnabled()).toBe(false);
  });
});

describe("settings_system_currency_save", () => {
  it("stores the currency as the form action does, and refuses an unknown code with the same message", async () => {
    const a = await saveSystemCurrencyAction(NO_STATE, form({ system_currency: "EUR" }));
    expect(a.ok).toBe(true);
    expect(getSystemCurrency()).toBe("EUR");

    const c = await call("settings_system_currency_save", { system_currency: "USD" });
    expect(c.ok).toBe(true);
    expect(getSystemCurrency()).toBe("USD");

    const badA = await saveSystemCurrencyAction(NO_STATE, form({ system_currency: "XYZW" }));
    expect(badA.ok).toBe(false);
    const badC = refusedMessage(await call("settings_system_currency_save", { system_currency: "XYZW" }));
    expect(badA.errors[0]).toBe(badC.message);
    expect(getSystemCurrency()).toBe("USD");
  });
});

describe("settings_advanced_save", () => {
  it("stores the four values together, as the form action does", async () => {
    const a = await saveAdvancedSettingsAction(
      NO_STATE,
      form({ cache_ttl_hours: "12", fit_reserve_c: "3", fit_hard_ease: "1", upload_max_mib: "5" }),
    );
    expect(a.ok).toBe(true);
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 12, fit_reserve_c: 3, fit_hard_ease: 1, upload_max_mib: 5 });

    const c = await call("settings_advanced_save", { cache_ttl_hours: 6, fit_reserve_c: "4", fit_hard_ease: 2, upload_max_mib: 7 });
    expect(c.ok).toBe(true);
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 6, fit_reserve_c: 4, fit_hard_ease: 2, upload_max_mib: 7 });
  });

  it("refuses the whole save when one value is out of range: the same message, and nothing stored", async () => {
    const before = getAdvancedValues();
    const a = await saveAdvancedSettingsAction(
      NO_STATE,
      form({ cache_ttl_hours: "0", fit_reserve_c: "3", fit_hard_ease: "1", upload_max_mib: "5" }),
    );
    expect(a.ok).toBe(false);
    const c = refusedMessage(
      await call("settings_advanced_save", { cache_ttl_hours: 0, fit_reserve_c: 3, fit_hard_ease: 1, upload_max_mib: 5 }),
    );
    expect(a.errors[0]).toBe(c.message);
    expect(getAdvancedValues()).toEqual(before);
  });
});
