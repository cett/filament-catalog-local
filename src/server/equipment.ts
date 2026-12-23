// Reference slice: see docs/reference-slice.md

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { tk } from "@/i18n/core";
import { appMsg } from "@/i18n/errors";
import { emptyToNull, optionalDecimal } from "@/lib/parse";
import { audit } from "./audit";
import { storedT } from "./settings";
import {
  DRYER_FIELDS,
  PRINTER_FIELDS,
  equipmentLabelKey,
  type DryerProfile,
  type EquipFieldDef,
  type Equipment,
  type EquipmentKind,
  type PrinterProfile,
} from "@/lib/equipment";

// Felszerelés-profil: egyetlen AKTÍV nyomtató és szárító (a táblák több sorra is bővíthetők).
// Minden mező elhagyható (NULL = ismeretlen); a teljesen üres mentés törli a profilt.

function fieldSchema(kind: EquipmentKind, f: EquipFieldDef): z.ZodType {
  const field = tk(equipmentLabelKey(kind, f.key));
  if (f.type === "text") return z.preprocess(emptyToNull, z.string().trim().max(120).nullable());
  if (f.type === "tristate")
    return z.preprocess(
      (v) => (v === "yes" || v === "true" ? true : v === "no" || v === "false" ? false : emptyToNull(v)),
      z.boolean({ error: appMsg("validation.invalidValue", { field }) }).nullable(),
    );
  let n = z.number({ error: appMsg("validation.number", { field }) }).finite();
  if (f.type === "int") n = n.int(appMsg("validation.integer", { field }));
  if (f.min !== undefined) n = n.min(f.min, appMsg("validation.min", { field, min: f.min }));
  if (f.max !== undefined) n = n.max(f.max, appMsg("validation.max", { field, max: f.max }));
  return z.preprocess(optionalDecimal, n.nullable());
}
const shape = (kind: EquipmentKind, fields: readonly EquipFieldDef[]) =>
  Object.fromEntries(fields.map((f) => [f.key, fieldSchema(kind, f).optional()]));
const complete = <T>(raw: Record<string, unknown>, fields: readonly EquipFieldDef[]) =>
  Object.fromEntries(fields.map((f) => [f.key, raw[f.key] ?? null])) as T;

export const printerInput = z.object(shape("printer", PRINTER_FIELDS)).transform((raw): PrinterProfile => {
  const v = complete<PrinterProfile>(raw, PRINTER_FIELDS);
  // következetesség: fűtött kamra nélkül nincs max. kamrahőfok; megadott kamrahőfok fűtött kamrát jelent; a fűtött kamra zárt
  if (v.heatedChamber === false) v.maxChamberC = null;
  else if (v.maxChamberC !== null) v.heatedChamber = true;
  if (v.heatedChamber === true) v.enclosed = true;
  return v;
});

export const dryerInput = z
  .object(shape("dryer", DRYER_FIELDS))
  .transform((raw) => complete<DryerProfile>(raw, DRYER_FIELDS))
  .refine((v) => v.minC === null || v.maxC === null || v.minC <= v.maxC, { message: appMsg("equipment.error.dryerRange"), path: ["maxC"] });

export type PrinterInput = Partial<Record<keyof PrinterProfile, unknown>>;
export type DryerInput = Partial<Record<keyof DryerProfile, unknown>>;

const isBlank = (v: object) => Object.values(v).every((x) => x === null);

/** Az aktív nyomtató és szárító; null, ha nincs megadva. */
export function getEquipment(db: DBX = getDb()): Equipment {
  const p = db.select().from(schema.printerProfiles).where(eq(schema.printerProfiles.active, true)).get();
  const d = db.select().from(schema.dryerProfiles).where(eq(schema.dryerProfiles.active, true)).get();
  return { printer: p ? complete<PrinterProfile>(p, PRINTER_FIELDS) : null, dryer: d ? complete<DryerProfile>(d, DRYER_FIELDS) : null };
}

/** Nyomtató mentése (felülírja az aktívat). ZodError-t dob érvénytelen adatra; a teljesen üres adat törli a profilt. */
export function savePrinter(input: PrinterInput, db: DBX = getDb()): PrinterProfile | null {
  const v = printerInput.parse(input);
  const T = schema.printerProfiles;
  if (isBlank(v)) {
    clearPrinter(db);
    return null;
  }
  const cur = db.select({ id: T.id }).from(T).where(eq(T.active, true)).get();
  let id: number;
  if (cur) {
    id = cur.id;
    db.update(T)
      .set({ ...v, updatedAt: new Date().toISOString() })
      .where(eq(T.id, cur.id))
      .run();
  } else {
    id = db
      .insert(T)
      .values({ ...v, active: true })
      .returning({ id: T.id })
      .get().id;
  }
  audit("equipment", id, "printer-save", storedT(db)("audit.equipment.printerSave"), db);
  return v;
}

/** Szárító mentése (felülírja az aktívat). ZodError-t dob érvénytelen adatra; a teljesen üres adat törli a profilt. */
export function saveDryer(input: DryerInput, db: DBX = getDb()): DryerProfile | null {
  const v = dryerInput.parse(input);
  const T = schema.dryerProfiles;
  if (isBlank(v)) {
    clearDryer(db);
    return null;
  }
  const cur = db.select({ id: T.id }).from(T).where(eq(T.active, true)).get();
  let id: number;
  if (cur) {
    id = cur.id;
    db.update(T)
      .set({ ...v, updatedAt: new Date().toISOString() })
      .where(eq(T.id, cur.id))
      .run();
  } else {
    id = db
      .insert(T)
      .values({ ...v, active: true })
      .returning({ id: T.id })
      .get().id;
  }
  audit("equipment", id, "dryer-save", storedT(db)("audit.equipment.dryerSave"), db);
  return v;
}

/** The fields that are given (not undefined): the rest of a partial write keeps its stored value. */
const givenOnly = (patch: object) => Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
/** A write that would leave every field empty is refused: removing a profile is the clear capability's job, not a side effect. */
const emptyRefusal = () =>
  new z.ZodError([
    { code: "custom", path: [], message: "Every field would be empty: use the clear capability to remove the profile.", input: null },
  ]);

/**
 * A partial write of the printer profile, for the capability layer. A field that is not given (undefined) keeps its stored value;
 * a field given as null is emptied; a refused value stores nothing. A write that would leave every field empty throws a ZodError.
 * The form's save (savePrinter) is unchanged: it always gets every field.
 */
export function patchPrinter(patch: PrinterInput, db: DBX = getDb()): PrinterProfile | null {
  const merged = printerInput.parse({ ...(getEquipment(db).printer ?? {}), ...givenOnly(patch) });
  if (isBlank(merged)) throw emptyRefusal();
  return savePrinter(merged, db);
}

/** The partial write of the dryer profile: the same rules as patchPrinter. */
export function patchDryer(patch: DryerInput, db: DBX = getDb()): DryerProfile | null {
  const merged = dryerInput.parse({ ...(getEquipment(db).dryer ?? {}), ...givenOnly(patch) });
  if (isBlank(merged)) throw emptyRefusal();
  return saveDryer(merged, db);
}

/** Removes the active printer profile and logs it; nothing is logged when there was none. */
export function clearPrinter(db: DBX = getDb()): void {
  const cur = db
    .select({ id: schema.printerProfiles.id })
    .from(schema.printerProfiles)
    .where(eq(schema.printerProfiles.active, true))
    .get();
  db.delete(schema.printerProfiles).where(eq(schema.printerProfiles.active, true)).run();
  if (cur) audit("equipment", cur.id, "printer-clear", storedT(db)("audit.equipment.printerClear"), db);
}
/** Removes the active dryer profile and logs it; nothing is logged when there was none. */
export function clearDryer(db: DBX = getDb()): void {
  const cur = db.select({ id: schema.dryerProfiles.id }).from(schema.dryerProfiles).where(eq(schema.dryerProfiles.active, true)).get();
  db.delete(schema.dryerProfiles).where(eq(schema.dryerProfiles.active, true)).run();
  if (cur) audit("equipment", cur.id, "dryer-clear", storedT(db)("audit.equipment.dryerClear"), db);
}
