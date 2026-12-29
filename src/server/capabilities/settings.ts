import { z } from "zod";
import { saveAdvancedValues, saveCatalogSettings, saveLowStockG } from "../app-settings";
import { saveLabelBaseUrlByAgent } from "../label-url";
import { setSystemCurrency } from "../system-currency";
import { defineCapability } from "./types";

// The settings of the app: the low-stock threshold, the catalogue address and its switch, the system currency, the base address of
// the labels and the four advanced values. Each value is checked by the same function the settings page uses; a refused value stores nothing. Every field is required:
// a missing field is refused (it never clears a setting), and a blank text is refused (a setting is emptied by no capability).

/** A number is taken as its text, the way the form sends it, so the check is the same for both. A blank text is refused. */
const text = z.union([z.string().trim().min(1), z.number()]);

export const settingsCapabilities = [
  defineCapability({
    name: "settings_low_stock_save",
    description: "Set the low-stock threshold in grams: a stock below it is shown as low. A value out of range is refused.",
    kind: "write",
    actions: ["saveLowStockAction"],
    input: z.object({ low_stock_g: text.describe("grams, a whole number") }),
    run: (a) => saveLowStockG(String(a.low_stock_g)),
  }),
  defineCapability({
    name: "settings_label_base_url_save",
    description:
      "Set the base address the QR codes of the labels carry, for example the address of this computer on the local network: " +
      "http or https, a host and an optional port, no path. Any other form is refused, and so is a host the app does not answer " +
      "to (localhost, 127.0.0.1 and the listed host names are taken; another host can only be saved on the Settings page). " +
      "The app never calls this address.",
    kind: "write",
    actions: ["saveLabelBaseUrlAction"],
    idempotent: true,
    input: z.object({ label_base_url: z.string().trim().min(1).describe("scheme, host and optional port") }),
    run: (a) => saveLabelBaseUrlByAgent(a.label_base_url),
  }),
  defineCapability({
    name: "settings_catalog_save",
    description:
      "Set the catalogue address and turn the catalogue search on or off. A refused address stores nothing, and the switch is not saved either.",
    kind: "write",
    actions: ["saveCatalogSettingsAction"],
    input: z.object({
      catalog_address: z.string().trim().min(1).describe("an https address of the catalogue"),
      catalog_enabled: z.boolean(),
    }),
    run: (a) => saveCatalogSettings({ address: a.catalog_address, enabled: a.catalog_enabled }),
  }),
  defineCapability({
    name: "settings_system_currency_save",
    description: "Set the system currency. It cannot change once a purchase exists in another currency.",
    kind: "write",
    actions: ["saveSystemCurrencyAction"],
    input: z.object({ system_currency: z.string().trim().min(1).describe("a three-letter currency code, e.g. EUR") }),
    run: (a) => setSystemCurrency(a.system_currency),
  }),
  defineCapability({
    name: "settings_advanced_save",
    description:
      "Set the four advanced values together: the cache time in hours, the fit reserve and fit ease in degrees, and the upload limit in MiB. " +
      "One value out of range refuses the whole save.",
    kind: "write",
    actions: ["saveAdvancedSettingsAction"],
    input: z.object({
      cache_ttl_hours: text.describe("whole hours"),
      fit_reserve_c: text.describe("whole degrees"),
      fit_hard_ease: text.describe("whole number"),
      upload_max_mib: text.describe("whole MiB"),
    }),
    run: (a) =>
      saveAdvancedValues({
        cache_ttl_hours: String(a.cache_ttl_hours),
        fit_reserve_c: String(a.fit_reserve_c),
        fit_hard_ease: String(a.fit_hard_ease),
        upload_max_mib: String(a.upload_max_mib),
      }),
  }),
];
