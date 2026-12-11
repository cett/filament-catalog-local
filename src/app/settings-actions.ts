"use server";

// The settings page's form actions (cett/filament-catalog-local#58, slice 1a). Each field is checked on the server; an invalid
// one fails the save with its error, and the submitted text comes back so the form does not empty itself.

import { revalidatePath } from "next/cache";
import { ADVANCED_FIELDS, type AdvancedKey } from "@/lib/app-settings";
import type { FormState } from "@/lib/form-state";
import { saveAdvancedValues, saveCatalogAddress, saveCatalogEnabled, saveLowStockG } from "@/server/app-settings";
import { setSystemCurrency } from "@/server/system-currency";
import { runForm } from "@/server/action";
import { formString } from "@/server/form-data";

export async function saveLowStockAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { low_stock_g: formString(fd, "low_stock_g") };
  const r = await runForm(() => saveLowStockG(values.low_stock_g), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

// The address and the switch are saved together: the address is checked first, so a refused address stores nothing, and the
// switch is not saved either. An unchecked box sends no field, which reads as "off".
export async function saveCatalogSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { catalog_address: formString(fd, "catalog_address"), catalog_enabled: formString(fd, "catalog_enabled") };
  const r = await runForm(() => {
    saveCatalogAddress(values.catalog_address);
    saveCatalogEnabled(values.catalog_enabled === "on");
  }, values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

export async function saveSystemCurrencyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { system_currency: formString(fd, "system_currency") };
  const r = await runForm(() => setSystemCurrency(values.system_currency), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

// The advanced block: the four fields are checked together, and a refused one fails the save with its own error (nothing is stored).
export async function saveAdvancedSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = Object.fromEntries(ADVANCED_FIELDS.map((f) => [f.key, formString(fd, f.key)])) as Record<AdvancedKey, string>;
  const r = await runForm(() => saveAdvancedValues(values), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}
