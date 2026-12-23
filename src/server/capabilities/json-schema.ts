import { z } from "zod";

// The ONE place a zod schema becomes a JSON Schema. The description (and later the MCP tool list and the OpenAPI file) read it
// from here, so no second converter can disagree with it. A test scans src and fails when `toJSONSchema` is called anywhere else.
//
// The JSON Schema is ADVISORY: it tells a client what shape to send. It cannot express a refinement or a transform, so
// the executor never trusts it: every call is checked again with the full zod schema (execute.ts).

const TARGET = "draft-2020-12" as const;

/** The JSON Schema of an INPUT: what a client sends, before any transform. Throws on a schema it cannot represent. */
export const toInputJsonSchema = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema, { target: TARGET, io: "input", unrepresentable: "throw" }) as Record<string, unknown>;

/** The JSON Schema of an OUTPUT: what the server answers. Throws on a schema it cannot represent (a transform, for one). */
export const toOutputJsonSchema = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema, { target: TARGET, io: "output", unrepresentable: "throw" }) as Record<string, unknown>;

/** A schema without the `additionalProperties` marks: zod writes them differently for an input and an output, and they say nothing about a transform. */
const withoutClosing = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(withoutClosing);
  if (v === null || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>)
      .filter(([k]) => k !== "additionalProperties")
      .map(([k, x]) => [k, withoutClosing(x)]),
  );
};

/**
 * Whether an output schema is a plain description: its input and output JSON Schema are the same, which a transform breaks (it
 * throws as unrepresentable) and a default breaks (the field is optional going in, always there coming out). A result schema
 * describes what the domain function returns; it must not change the value.
 */
export const isPlainDescription = (schema: z.ZodType): boolean =>
  JSON.stringify(withoutClosing(toInputJsonSchema(schema))) === JSON.stringify(withoutClosing(toOutputJsonSchema(schema)));
