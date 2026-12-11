"use server";

// Reference slice: see docs/reference-slice.md

import { revalidatePath } from "next/cache";
import { HYGROSCOPIC_LEVELS } from "@/lib/drying";
import { DRYER_FIELDS, PRINTER_FIELDS, type EquipFieldDef, type Equipment } from "@/lib/equipment";
import type { FormState } from "@/lib/form-state";
import { runForm } from "@/server/action";
import { formString } from "@/server/form-data";
import { clearDryer, clearPrinter, getEquipment, saveDryer, savePrinter } from "@/server/equipment";
import { clearDryingThresholds, saveDryingThresholds } from "@/server/drying-settings";

// Felszerelés-profil Server Action-ök. Az űrlap mezőnevei = a PRINTER_FIELDS / DRYER_FIELDS kulcsai;
// a tristate mező értéke "yes" | "no" | "" (ismeretlen). useActionState-tel:
//   const [state, action] = useActionState(savePrinterAction, { ok: false, errors: [] });

function read(fd: FormData, fields: readonly EquipFieldDef[]): Record<string, string> {
  return Object.fromEntries(
    fields.map((f) => {
      return [f.key, formString(fd, f.key)];
    }),
  );
}

async function save(fd: FormData, fields: readonly EquipFieldDef[], fn: (v: Record<string, string>) => unknown): Promise<FormState> {
  const values = read(fd, fields);
  const r = await runForm(() => fn(values), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}

export async function getEquipmentAction(): Promise<Equipment> {
  return getEquipment();
}
export async function savePrinterAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return save(fd, PRINTER_FIELDS, savePrinter);
}
export async function saveDryerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return save(fd, DRYER_FIELDS, saveDryer);
}
export async function clearPrinterAction(): Promise<void> {
  clearPrinter();
  revalidatePath("/", "layout");
}
export async function clearDryerAction(): Promise<void> {
  clearDryer();
  revalidatePath("/", "layout");
}

// The drying thresholds (the Drying thresholds card): four text fields, one per level. Each field is checked on the server;
// an invalid one fails the whole save with its error, and the submitted text comes back so the form does not empty itself.
export async function saveDryingThresholdsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = Object.fromEntries(HYGROSCOPIC_LEVELS.map((level) => [level, formString(fd, level)]));
  const r = await runForm(() => saveDryingThresholds(values), values);
  if (r.failed) return { ok: false, ...r.failed };
  revalidatePath("/", "layout");
  return { ok: true, errors: [] };
}
export async function resetDryingThresholdsAction(): Promise<void> {
  clearDryingThresholds();
  revalidatePath("/", "layout");
}
