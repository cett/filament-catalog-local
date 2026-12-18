import { createHash } from "node:crypto";
import { z } from "zod";
import { ERROR_CODES } from "../error-codes";
import type { Capability } from "./types";

// The machine description of the registry: what an agent (or a generated client) reads to learn what it can call. Generated from
// the entries themselves, so it cannot disagree with them. A later slice serves the same document through the MCP tool list, a
// `describe` tool and the OpenAPI file.

const toJson = (schema: z.ZodType, io: "input" | "output"): Record<string, unknown> =>
  z.toJSONSchema(schema, { target: "draft-2020-12", io }) as Record<string, unknown>;

/** The JSON Schema of an input (draft 2020-12), as the zod version's own converter writes it. */
export const inputJsonSchema = (cap: Capability): Record<string, unknown> => toJson(cap.input, "input");

/** A short fingerprint of the input schema: it changes when a field, a type, a requirement or a description changes. */
export const inputFingerprint = (cap: Capability): string =>
  createHash("sha256")
    .update(JSON.stringify(inputJsonSchema(cap)))
    .digest("hex")
    .slice(0, 16);

export interface CapabilityDescription {
  name: string;
  description: string;
  kind: Capability["kind"];
  method: Capability["method"];
  annotations: Capability["annotations"];
  client_ref: boolean;
  input_schema: Record<string, unknown>;
  input_fingerprint: string;
  output_schema?: Record<string, unknown>;
}

export interface CapabilityCatalog {
  schema_version: string;
  capabilities: CapabilityDescription[];
  error_codes: Record<string, number>;
}

export function describeCapabilities(capabilities: readonly Capability[], schemaVersion: string): CapabilityCatalog {
  return {
    schema_version: schemaVersion,
    capabilities: capabilities.map((c) => ({
      name: c.name,
      description: c.description,
      kind: c.kind,
      method: c.method,
      annotations: c.annotations,
      client_ref: c.clientRef === true,
      input_schema: inputJsonSchema(c),
      input_fingerprint: inputFingerprint(c),
      ...(c.output ? { output_schema: toJson(c.output, "output") } : {}),
    })),
    error_codes: { ...ERROR_CODES },
  };
}
