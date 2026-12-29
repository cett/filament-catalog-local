// The pure rules of storage places: the kinds, the name, the key two names are compared by, the path text, and the code of a
// place. No imports from the server, so a form or an importer can use the same rules.

export const LOCATION_KINDS = [
  "room",
  "rack",
  "shelf",
  "box",
  "drybox",
  "vacbag",
  "dryer",
  "printer",
  "ams",
  "slot",
  "zone",
  "other",
] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

export const isLocationKind = (v: unknown): v is LocationKind => (LOCATION_KINDS as readonly unknown[]).includes(v);

export const LOCATION_NAME_MAX = 60;
/** The longest path text. It is the limit of `spools.location` in the spool form: a partial update checks the stored text again. */
export const LOCATION_PATH_MAX = 200;

const SEPARATOR = " / ";

/** A name as it is stored: composed characters, no outer spaces, one space between words. */
export const cleanLocationName = (raw: string): string => raw.normalize("NFC").trim().replace(/\s+/gu, " ");

/** What two names are compared by: case does not count, accents do. */
export const locationNameKey = (raw: string): string => cleanLocationName(raw).toLocaleLowerCase("hu");

/** A cleaned name that can be stored: 1 to 60 characters, no "/" (it separates the levels of a path). */
export const isLocationName = (name: string): boolean => name.length >= 1 && name.length <= LOCATION_NAME_MAX && !name.includes("/");

/** The path of a place from the names of its levels, the outermost first. */
export const joinLocationPath = (names: readonly string[]): string => names.join(SEPARATOR);

/** The path split at its last separator: the parents (with the separator after them, empty at the top) and the innermost name. */
export function splitLocationPath(path: string): { parents: string; last: string } {
  const i = path.lastIndexOf(SEPARATOR);
  return i < 0 ? { parents: "", last: path } : { parents: path.slice(0, i + SEPARATOR.length), last: path.slice(i + SEPARATOR.length) };
}

/** The keys of the levels a path text names; null when a level is empty (such a text names no place). */
export function locationPathKeys(text: string): string[] | null {
  const keys = text.split("/").map(locationNameKey);
  return keys.every((k) => k !== "") ? keys : null;
}

/** The characters of a place code: no 0 and O, no 1, I and L, so a code read from a label is typed back right. */
export const LOCATION_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const LOCATION_CODE_LENGTH = 8;

/** Whether a text has the shape of a place code (the importer takes a code from a file only then). */
export const isLocationCode = (code: string): boolean =>
  code.length === LOCATION_CODE_LENGTH && [...code].every((c) => LOCATION_CODE_ALPHABET.includes(c));
