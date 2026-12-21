import type { Capability } from "./types";
import { toInputJsonSchema } from "./json-schema";

// The query string of a GET read becomes the input of the capability. A query value is always text, so each parameter is turned into
// the type its INPUT JSON Schema names (the converter of json-schema.ts, not the insides of the zod schema), with strict rules: a
// value that is not exactly a number, an integer or true/false is refused, never guessed (an empty value is not 0 and not false).
// This module only types the parameters. What it leaves alone, the executor refuses: an unknown parameter (the input is strict), a
// value out of range, a text that is not in an enum. `null` cannot be written in a query: a read that needs it takes a body.

export type QueryType = "string" | "integer" | "number" | "boolean" | "unsupported";

/** The scalar type of one property of an input JSON Schema; a nullable one gives the type next to `null`. */
export function queryTypeOf(prop: Record<string, unknown>): QueryType {
  const variants = (prop.anyOf as Record<string, unknown>[] | undefined) ?? [prop];
  const types = new Set(variants.flatMap((v) => [v.type].flat()).filter((t) => t !== "null"));
  if (types.size !== 1) return "unsupported";
  const [only] = [...types];
  return only === "string" || only === "integer" || only === "number" || only === "boolean" ? only : "unsupported";
}

const INTEGER = /^-?\d+$/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** The typed value of a text, or undefined when the text is not exactly a value of that type. */
function typed(text: string, type: QueryType): string | number | boolean | undefined {
  switch (type) {
    case "integer": {
      if (!INTEGER.test(text)) return undefined;
      const n = Number(text);
      return Number.isSafeInteger(n) ? n : undefined;
    }
    case "number": {
      if (!NUMBER.test(text)) return undefined;
      const n = Number(text);
      return Number.isFinite(n) ? n : undefined;
    }
    case "boolean":
      return text === "true" ? true : text === "false" ? false : undefined;
    default:
      return text;
  }
}

export type QueryResult = { ok: true; input: Record<string, unknown> } | { ok: false; details: { path: string; message: string }[] };

/**
 * The input of a GET capability from its query parameters. A parameter that appears twice is refused (a query is not a list), and so
 * is a value that does not fit its type; a name the input does not have is passed on as text, so the strict input of the executor
 * refuses it in the same way as every other transport does.
 */
export function queryToInput(cap: Capability, params: URLSearchParams): QueryResult {
  const props = (toInputJsonSchema(cap.input).properties ?? {}) as Record<string, Record<string, unknown>>;
  const details: { path: string; message: string }[] = [];
  const entries: [string, unknown][] = [];
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    if (values.length > 1) {
      details.push({ path: key, message: "Give this parameter once." });
      continue;
    }
    const text = values[0]!;
    // own properties only: a name like "constructor" is an unknown parameter, not a field
    const prop = Object.hasOwn(props, key) ? props[key]! : undefined;
    const type = prop ? queryTypeOf(prop) : "string";
    const value = typed(text, type);
    if (value === undefined)
      details.push({
        path: key,
        message: `Expected ${type === "integer" ? "a whole number" : type === "number" ? "a number" : "true or false"}.`,
      });
    else entries.push([key, value]);
  }
  // fromEntries makes own properties, so a parameter named __proto__ that reaches this function stays a key
  // that the strict input refuses. On a running server the framework drops that one key before any handler
  // sees it (harmless: the call behaves as if it had not been sent); this function claims nothing about that.
  return details.length > 0 ? { ok: false, details } : { ok: true, input: Object.fromEntries(entries) };
}
