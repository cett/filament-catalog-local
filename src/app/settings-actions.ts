"use server";

// The settings page's form actions (cett/filament-catalog-local#58, slice 1a). Each field is checked on the server; an invalid
// one fails the save with its error, and the submitted text comes back so the form does not empty itself.

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/form-state";
import { saveLowStockG } from "@/server/app-settings";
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

export async function saveSystemCurrencyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = { system_currency: formString(fd, "system_currency") };
  const r = await runForm(() => setSystemCurrency(values.system_currency), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}
