// Validation of the downloaded SpoolmanDB catalogue. The file comes from the internet, so nothing in it is trusted:
// every entry is checked on its own, an invalid entry is dropped (only the COUNT is reported, never the content),
// and the whole file is rejected when it is not a list, is too large, is empty or mostly broken.
//
// Rules of the entry shape (the "translated" file https://donkie.github.io/SpoolmanDB/filaments.json, measured on a sample of the file
// 22 keys in every entry, a missing value is `null`):
//  - `null` (or a missing key) is accepted for every field except `id`;
//  - a WRONG TYPE or an over-long / control-character string drops the entry;
//  - a NUMBER only has to be a finite number here: the range of OUR fields (diameter 1-3.5 ...) is applied by the
//    mapper, which omits just that field. An out-of-range value is a data quirk, not a reason to lose the entry;
//  - an unknown value of an enum-like field (spool type, finish, direction, pattern) becomes `null`: a new value in
//    the upstream schema must not make every entry using it vanish;
//  - colours are 6 or 8 hex digits WITHOUT a leading `#` (that is the measured format); anything else drops the entry.
//
// Nothing here logs: a caller that wants a log line takes the counts of the result.
import { z } from "zod";

/** More entries than this and the file is not accepted at all (the measured catalogue has about 10 000). */
export const MAX_ENTRIES = 50_000;
/** The file is invalid when this share of its entries (or more) is invalid. */
export const MAX_INVALID_RATIO = 0.5;

/** String limits of the entry (the id and the three text fields shown in the search result). */
export const LIMITS = { id: 200, manufacturer: 100, name: 200, material: 50 } as const;
/** Number of colours a multi-colour entry may list (the measured maximum is 7). */
export const COLOR_HEXES_MIN = 2;
export const COLOR_HEXES_MAX = 7;

const SPOOL_TYPES = ["plastic", "cardboard"] as const;
const FINISHES = ["matte", "glossy"] as const;
const DIRECTIONS = ["coaxial", "longitudinal"] as const;
const PATTERNS = ["marble", "sparkle"] as const;

// C0 and C1 control characters (and DEL): a NUL or a bell in a name is a corrupt entry, not a name.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;
// The id is used in a query parameter and a hidden form field (always encoded or escaped there): printable ASCII without a
// space. Not just [a-z0-9_]: the measured ids also carry / & ( ) ! ? (a product named "Support for PA/PET", "(RAL 3020)").
const ID_SHAPE = /^[\x21-\x7e]+$/;
const HEX_SHAPE = /^(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Accepts `null` and a missing key (both become `null`). */
const orNull = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? null);

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !CONTROL_CHARS.test(s), { message: "control character" });

/** A string field that may hold only the listed values; any other STRING is read as "not given" (a wrong type still fails). */
const oneOf = <const V extends readonly string[]>(allowed: V) =>
  z
    .string()
    .nullish()
    .transform((v): V[number] | null => (v != null && (allowed as readonly string[]).includes(v) ? (v as V[number]) : null));

const hex = z.string().regex(HEX_SHAPE);
const range = z.tuple([z.number(), z.number()]);

const entrySchema = z.object({
  id: z.string().min(1).max(LIMITS.id).regex(ID_SHAPE),
  manufacturer: orNull(text(LIMITS.manufacturer)),
  name: orNull(text(LIMITS.name)),
  material: orNull(text(LIMITS.material)),
  density: orNull(z.number()),
  weight: orNull(z.number()),
  spool_weight: orNull(z.number()),
  spool_type: oneOf(SPOOL_TYPES),
  diameter: orNull(z.number()),
  color_hex: orNull(hex),
  color_hexes: orNull(z.array(hex).min(COLOR_HEXES_MIN).max(COLOR_HEXES_MAX)),
  transmission_distance: orNull(z.number()),
  extruder_temp: orNull(z.number()),
  extruder_temp_range: orNull(range),
  bed_temp: orNull(z.number()),
  bed_temp_range: orNull(range),
  finish: oneOf(FINISHES),
  multi_color_direction: oneOf(DIRECTIONS),
  pattern: oneOf(PATTERNS),
  translucent: orNull(z.boolean()),
  glow: orNull(z.boolean()),
  // an ISO code is checked by the mapper against the fixed list; here only the shape of the text
  country_of_origin: orNull(text(8)),
});

/** One validated entry. Unknown keys of the source are stripped; every known key is present (a missing value is `null`). */
export type CatalogEntry = z.output<typeof entrySchema>;

export type InvalidReason = "not-array" | "too-many-entries" | "empty" | "too-many-invalid";

export type ValidationResult =
  | {
      ok: true;
      entries: CatalogEntry[];
      /** entries in the source */
      total: number;
      /** entries left out (invalid or a repeated id), `total - entries.length` */
      dropped: number;
      /** of the dropped ones: entries that repeated an id already seen (the first one wins) */
      duplicates: number;
    }
  | { ok: false; reason: InvalidReason; total: number; dropped: number };

/**
 * Validates the parsed JSON of the catalogue. The id must be unique (it is the key of the `?catalog=` parameter): the
 * first entry with an id is kept, a later one is dropped and counted.
 */
export function validateCatalog(raw: unknown): ValidationResult {
  if (!Array.isArray(raw)) return { ok: false, reason: "not-array", total: 0, dropped: 0 };
  const total = raw.length;
  if (total > MAX_ENTRIES) return { ok: false, reason: "too-many-entries", total, dropped: 0 };
  if (total === 0) return { ok: false, reason: "empty", total, dropped: 0 };

  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const item of raw) {
    const parsed = entrySchema.safeParse(item);
    if (!parsed.success) continue;
    if (seen.has(parsed.data.id)) {
      duplicates++;
      continue;
    }
    seen.add(parsed.data.id);
    entries.push(parsed.data);
  }

  const dropped = total - entries.length;
  // exactly at the ratio counts as broken: "half of the file is garbage" is not a catalogue to trust
  if (dropped >= total * MAX_INVALID_RATIO) return { ok: false, reason: "too-many-invalid", total, dropped };
  return { ok: true, entries, total, dropped, duplicates };
}
