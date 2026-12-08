// A catalogue entry as the PRE-FILL of a new profile: a pure function, no I/O. The result uses the keys of the profile fields
// (`FIELDS`), carries only the values that are present and usable, and says which catalogue values were present but left out.
//
// The rules (the catalogue is data we do not control, so every rule errs on the side of "leave it empty"):
//  - a value outside the min / max of the profile field is left out, never an error (the field's own limits are read from FIELDS);
//  - a temperature comes ONLY from a `[min, max]` range, as a pair: a single value (`extruder_temp`, `bed_temp`) is not taken, and
//    a range that is reversed or has one end outside the limits is left out whole (half a range would state something the source
//    did not mean);
//  - an 8 digit hex is left out: two byte orders occur in the file (AARRGGBB and RRGGBBAA) and they cannot be told apart;
//    transparency is carried by `translucent`;
//  - `translucent` and `glow` are only ever set to "yes". The compiled file holds `false` for every entry that does not say
//    otherwise (the default of the source schema, 95% of the entries), so `false` is "not stated", not "no": prefilling "no"
//    would claim knowledge the file does not have;
//  - the colour name is NOT filled in: it is the end of the product name and cannot be taken out reliably;
//  - the density goes to the technical specifications (`specs`), not to a profile field.
//
// Nothing here is shown as HTML or followed as a link: the values are plain text and numbers (the form escapes them).
import { FIELD_BY_KEY, FINISH_KINDS, MULTI_COLOR_DIRECTIONS, PATTERNS, SPEC_PRESETS, type ProfileFieldKey } from "@/lib/fields";
import { familyFromMaterial } from "@/lib/normalize";
import { parseCountry, parseHexList } from "@/lib/profile-values";
import type { SpecInput } from "@/server/profiles";
import type { CatalogEntry } from "./validate";

/** Where the data comes from: the source row of a profile built from a catalogue entry (the `sources` columns). */
export const SOURCE_URL = "https://donkie.github.io/SpoolmanDB/";
export const SOURCE_TYPE = "secondary";

/** The spool material is free text on a profile; the app writes it in Hungarian ("Karton" in the demo data), so the two catalogue values do too. */
export const SPOOL_MATERIAL = { plastic: "Műanyag", cardboard: "Karton" } as const;

/** The density has to be a plausible one (g/cm3): the densest filament fillers stay far below this. */
export const DENSITY_MAX = 25;

export interface CatalogSource {
  sourceType: typeof SOURCE_TYPE;
  url: typeof SOURCE_URL;
  /** "SpoolmanDB: <manufacturer>, <name>" */
  title: string;
  /** When the catalogue list was fetched (ISO 8601), null when the time is not known or not a date. */
  retrievedAt: string | null;
  /** The profile fields this source stands behind (the keys of `values`, plus "density" when a density spec is given). */
  fields: string[];
}

export interface CatalogPrefill {
  /** The id of the entry in the catalogue file (the `?catalog=` parameter and the hidden field of the save form). */
  catalogId: string;
  /** The profile fields to pre-fill: only keys that have a value. Every value is a string, a number or `true`. */
  values: Partial<Record<ProfileFieldKey, string | number | true>>;
  /** Technical specification rows to pre-fill (the density). */
  specs: SpecInput[];
  source: CatalogSource;
  /** Catalogue keys that held a value which was NOT taken (outside the limits, reversed, ambiguous, malformed). */
  omitted: string[];
}

const trimmed = (s: string | null): string | null => {
  const t = s?.trim() ?? "";
  return t === "" ? null : t;
};

/** True when the number is inside the limits of the profile field (min, exclusive min and max as FIELDS says). */
function inLimits(key: ProfileFieldKey, n: number | null): n is number {
  if (n === null || !Number.isFinite(n)) return false;
  const f = FIELD_BY_KEY[key];
  if (f.min !== undefined && (f.exclusiveMin ? n <= f.min : n < f.min)) return false;
  if (f.max !== undefined && n > f.max) return false;
  return true;
}

const HEX6 = /^[0-9a-fA-F]{6}$/;
const asHex = (h: string): string => `#${h.toUpperCase()}`;

/** A `[min, max]` pair that is usable for a pair of profile fields, or null. */
function usableRange(range: [number, number] | null, minKey: ProfileFieldKey, maxKey: ProfileFieldKey): [number, number] | null {
  if (range === null) return null;
  const [lo, hi] = range;
  return inLimits(minKey, lo) && inLimits(maxKey, hi) && lo <= hi ? [lo, hi] : null;
}

const asIso = (ms: number | null): string | null => {
  if (ms === null) return null;
  const d = new Date(ms); // NaN, an infinity or a time beyond the date range gives an invalid date
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * The pre-fill for one validated catalogue entry. `fetchedAt` is when the list was fetched (milliseconds), for the source row.
 */
export function mapEntry(entry: CatalogEntry, fetchedAt: number | null = null): CatalogPrefill {
  const values: CatalogPrefill["values"] = {};
  const specs: SpecInput[] = [];
  const omitted: string[] = [];

  const manufacturer = trimmed(entry.manufacturer);
  const name = trimmed(entry.name);
  const material = trimmed(entry.material);
  if (manufacturer) values.manufacturer = manufacturer;
  if (name) values.productName = name;
  // an unknown or missing material is "Egyéb" (familyFromMaterial says so; the family is required on a profile)
  values.materialFamily = familyFromMaterial(material);
  if (material) values.materialNameRaw = material;

  // colours: a list wins (its first colour is the single one), else the single one. 8 digit values are left out.
  if (entry.color_hexes !== null) {
    const list = entry.color_hexes;
    if (list.every((h) => HEX6.test(h))) {
      const parsed = parseHexList(list.map(asHex).join(","));
      if (parsed.ok && parsed.value !== null) values.colorHexes = parsed.value;
      else omitted.push("color_hexes");
    } else omitted.push("color_hexes");
    if (HEX6.test(list[0])) values.colorHex = asHex(list[0]);
    else omitted.push("color_hexes");
  } else if (entry.color_hex !== null) {
    if (HEX6.test(entry.color_hex)) values.colorHex = asHex(entry.color_hex);
    else omitted.push("color_hex");
  }
  if (entry.multi_color_direction !== null && (MULTI_COLOR_DIRECTIONS as readonly string[]).includes(entry.multi_color_direction))
    values.multiColorDirection = entry.multi_color_direction;

  for (const [key, raw, field] of [
    ["diameter", entry.diameter, "diameterMm"],
    ["weight", entry.weight, "netWeightG"],
    ["spool_weight", entry.spool_weight, "spoolEmptyWeightG"],
    ["transmission_distance", entry.transmission_distance, "transmissionDistanceMm"],
  ] as const) {
    if (raw === null) continue;
    if (inLimits(field, raw)) values[field] = raw;
    else omitted.push(key);
  }

  if (entry.spool_type !== null) values.spoolMaterial = SPOOL_MATERIAL[entry.spool_type];

  const nozzle = usableRange(entry.extruder_temp_range, "nozzleTempMinC", "nozzleTempMaxC");
  if (nozzle) [values.nozzleTempMinC, values.nozzleTempMaxC] = nozzle;
  else if (entry.extruder_temp_range !== null) omitted.push("extruder_temp_range");
  const bed = usableRange(entry.bed_temp_range, "bedTempMinC", "bedTempMaxC");
  if (bed) [values.bedTempMinC, values.bedTempMaxC] = bed;
  else if (entry.bed_temp_range !== null) omitted.push("bed_temp_range");

  if (entry.finish !== null && (FINISH_KINDS as readonly string[]).includes(entry.finish)) values.finishKind = entry.finish;
  if (entry.pattern !== null && (PATTERNS as readonly string[]).includes(entry.pattern)) values.pattern = entry.pattern;
  if (entry.translucent === true) values.translucent = true;
  if (entry.glow === true) values.glow = true;

  const country = trimmed(entry.country_of_origin);
  if (country !== null) {
    const c = parseCountry(country);
    if (c.ok && c.value !== null) values.countryOfOrigin = c.value;
    else omitted.push("country_of_origin");
  }

  if (entry.density !== null) {
    if (entry.density > 0 && entry.density <= DENSITY_MAX) {
      const preset = SPEC_PRESETS.find((p) => p.key === "density")!;
      specs.push({ key: preset.key, label: preset.label, value: entry.density, unit: preset.unit, origin: "secondary" });
    } else omitted.push("density");
  }

  const who = [manufacturer, name].filter(Boolean).join(", ");
  return {
    catalogId: entry.id,
    values,
    specs,
    source: {
      sourceType: SOURCE_TYPE,
      url: SOURCE_URL,
      title: who ? `SpoolmanDB: ${who}` : "SpoolmanDB",
      retrievedAt: asIso(fetchedAt),
      fields: [...Object.keys(values), ...(specs.length ? ["density"] : [])],
    },
    omitted: [...new Set(omitted)],
  };
}
