// The one finder of a spool's database id in an answer, shared by the MCP sweep (mcp-no-spool-id.test.ts) and the REST one: an agent
// names a spool by its CODE, and the id of the row never leaves the server. It looks at the KEYS of the answer, not at a value: an id
// that happens to equal some other number would hide from a value check.

const SPOOL_KEYS = new Set(["spool", "spools"]);

/**
 * Paths where a spool object carries an `id` key, or where any key says spool id. An object is a spool when it sits under a `spool` or
 * `spools` key, or when its `code` is a spool code. The profile inside a spool is not one (its id is public: it is an input).
 */
export function spoolIdLeaks(value: unknown, path = "$", asSpool = false): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => spoolIdLeaks(v, `${path}[${i}]`, asSpool));
  if (value === null || typeof value !== "object") return [];
  const obj = value as Record<string, unknown>;
  const isSpool = asSpool || (typeof obj.code === "string" && /^FC-/.test(obj.code));
  const found: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if ((isSpool && k === "id") || k === "spoolId" || k === "spool_id") found.push(`${path}.${k}`);
    found.push(...spoolIdLeaks(v, `${path}.${k}`, SPOOL_KEYS.has(k)));
  }
  return found;
}

/**
 * The exposed tools the sweeps (MCP and REST) do NOT call, each with the reason that no spool can be in its answer. A tool that is
 * neither called by a sweep nor named here fails that sweep's guard: a new exposed tool forces the decision "does it touch a spool?"
 * with a real call or with a written reason. (This guard was missing when two previews that show spools were exposed and nobody swept
 * them.) One list for both channels: the exposed set is the same, so are the calls.
 */
export const NO_SPOOL_IN_ANSWER: Readonly<Record<string, string>> = {
  describe: "the machine description of the tools: names and schemas, no stored row",
  profile_list: "lists material profiles; a profile row carries no spool",
  profile_field_values: "the distinct values of one profile field",
  purchase_suggestions: "suggests profiles and sellers for a new purchase, from profile and purchase text",
  costs_summary: "aggregate amounts",
  costs_spend: "aggregate amounts by period",
  costs_suppliers: "aggregate amounts by seller",
  equipment_get: "the printer and the dryer profile",
  profile_create: "answers with the new profile",
  profile_create_from_catalog: "answers with the new profile",
  profile_update: "answers with the profile",
  profile_note_add: "answers {added}",
  profile_source_add: "answers {added}",
  profile_print_profile_add: "answers the new print profile",
  profile_print_profile_update: "answers the print profile",
  equipment_printer_save: "answers the printer profile",
  equipment_dryer_save: "answers the dryer profile",
  equipment_dryer_add: "answers the new dryer: its id and its fields, no spool",
  equipment_dryer_update: "answers the dryer: its id and its fields, no spool",
  equipment_dryer_delete: "answers {deleted: true}; a missing dryer is not_found, no spool",
  equipment_drying_thresholds_save: "answers the four thresholds",
  settings_low_stock_save: "answers the stored value",
  settings_system_currency_save: "answers the stored value",
  settings_advanced_save: "answers the stored values",
  document_upload: "answers the document id of a profile",
  demo_load: "answers the counts of the demo data",
  backup_create: "answers the file name, the size, the time and the count of the copies",
  document_delete: "answers null; its refusal names a document and its profile",
  data_import: "answers the import report of profiles: counts, skipped rows, warnings; no stock",
  demo_remove: "answers the counts of the removed demo items; its refusal counts them too",
  profile_delete: "answers null; a profile with stock is refused with the COUNTS of spools and items, never their ids",
  profile_note_delete: "answers null; its refusal names the note and its profile",
  profile_source_delete: "answers null; its refusal names the source and its profile",
  profile_print_profile_delete: "answers null; its refusal names the print profile and its profile",
  equipment_printer_clear: "answers null; its refusal names the printer profile",
  equipment_dryer_clear: "answers null; its refusal names the default dryer profile",
  equipment_drying_thresholds_reset: "answers null; its refusal names the thresholds that are reset",
  location_tree: "answers storage places with the COUNTS of their spools",
  location_save: "answers the storage place",
  location_move: "answers the storage place and the count of the moved spools",
  location_delete: "answers {deleted}; its refusal names the path of the place",
};
