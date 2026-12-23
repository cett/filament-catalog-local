import { z } from "zod";
import { AppError } from "@/i18n/errors";
import { FIELDS, FIELD_BY_SNAKE, ORIGINS, camelToSnake, type FieldDef, type Origin } from "@/lib/fields";
import { todayIso } from "@/lib/format";
import { createProfileFromCatalog } from "../catalogdb/save";
import {
  addNote,
  addSource,
  createProfile,
  deleteNote,
  deletePrintProfile,
  deleteProfile,
  deleteSource,
  patchPrintProfile,
  patchProfile,
  savePrintProfile,
  specInputSchema,
  type ProfileValues,
  type ProvenanceMap,
  type SpecInput,
} from "../profiles";
import { defineCapability } from "./types";

// The material profile and what hangs off it: notes, sources and print profiles. Field names are snake_case (the form's
// camelCase keys through `camelToSnake`); each entry maps them back and the domain function does the checking, so a bad value
// comes back as the same error the form gives.
//
// WRITE RULE (an agent-facing writer): a field that is NOT in the call never changes. The update entries are field-partial, a
// value is cleared only by an explicit null, and a required field cannot be cleared. Only the create entries read a missing field
// as an empty one (there is nothing stored yet).

/** What a field accepts on the wire: a number is a number, a yes/no a boolean; the text kinds stay text, in the form's own notation. */
function wireType(f: FieldDef): z.ZodType {
  switch (f.type) {
    case "number": {
      let n = z.number().finite();
      if (f.min !== undefined) n = f.exclusiveMin ? n.gt(f.min) : n.min(f.min);
      if (f.max !== undefined) n = n.max(f.max);
      return f.unit ? n.describe(`in ${f.unit}`) : n;
    }
    case "tristate":
      return z.boolean();
    case "select":
      return z.enum(f.options as [string, ...string[]]);
    case "textarea":
      return z.string().max(20000);
    case "color":
      return z.string().max(20).describe("a hex colour, #RGB or #RRGGBB");
    case "url":
      return z.string().max(2000).describe("an http(s) address");
    case "hexlist":
    case "tags":
    case "eans":
    case "country":
      return z.string().max(2000).describe("a comma separated list, as the form takes it");
    default:
      return z.string().max(500);
  }
}

const snakeOf = (key: string) => camelToSnake(key);

/** The fields of a CREATE: a required one is required, the rest optional (a missing one is empty) and null is the same as missing. */
const createFieldShape: Record<string, z.ZodType> = Object.fromEntries(
  FIELDS.map((f) => [snakeOf(f.key), f.required ? wireType(f) : wireType(f).nullable().optional()]),
);

/** The fields of an UPDATE: every one optional (a missing one is left alone), null clears a field that may be empty. */
const updateFieldShape: Record<string, z.ZodType> = Object.fromEntries(
  FIELDS.map((f) => [snakeOf(f.key), f.required ? wireType(f).optional() : wireType(f).nullable().optional()]),
);

const originEnum = z.enum(ORIGINS);
/** Where each value comes from, by field. An update can clear an origin with null; a create has none to clear. */
const createOrigins = z.strictObject(Object.fromEntries(FIELDS.map((f) => [snakeOf(f.key), originEnum.optional()])));
const updateOrigins = z.strictObject(Object.fromEntries(FIELDS.map((f) => [snakeOf(f.key), originEnum.nullable().optional()])));

const specs = z
  .array(
    z.strictObject({
      key: z.string().max(80),
      label: z.string().max(120),
      value: z.union([z.string().max(500), z.number().finite()]),
      unit: z.string().max(40).nullable().optional(),
      test_method: z.string().max(120).nullable().optional(),
      origin: originEnum.nullable().optional(),
    }),
  )
  .max(80);

/** The technical-data rows, as the form's own row rules read them; a bad row is the form's single message. */
function specsOf(rows: z.output<typeof specs> | undefined): SpecInput[] | undefined {
  if (!rows) return undefined;
  const r = z
    .array(specInputSchema)
    .max(80)
    .safeParse(rows.map(({ test_method, ...rest }) => ({ ...rest, testMethod: test_method })));
  if (!r.success) throw new AppError("profile.error.invalidSpecs");
  return r.data;
}

/** The named fields of a call, in the domain's names; a field that is not in the call is not in the result. */
function valuesOf(a: Record<string, unknown>): ProfileValues {
  const out: ProfileValues = {};
  for (const f of FIELDS) {
    const v = a[snakeOf(f.key)];
    if (v !== undefined) out[f.key] = v as ProfileValues[typeof f.key];
  }
  return out;
}

const originsOf = (o: Record<string, unknown> | undefined): Record<string, Origin | null> => {
  const out: Record<string, Origin | null> = {};
  for (const [snake, v] of Object.entries(o ?? {})) if (v !== undefined) out[FIELD_BY_SNAKE[snake]!.key] = v as Origin | null;
  return out;
};

/** A create has no stored value to clear: only the origins that are given, as the form's map. */
const provenanceOf = (o: Record<string, unknown> | undefined): ProvenanceMap =>
  Object.fromEntries(Object.entries(originsOf(o)).flatMap(([k, v]) => (v ? [[k, { origin: v }]] : [])));

const profileId = z.number().int().positive();

const sourceFields = {
  url: z.string().max(2000).nullable().optional().describe("an http(s) address"),
  title: z.string().min(1).max(300),
  source_type: z.enum(["manufacturer", "seller", "secondary", "email", "own"]),
  retrieved_at: z.string().max(40).nullable().optional().describe("a date, YYYY-MM-DD"),
  excerpt: z.string().max(600).nullable().optional(),
  fields: z.array(z.string().max(80)).max(100).optional().describe("the profile fields the source stands behind"),
};

/**
 * The slicer settings as `key: value` rows (a free map would be an open object, and every object of an input is closed). On a
 * create every row has a value; on an update a row with `value: null` removes that key.
 */
const settingRow = z.strictObject({ key: z.string().min(1).max(80), value: z.union([z.string().max(300), z.number().finite()]) });
const settingPatchRow = z.strictObject({
  key: z.string().min(1).max(80),
  value: z.union([z.string().max(300), z.number().finite(), z.null()]),
});
const uniqueKeys = (rows: { key: string }[]) => new Set(rows.map((r) => r.key.trim())).size === rows.length;
const settingRows = z.array(settingRow).max(100).refine(uniqueKeys, "each setting key can be given once");
const settingPatchRows = z.array(settingPatchRow).max(100).refine(uniqueKeys, "each setting key can be given once");
const settingsOf = <V extends string | number | null>(rows: { key: string; value: V }[]): Record<string, V> =>
  Object.fromEntries(rows.map((r) => [r.key, r.value]));

const printProfileFields = {
  slicer: z.string().max(120).nullable().optional(),
  printer: z.string().max(160).nullable().optional(),
  nozzle_diameter_mm: z.number().finite().min(0.1).max(2).nullable().optional(),
  nozzle_material: z.string().max(120).nullable().optional(),
  version: z.string().max(60).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  origin: originEnum.optional().describe("where the settings come from; own when left out on a create"),
};

const printProfileOf = (a: {
  slicer?: string | null;
  printer?: string | null;
  nozzle_diameter_mm?: number | null;
  nozzle_material?: string | null;
  version?: string | null;
  notes?: string | null;
  origin?: Origin;
}) => ({
  slicer: a.slicer,
  printer: a.printer,
  nozzleDiameterMm: a.nozzle_diameter_mm,
  nozzleMaterial: a.nozzle_material,
  version: a.version,
  notes: a.notes,
  origin: a.origin,
});

const catalogId = z
  .string()
  .regex(/^[\x21-\x7e]{1,200}$/, "a catalogue entry id: printable characters, no spaces, at most 200")
  .describe("the id of the catalogue entry the values were taken from");

export const profileCapabilities = [
  defineCapability({
    name: "profile_create",
    description:
      "Create a material profile by hand. Manufacturer, product name and material family are required; a field left out is empty. Returns the new profile id.",
    kind: "write",
    actions: ["saveProfileAction"],
    clientRef: true,
    input: z.object({ ...createFieldShape, origins: createOrigins.optional(), specs: specs.optional() }),
    run: (a) => ({ id: createProfile(valuesOf(a), provenanceOf(a.origins), { specs: specsOf(a.specs) }) }),
  }),
  defineCapability({
    name: "profile_create_from_catalog",
    description:
      "Create a material profile from values taken from the filament catalogue. Same fields as profile_create, plus the catalogue entry id; refuses an entry the app already has and records the catalogue as a source. Returns the new profile id.",
    kind: "write",
    actions: ["saveProfileAction"],
    clientRef: true,
    input: z.object({
      ...createFieldShape,
      origins: createOrigins.optional(),
      specs: specs.optional(),
      catalog_id: catalogId,
      catalog_title: z.string().max(300).optional().describe("the source title, for example the catalogue entry name"),
      catalog_retrieved_at: z.string().max(40).optional().describe("when the catalogue list was fetched, ISO 8601"),
    }),
    run: (a) => ({
      id: createProfileFromCatalog(valuesOf(a), provenanceOf(a.origins), specsOf(a.specs) ?? [], {
        catalogId: a.catalog_id,
        title: (a.catalog_title ?? "").trim(),
        retrievedAt: (a.catalog_retrieved_at ?? "").trim(),
      }),
    }),
  }),
  defineCapability({
    name: "profile_update",
    description:
      "Change fields of a material profile. Only the fields in the call change: every other field and its origin stay as stored. A field is emptied by sending null (a required field cannot be emptied). specs, when given, replaces the technical-data list.",
    kind: "write",
    actions: ["saveProfileAction"],
    idempotent: true,
    input: z.object({ profile_id: profileId, ...updateFieldShape, origins: updateOrigins.optional(), specs: specs.optional() }),
    run: (a) => {
      patchProfile(a.profile_id, valuesOf(a), originsOf(a.origins), { specs: specsOf(a.specs) });
      return { id: a.profile_id };
    },
  }),
  defineCapability({
    name: "profile_delete",
    description:
      "Delete a material profile with its notes, sources and print profiles. A profile that still has spools or purchase items cannot be deleted.",
    kind: "destructive",
    actions: ["deleteProfileAction"],
    input: z.object({ profile_id: profileId }),
    confirmText: (a) => `Deletes material profile ${a.profile_id} with its notes, sources and print profiles.`,
    run: (a) => {
      const r = deleteProfile(a.profile_id);
      if (!r.ok) throw r.error ?? new AppError("profile.error.notDeletable");
      return { deleted: true };
    },
  }),
  defineCapability({
    name: "profile_note_add",
    description: "Add a note to a material profile. The date defaults to today.",
    kind: "write",
    actions: ["addNoteAction"],
    clientRef: true,
    input: z.object({
      profile_id: profileId,
      body: z.string().max(10000),
      noted_at: z.string().max(40).optional().describe("a date, YYYY-MM-DD; today when left out"),
    }),
    run: (a) => {
      addNote(a.profile_id, { body: a.body, notedAt: a.noted_at || todayIso() });
      return { added: true };
    },
  }),
  defineCapability({
    name: "profile_note_delete",
    description: "Delete a note of a material profile. This cannot be undone.",
    kind: "destructive",
    actions: ["deleteNoteAction"],
    input: z.object({ profile_id: profileId, note_id: z.number().int().positive() }),
    confirmText: (a) => `Deletes note ${a.note_id} of material profile ${a.profile_id}.`,
    run: (a) => {
      if (!deleteNote(a.profile_id, a.note_id)) throw new AppError("profile.error.noteNotFound");
      return { deleted: true };
    },
  }),
  defineCapability({
    name: "profile_source_add",
    description: "Record a source for a material profile (a page, a datasheet, a seller listing). Returns the new source id.",
    kind: "write",
    actions: ["addSourceAction"],
    clientRef: true,
    input: z.object({ profile_id: profileId, ...sourceFields }),
    run: (a) => ({
      id: addSource(a.profile_id, {
        url: a.url,
        title: a.title,
        sourceType: a.source_type,
        retrievedAt: a.retrieved_at,
        excerpt: a.excerpt,
        fields: (a.fields ?? []).map((s) => s.trim()).filter(Boolean),
      }),
    }),
  }),
  defineCapability({
    name: "profile_source_delete",
    description: "Delete a source of a material profile. This cannot be undone.",
    kind: "destructive",
    actions: ["deleteSourceAction"],
    input: z.object({ profile_id: profileId, source_id: z.number().int().positive() }),
    confirmText: (a) => `Deletes source ${a.source_id} of material profile ${a.profile_id}.`,
    run: (a) => {
      if (!deleteSource(a.profile_id, a.source_id)) throw new AppError("profile.error.sourceNotFound");
      return { deleted: true };
    },
  }),
  defineCapability({
    name: "profile_print_profile_add",
    description: "Add a slicer print profile to a material profile. Only the name is required. Returns the new print profile id.",
    kind: "write",
    actions: ["savePrintProfileAction"],
    clientRef: true,
    input: z.object({
      profile_id: profileId,
      name: z.string().min(1).max(160),
      ...printProfileFields,
      settings: settingRows.optional().describe("the slicer settings, one row per key"),
    }),
    run: (a) => ({
      id: savePrintProfile(a.profile_id, { name: a.name, ...printProfileOf(a), settings: a.settings ? settingsOf(a.settings) : undefined }),
    }),
  }),
  defineCapability({
    name: "profile_print_profile_update",
    description:
      "Change fields of a slicer print profile. Only the fields in the call change; send null to empty a field (the name cannot be emptied). " +
      "settings are merged key by key: the keys given are written, the other keys stay, and a row with value null removes its key.",
    kind: "write",
    actions: ["savePrintProfileAction"],
    idempotent: true,
    input: z.object({
      profile_id: profileId,
      print_profile_id: z.number().int().positive(),
      name: z.string().min(1).max(160).optional(),
      ...printProfileFields,
      settings: settingPatchRows.optional().describe("settings to merge, one row per key; value null removes the key"),
    }),
    run: (a) => {
      patchPrintProfile(a.profile_id, a.print_profile_id, {
        name: a.name,
        ...printProfileOf(a),
        settings: a.settings ? settingsOf(a.settings) : undefined,
      });
      return { id: a.print_profile_id };
    },
  }),
  defineCapability({
    name: "profile_print_profile_delete",
    description: "Delete a slicer print profile of a material profile. This cannot be undone.",
    kind: "destructive",
    actions: ["deletePrintProfileAction"],
    input: z.object({ profile_id: profileId, print_profile_id: z.number().int().positive() }),
    confirmText: (a) => `Deletes print profile ${a.print_profile_id} of material profile ${a.profile_id}.`,
    run: (a) => {
      if (!deletePrintProfile(a.profile_id, a.print_profile_id)) throw new AppError("profile.error.printProfileNotFound");
      return { deleted: true };
    },
  }),
];
