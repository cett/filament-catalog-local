import { z } from "zod";

// A thin step between an untrusted input and what a route does with it. It validates with a zod schema and returns a
// discriminated result; it never decides what a failure looks like. There is deliberately NO default response (no
// generic 400 with the zod issues): each caller maps a failure to the answer it gives today, so wiring this in cannot
// change what a request gets. Pure: no next/server, no db, no node: imports, so client code may use it too.

export type ParsedInput<T> = { ok: true; data: T } | { ok: false; error: z.ZodError };

/** Parse `input` with `schema` (zod 4 safeParse); the value that is returned is the schema's OUTPUT (defaults and transforms applied). */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): ParsedInput<z.output<S>> {
  const r = schema.safeParse(input);
  return r.success ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

// ---- the schemas of the HTTP routes that take input ----

/** The downloads of GET /api/export; an absent format means the JSON export. */
export const EXPORT_FORMATS = ["json", "csv-profiles", "csv-spools"] as const;
export const exportFormatSchema = z.enum(EXPORT_FORMATS).default("json");

/**
 * The id in /api/files/[id]: the text of the address segment read as a positive whole number. It is written as the
 * same test the route had by hand (Number, isInteger, > 0) and not as z.number().int(): zod 4's int() accepts only safe
 * integers, which would be a (harmless, but real) difference in what an id may be.
 */
export const documentIdSchema = z
  .string()
  .transform((s) => Number(s))
  .refine((n) => Number.isInteger(n) && n > 0);
