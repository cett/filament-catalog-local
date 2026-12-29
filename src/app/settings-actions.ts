"use server";

// The settings page's form actions. Each field is checked on the server; an invalid
// one fails the save with its error, and the submitted text comes back so the form does not empty itself.

import { revalidatePath } from "next/cache";
import { ADVANCED_FIELDS, type AdvancedKey } from "@/lib/app-settings";
import type { FormState } from "@/lib/form-state";
import { createApiToken, revokeApiToken } from "@/server/api-tokens/store";
import {
  saveAdvancedValues,
  saveCatalogSettings,
  saveLabelBaseUrl,
  saveLowStockG,
  saveMcpEnabled,
  saveRestEnabled,
} from "@/server/app-settings";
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

// An empty field removes the saved address: the labels then carry the address they are viewed on.
export async function saveLabelBaseUrlAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { label_base_url: formString(fd, "label_base_url") };
  const r = await runForm(() => saveLabelBaseUrl(values.label_base_url), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

// The address and the switch are saved together: the address is checked first, so a refused address stores nothing, and the
// switch is not saved either. An unchecked box sends no field, which reads as "off".
export async function saveCatalogSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { catalog_address: formString(fd, "catalog_address"), catalog_enabled: formString(fd, "catalog_enabled") };
  const r = await runForm(() => saveCatalogSettings({ address: values.catalog_address, enabled: values.catalog_enabled === "on" }), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

// The MCP card. The switch is its own form (an unchecked box sends no field, which reads as "off"). A new token comes back in the
// state of the create form ONCE, for the page to show with a copy button: it is never put in a URL, a flash message or a log.
export async function saveMcpEnabledAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { mcp_enabled: formString(fd, "mcp_enabled") };
  const r = await runForm(() => saveMcpEnabled(values.mcp_enabled === "on"), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

// The REST switch, a form of its own like the MCP one (an unchecked box sends no field, which reads as "off").
export async function saveRestEnabledAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { rest_enabled: formString(fd, "rest_enabled") };
  const r = await runForm(() => saveRestEnabled(values.rest_enabled === "on"), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

export type CreatedTokenState = FormState & { created?: { name: string; token: string } };

export async function createApiTokenAction(_prev: CreatedTokenState, fd: FormData): Promise<CreatedTokenState> {
  const values = { token_name: formString(fd, "token_name") };
  const r = await runForm(() => createApiToken(values.token_name), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [], created: { name: r.value.name, token: r.value.token } };
}

export async function revokeApiTokenAction(fd: FormData): Promise<void> {
  const id = Number(formString(fd, "token_id"));
  if (Number.isInteger(id) && id > 0) revokeApiToken(id);
  revalidatePath("/", "layout");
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
