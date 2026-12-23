import { z } from "zod";
import { CLIENT_REF_MAX, CLIENT_REF_RE } from "../api-tokens/client-refs";
import { MAX_BODY_BYTES } from "../http-guard";
import { isFlatInput, isPlainDescription, toInputJsonSchema } from "./json-schema";

// The capability layer: one entry per thing the app can DO, described once (name, kind, input and output schema, the domain
// function). The shared executor (execute.ts) and the machine description (describe.ts) read the entries; the server actions stay
// the form transport of the same domain functions. A later slice adds the MCP and the REST transports on top of this registry, so
// a capability is written once and reaches every surface with the same validation, the same rules and the same error codes.

/** read: never writes (REST GET). write: writes, but nothing is lost. destructive: removes or overwrites data and needs `confirm`. */
export type CapabilityKind = "read" | "write" | "destructive";

/** Where a call came from. The registry only carries it; a later slice writes it to the audit log. */
export type CapabilitySource = "ui" | "mcp" | "rest";

/**
 * The context of one call. `source` and `actor` are the prepared interface for the audit log (the actor is the name of the
 * agent that holds the token, `null` for the interface itself). `tokenId` is the access token that makes the call: the
 * idempotency references (`client_ref`) are kept per token, so a call with no token (the interface) cannot carry one.
 */
export interface CapabilityContext {
  source: CapabilitySource;
  actor: string | null;
  tokenId?: number | null;
  /**
   * The capabilities this endpoint exposes. The describe read lists from it; when it is absent the describe takes the reads of the
   * registry (never the whole registry), so a context that does not say what it exposes shows no writer.
   */
  exposed?: readonly Capability[];
  /** The name in front of a capability's name on this endpoint (MCP: "filament_"), so a client can build the tool name. Empty on REST. */
  toolPrefix?: string;
}

/** The MCP-style behaviour hints, DERIVED from the kind (never written by hand, so they cannot disagree with it). */
export interface CapabilityAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: false;
}

export type CapabilityInput = z.ZodObject;

/** What an author writes. `confirm` (destructive) and `client_ref` (clientRef) are added to the input by `defineCapability`, not written here. */
export interface CapabilityDef<I extends CapabilityInput> {
  /** snake_case, no prefix; the MCP tool is `filament_<name>` and the REST path `/api/v1/<name>` */
  name: string;
  /** English: the text an agent reads to decide whether to call it */
  description: string;
  kind: CapabilityKind;
  /** the server actions this capability is the domain behaviour of (the coverage guard reads it) */
  actions: readonly string[];
  input: I;
  /** the result schema; optional in this slice, the slices that expose a capability fill it */
  output?: z.ZodType;
  /** true when a repeated call with the same `client_ref` must not repeat the write (the lookup is a later slice) */
  clientRef?: boolean;
  /**
   * read only: the input travels in a JSON body (POST) instead of the query string, for an input that cannot be flat (a list of
   * items). It is still a read: it writes nothing and its annotations say so. A read without it must take a flat input.
   */
  body?: boolean;
  /** true when calling it twice with the same input leaves the same state */
  idempotent?: boolean;
  /**
   * The largest request body, in bytes, a REST call of this capability may carry; read per call (a limit that follows a setting is
   * a function). Default: MAX_BODY_BYTES (1 MiB), which every short JSON call fits. Only a capability whose input is a file sets it.
   * The MCP endpoint cannot know the tool before it has read the body, so it keeps the global cap: over MCP a file bigger than that
   * is `payload_too_large` (the transport's limit, not a rule of the write).
   */
  maxBodyBytes?: () => number;
  /** destructive only: says what the call would remove, for the `confirm_required` answer */
  confirmText?: (input: z.output<I>) => string;
  /** the domain call; it may throw AppError / ZodError, the executor turns that into a code */
  run: (input: z.output<I>, ctx: CapabilityContext) => unknown | Promise<unknown>;
}

export interface Capability<I extends CapabilityInput = CapabilityInput> extends CapabilityDef<I> {
  /** a read capability is a GET (a read with a body is a POST that writes nothing), everything else a POST */
  method: "GET" | "POST";
  annotations: CapabilityAnnotations;
}

/** The request body cap of a capability, in bytes: its own limit, or the shared default. */
export const bodyLimitOf = (cap: Pick<CapabilityDef<CapabilityInput>, "maxBodyBytes">): number => cap.maxBodyBytes?.() ?? MAX_BODY_BYTES;

/** A name is lower-case words joined by `_` (it becomes a tool name and a URL segment). */
export const CAPABILITY_NAME = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

export const annotationsOf = (kind: CapabilityKind, idempotent: boolean): CapabilityAnnotations => ({
  readOnlyHint: kind === "read",
  destructiveHint: kind === "destructive",
  // a read is idempotent by nature
  idempotentHint: kind === "read" || idempotent,
  openWorldHint: false,
});

/**
 * Builds a registry entry: derives the method and the annotations from the kind, and adds the optional `confirm` field to the
 * input of a destructive capability. A bad name or a destructive entry with no `confirmText` throws at load time, so a wrong
 * entry fails every test that imports the registry, not one call.
 */
export function defineCapability<I extends CapabilityInput>(def: CapabilityDef<I>): Capability {
  if (!CAPABILITY_NAME.test(def.name)) throw new Error(`capability name "${def.name}" is not snake_case`);
  if (def.kind === "destructive" && !def.confirmText) throw new Error(`destructive capability "${def.name}" needs a confirmText`);
  if (def.body && def.kind !== "read")
    throw new Error(`capability "${def.name}": body is for a read capability (a write is already a POST)`);
  if (def.kind === "read" && def.clientRef) throw new Error(`read capability "${def.name}" cannot take a client_ref`);
  // a result schema only describes what the domain function returns: a transform or a default would change the value, and the
  // JSON Schema of the description would no longer match what is sent. The input must convert too (throws on an unrepresentable one).
  toInputJsonSchema(def.input);
  // a read without a body is a GET: its input travels as query parameters, so it must be flat
  if (def.kind === "read" && !def.body && !isFlatInput(def.input))
    throw new Error(`read capability "${def.name}" needs a flat input (or body: true)`);
  if (def.output && !isPlainDescription(def.output)) throw new Error(`the output schema of "${def.name}" is not a plain description`);
  // strict: an unknown field is refused, not dropped. A misspelt field of a write ("remaning_g") would otherwise be ignored and
  // the call would succeed with the value missing.
  let shape: z.ZodObject = def.input;
  if (def.kind === "destructive")
    shape = shape.extend({ confirm: z.boolean().optional().describe("must be true: the call removes or overwrites data") });
  // an idempotent write takes the caller's reference (the lookup is in api-tokens/client-refs.ts, the executor splits it off)
  if (def.clientRef)
    shape = shape.extend({
      client_ref: z
        .string()
        .min(1)
        .max(CLIENT_REF_MAX)
        .regex(CLIENT_REF_RE)
        .optional()
        .describe("your own reference for this write: repeating the call with the same reference and input does not write twice"),
    });
  const input = shape.strict();
  return {
    ...def,
    input,
    method: def.kind === "read" && !def.body ? "GET" : "POST",
    // a write that takes a client_ref can be repeated safely (the repeat answers from the store), so it is idempotent as well
    annotations: annotationsOf(def.kind, (def.idempotent ?? false) || def.clientRef === true),
  } as unknown as Capability;
}
