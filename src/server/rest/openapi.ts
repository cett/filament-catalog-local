import { CLIENT_REF_MAX, CLIENT_REF_PATTERN } from "../api-tokens/client-refs";
import { ERROR_CODES } from "../error-codes";
import { toInputJsonSchema, toOutputJsonSchema } from "../capabilities/json-schema";
import type { Capability } from "../capabilities/types";

// The OpenAPI 3.1 description of the REST projection (GET /api/v1/openapi.json), generated from the EXPOSED set, so it cannot list a
// capability the endpoint does not serve, and cannot disagree with the registry. The schemas come from the one converter
// (capabilities/json-schema.ts); OpenAPI 3.1 uses the 2020-12 dialect of JSON Schema, so they are embedded as they are, except that
// the `$schema` key is dropped and the `$defs` of a schema move to `components.schemas` (a `$ref` has to resolve from the document root).
// The schemas are ADVISORY: the server checks every call again with the full rules, and the description says so.

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** The tag of a capability: the first word of its name (`spool_list` -> `spool`). */
export const tagOf = (name: string): string => name.split("_")[0]!;

/**
 * An embedded schema with no `$schema` key, and its `$defs` moved to `defs` under the prefix, with every `#/$defs/x` rewritten.
 * A reference of any other form (a root `#` or a foreign URL) is refused: it would not resolve, and silence would ship a broken file.
 */
export function embed(schema: Json, prefix: string, defs: Json): Json {
  const rewrite = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(rewrite);
    if (!isObject(v)) return v;
    const out: Json = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "$schema" || k === "$defs") continue;
      if (k === "$ref") {
        if (typeof x !== "string" || !x.startsWith("#/$defs/"))
          throw new Error(`The schema of ${prefix} has a $ref that cannot be moved: ${String(x)}`);
        out[k] = `#/components/schemas/${prefix}__${x.slice("#/$defs/".length)}`;
        continue;
      }
      out[k] = rewrite(x);
    }
    return out;
  };
  if (isObject(schema.$defs)) for (const [k, d] of Object.entries(schema.$defs)) defs[`${prefix}__${k}`] = rewrite(d);
  return rewrite(schema) as Json;
}

/** The status codes of the table with the codes that travel under each, in the order of the table. */
const codesByStatus = (): Map<number, string[]> => {
  const by = new Map<number, string[]>();
  for (const [code, status] of Object.entries(ERROR_CODES)) by.set(status, [...(by.get(status) ?? []), code]);
  return by;
};

/** The name of the shared response of an error status (`Error404`). */
export const errorResponseName = (status: number): string => `Error${status}`;

const ERROR_SCHEMA: Json = {
  type: "object",
  required: ["error"],
  additionalProperties: false,
  properties: {
    error: {
      type: "object",
      required: ["code", "message"],
      properties: {
        code: { type: "string", enum: Object.keys(ERROR_CODES) },
        message: { type: "string", description: "English text for a person; not a contract, branch on the code." },
        details: { description: "Present on invalid_input: the problems by field, as { path, message } objects." },
      },
    },
  },
};

const DESCRIPTION =
  "The REST projection of the capabilities an access token may call: GET for a read, POST for everything else, the input of a POST " +
  "as a JSON object. The schemas here are ADVISORY (validation: advisory): they show the shape to send, and the server checks every " +
  "call again with the full rules, so a call that fits a schema can still be refused. Every error is " +
  '{"error":{"code","message"}}; the HTTP status is the one of the code. A token is required for every call, this file included.';

export function buildOpenApi(capabilities: readonly Capability[], schemaVersion: string): Json {
  const defs: Json = {};
  const statuses = codesByStatus();
  const paths: Json = {};
  const tags = new Set<string>();

  for (const cap of capabilities) {
    const tag = tagOf(cap.name);
    tags.add(tag);
    const input = embed(toInputJsonSchema(cap.input), `${cap.name}_in`, defs);

    const responses: Json = {
      "200": {
        description: "The result of the call: the value itself as the JSON body.",
        content: { "application/json": { schema: cap.output ? embed(toOutputJsonSchema(cap.output), `${cap.name}_out`, defs) : {} } },
      },
    };
    for (const status of statuses.keys()) {
      // a GET has no body, so it cannot be too large
      if (status === 413 && cap.method === "GET") continue;
      responses[String(status)] = { $ref: `#/components/responses/${errorResponseName(status)}` };
    }

    const operation: Json = {
      operationId: cap.name,
      summary: cap.description,
      tags: [tag],
      "x-annotations": { ...cap.annotations },
      responses,
    };
    if (cap.method === "GET") {
      const props = (input.properties ?? {}) as Record<string, Json>;
      const required = new Set((input.required as string[] | undefined) ?? []);
      operation.parameters = Object.entries(props).map(([name, schema]) => ({ name, in: "query", required: required.has(name), schema }));
    } else {
      operation.requestBody = { required: false, content: { "application/json": { schema: input } } };
      // a write that takes a client_ref takes the same reference as a header too (a POST only; a call that takes none refuses the header)
      if (cap.clientRef)
        operation.parameters = [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description:
              "The same reference as the client_ref of the body: repeating the call with it and the same input does not write twice.",
            schema: { type: "string", minLength: 1, maxLength: CLIENT_REF_MAX, pattern: CLIENT_REF_PATTERN },
          },
        ];
    }
    paths[`/api/v1/${cap.name}`] = { [cap.method.toLowerCase()]: operation };
  }

  return {
    openapi: "3.1.0",
    info: { title: "Filament catalog REST API", version: schemaVersion, description: DESCRIPTION },
    "x-schema-version": schemaVersion,
    security: [{ bearer: [] }],
    tags: [...tags].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: { Error: ERROR_SCHEMA, ...defs },
      // one shared response per status of the error table: the codes that travel under it are named in its description
      responses: Object.fromEntries(
        [...statuses].map(([status, codes]) => [
          errorResponseName(status),
          {
            description: `Error: ${codes.join(", ")}.`,
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        ]),
      ),
    },
  };
}
