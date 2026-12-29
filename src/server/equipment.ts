// Reference slice: see docs/reference-slice.md

import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { tk } from "@/i18n/core";
import { AppError, appMsg } from "@/i18n/errors";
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
/** A dryer as the list shows it: the stored fields, its id, and whether it is the default one (the active row). */
export type DryerEntry = DryerProfile & { id: number; isDefault: boolean };
/** A dryer write: the fields as DryerInput; `default: true` makes this dryer the default one. */
export type DryerPatch = DryerInput & { default?: true };

const isBlank = (v: object) => Object.values(v).every((x) => x === null);
/** Runs in the given transaction, or opens one when the db is not a transaction already (the store.ts pattern). */
const inTx = <R>(db: DBX, run: (tx: DBX) => R): R => ("rollback" in db ? run(db) : db.transaction((tx) => run(tx)));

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
  assertNameFree(v.name, cur?.id ?? null, db);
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

/** The name key of the uniqueness rule: trimmed, case-insensitive in Hungarian. A missing name has no key and clashes with nothing. */
export const dryerNameKey = (name: string | null) => (name === null ? null : name.trim().toLocaleLowerCase("hu"));

/** Throws when another dryer already has this name; `exceptId` is the row being written, which does not clash with itself. */
function assertNameFree(name: string | null, exceptId: number | null, db: DBX): void {
  const key = dryerNameKey(name);
  if (key === null) return;
  const clash = db
    .select({ id: schema.dryerProfiles.id, name: schema.dryerProfiles.name })
    .from(schema.dryerProfiles)
    .all()
    .some((r) => r.id !== exceptId && dryerNameKey(r.name) === key);
  if (clash) throw new AppError("equipment.error.dryerNameTaken");
}

/** The dryer with this id as the list shows it; the not-found error when there is none. */
function entryOf(id: number, db: DBX): DryerEntry {
  const r = db.select().from(schema.dryerProfiles).where(eq(schema.dryerProfiles.id, id)).get();
  if (!r) throw new AppError("equipment.error.dryerNotFound");
  return { id: r.id, isDefault: r.active, ...complete<DryerProfile>(r, DRYER_FIELDS) };
}

/** Every dryer, by id. The default one is the active row. */
export function listDryers(db: DBX = getDb()): DryerEntry[] {
  return db
    .select()
    .from(schema.dryerProfiles)
    .orderBy(asc(schema.dryerProfiles.id))
    .all()
    .map((r) => ({ id: r.id, isDefault: r.active, ...complete<DryerProfile>(r, DRYER_FIELDS) }));
}

/** Makes one row the only active one (the default), in the given transaction. */
function makeActive(id: number, db: DBX): void {
  db.update(schema.dryerProfiles).set({ active: false }).run();
  db.update(schema.dryerProfiles).set({ active: true }).where(eq(schema.dryerProfiles.id, id)).run();
}

/** After the default is removed, the lowest-id remaining dryer becomes the default; nothing happens when none is left. */
function promoteLowest(db: DBX): void {
  const next = db.select({ id: schema.dryerProfiles.id }).from(schema.dryerProfiles).orderBy(asc(schema.dryerProfiles.id)).get();
  if (next) db.update(schema.dryerProfiles).set({ active: true }).where(eq(schema.dryerProfiles.id, next.id)).run();
}

/**
 * Adds a dryer. The name is required and unique among the dryers. The first dryer added is the default one; later ones are not.
 */
export function addDryer(input: DryerInput, db: DBX = getDb()): DryerEntry {
  const v = dryerInput.parse(input);
  if (v.name === null)
    throw new z.ZodError([
      {
        code: "custom",
        path: ["name"],
        message: appMsg("validation.required", { field: tk(equipmentLabelKey("dryer", "name")) }),
        input: null,
      },
    ]);
  return inTx(db, (tx) => {
    assertNameFree(v.name, null, tx);
    const any = tx.select({ id: schema.dryerProfiles.id }).from(schema.dryerProfiles).get();
    const id = tx
      .insert(schema.dryerProfiles)
      .values({ ...v, active: !any })
      .returning({ id: schema.dryerProfiles.id })
      .get().id;
    audit("equipment", id, "dryer-add", storedT(tx)("audit.equipment.dryerAdd"), tx);
    return entryOf(id, tx);
  });
}

/**
 * A partial write of one dryer, with the same rules as patchDryer: a field not given keeps its value, null empties it, and a write
 * that would leave every field empty is refused. `default: true` makes this dryer the default one (every other one is cleared).
 */
export function updateDryer(id: number, patch: DryerPatch, db: DBX = getDb()): DryerEntry {
  const { default: makeDefault, ...fields } = patch;
  return inTx(db, (tx) => {
    const row = tx.select().from(schema.dryerProfiles).where(eq(schema.dryerProfiles.id, id)).get();
    if (!row) throw new AppError("equipment.error.dryerNotFound");
    const merged = dryerInput.parse({ ...complete<DryerProfile>(row, DRYER_FIELDS), ...givenOnly(fields) });
    if (isBlank(merged)) throw emptyRefusal();
    assertNameFree(merged.name, id, tx);
    tx.update(schema.dryerProfiles)
      .set({ ...merged, updatedAt: new Date().toISOString() })
      .where(eq(schema.dryerProfiles.id, id))
      .run();
    if (makeDefault) makeActive(id, tx);
    audit("equipment", id, "dryer-update", storedT(tx)("audit.equipment.dryerUpdate"), tx);
    return entryOf(id, tx);
  });
}

/**
 * Removes one dryer. When it was the default one, the lowest-id remaining dryer becomes the default, in the same transaction.
 * The places bound to it stay, without a dryer (the foreign key does that); the answer says how many there were.
 */
export function deleteDryer(id: number, db: DBX = getDb()): { deleted: true; unlinkedLocations: number } {
  const unlinkedLocations = inTx(db, (tx) => {
    const row = tx
      .select({ id: schema.dryerProfiles.id, active: schema.dryerProfiles.active })
      .from(schema.dryerProfiles)
      .where(eq(schema.dryerProfiles.id, id))
      .get();
    if (!row) throw new AppError("equipment.error.dryerNotFound");
    // counted before the delete empties the column
    const bound = tx.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.dryerProfileId, id)).all();
    tx.delete(schema.dryerProfiles).where(eq(schema.dryerProfiles.id, id)).run();
    if (row.active) promoteLowest(tx);
    audit("equipment", id, "dryer-delete", storedT(tx)("audit.equipment.dryerDelete"), tx);
    return bound.length;
  });
  return { deleted: true, unlinkedLocations };
}

/** The fields that are given (not undefined): the rest of a partial write keeps its stored value. */
const givenOnly = (patch: object) => Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
/** A write that would leave every field empty is refused: removing a profile is the clear capability's job, not a side effect. */
const emptyRefusal = () => new z.ZodError([{ code: "custom", path: [], message: appMsg("equipment.error.allEmpty"), input: null }]);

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
/**
 * Removes the default dryer and logs it; nothing is logged when there was none. The lowest-id remaining dryer becomes the default.
 */
export function clearDryer(db: DBX = getDb()): void {
  inTx(db, (tx) => {
    const cur = tx.select({ id: schema.dryerProfiles.id }).from(schema.dryerProfiles).where(eq(schema.dryerProfiles.active, true)).get();
    tx.delete(schema.dryerProfiles).where(eq(schema.dryerProfiles.active, true)).run();
    if (!cur) return;
    promoteLowest(tx);
    audit("equipment", cur.id, "dryer-clear", storedT(tx)("audit.equipment.dryerClear"), tx);
  });
}
