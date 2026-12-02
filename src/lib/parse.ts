// One place for turning what a person typed into values: the decimal comma and the empty field. Pure functions, no imports,
// so the server modules, the server actions and the client forms all use the same rules.

/** An absent value or a field left empty (or only spaces) becomes null; anything else is kept as it is. */
export const emptyToNull = (v: unknown) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v);

/**
 * The number in a text that may use the decimal comma ("1,75" is 1.75). Only the first comma is read as the decimal
 * mark, so "1,2,3" is NaN, as is anything that is not a number; surrounding spaces are ignored. The caller decides what an
 * empty text means: the result for "" is 0, not null.
 */
export const decimal = (s: string): number => Number(s.trim().replace(",", "."));

/** A form value as an optional number: empty is null, a text goes through `decimal`, a value that is already a number is kept. */
export const optionalDecimal = (v: unknown): unknown => (emptyToNull(v) === null ? null : typeof v === "string" ? decimal(v) : v);
