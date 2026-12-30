"use server";

// Reference slice: see docs/reference-slice.md

import { revalidatePath } from "next/cache";
import { HYGROSCOPIC_LEVELS } from "@/lib/drying";
import { AppError } from "@/i18n/errors";
import { DRYER_FIELDS, PRINTER_FIELDS, type EquipFieldDef, type Equipment } from "@/lib/equipment";
import type { DryFormState, FormState } from "@/lib/form-state";
import { getT } from "@/i18n/server";
import { runForm, stringEntries } from "@/server/action";
import { formPositiveInt, formString } from "@/server/form-data";
import { addDryer, clearDryer, clearPrinter, deleteDryer, getEquipment, saveDryer, savePrinter, updateDryer } from "@/server/equipment";
import { clearDryingThresholds, saveDryingThresholds } from "@/server/drying-settings";
import { placeDryers } from "@/server/dryer-view";
import { locationTree } from "@/server/locations";
import { dryAtPlaceFromForm } from "@/server/stock/dry-at-place";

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

// The dryer list: every dryer other than the default one has a card of its own, with its id in a hidden field. The submit button
// "Legyen alapértelmezett" sends setDefault=yes with the same fields; a plain save leaves the default as it is.
export async function addDryerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return save(fd, DRYER_FIELDS, addDryer);
}
export async function updateDryerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = Number(formString(fd, "id"));
  const makeDefault = formString(fd, "setDefault") === "yes";
  return save(fd, DRYER_FIELDS, (v) => updateDryer(id, makeDefault ? { ...v, default: true } : v));
}
// A dryer that is already gone (a second tab, a double click) is not an error here: the page is revalidated and shows the list as it is.
export async function deleteDryerAction(fd: FormData): Promise<void> {
  try {
    deleteDryer(Number(formString(fd, "id")));
  } catch (e) {
    if (!(e instanceof AppError && e.key === "equipment.error.dryerNotFound")) throw e;
  }
  revalidatePath("/", "layout");
}

/**
 * The drying started from a place on the equipment page: the ticked spools come as repeated "code" fields. All or nothing.
 */
export async function dryAtPlaceAction(_prev: DryFormState, fd: FormData): Promise<DryFormState> {
  const { t } = await getT();
  const codes = fd.getAll("code").map(String);
  const r = await runForm(
    () =>
      dryAtPlaceFromForm(formPositiveInt(fd, "placeId"), codes, {
        type: "dry",
        at: formString(fd, "at"),
        dryTempC: formString(fd, "dryTempC"),
        dryHours: formString(fd, "dryHours"),
        note: formString(fd, "note"),
        remainingG: null,
        usedG: null,
        newStatus: null,
      }),
    stringEntries(fd),
  );
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  // the answer spells out what was recorded, with the dryer of the place (its own or one above it)
  const dryer = placeDryers(locationTree()).get(formPositiveInt(fd, "placeId"));
  const done = t("dryFrom.done", {
    date: formString(fd, "at"),
    count: r.value.length,
    temp: formString(fd, "dryTempC").trim(),
    hours: formString(fd, "dryHours").trim(),
    dryer: dryer?.name ?? t("equipment.dryer.unnamed"),
  });
  return { errors: [], done };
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
