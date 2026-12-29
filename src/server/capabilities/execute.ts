import { ZodError } from "zod";
import { tFor } from "@/i18n/core";
import { AppError, translateError } from "@/i18n/errors";
import { errFields, log } from "@/lib/log";
import { runWithClientRef } from "../api-tokens/client-refs";
import { errorCodeOf, type ErrorCode } from "../error-codes";
import { audit } from "../audit";
import { auditRowsInCall, runWithRequestContext } from "../request-context";
import type { Capability, CapabilityContext } from "./types";

// The one place a capability is carried out: it checks the input, checks `confirm`, calls the domain function and turns whatever
// it throws into a stable code. The server actions do NOT go through it (they read a form and keep their own flash and redirect
// flow); the MCP and REST transports of later slices do, and nothing else may call a capability's `run`.
// The executor writes no audit row of its own. It sets the request context (`source`, `actor`) around the call, and the domain
// functions label the rows they write through `audit()`. A `client_ref` makes the call idempotent per token (api-tokens/client-refs.ts).

export type ExecuteResult = { ok: true; value: unknown } | { ok: false; error: { code: ErrorCode; message: string; details?: unknown } };

/** The text an agent reads is English, whatever language the interface is set to. */
const t = tFor("en");

const fail = (code: ErrorCode, message: string, details?: unknown): ExecuteResult => ({
  ok: false,
  error: details === undefined ? { code, message } : { code, message, details },
});

/** The per-field problems of a ZodError, in the shape a client can show next to a field. */
function issueDetails(e: ZodError): { path: string; message: string }[] {
  return e.issues.map((i) => ({ path: i.path.join("."), message: translateError(new ZodError([i]), t)[0] ?? i.message }));
}

/** A thrown value the services use to say no: a bad input or an AppError, each with its code. */
function refusal(e: ZodError | AppError): ExecuteResult {
  if (e instanceof ZodError) return fail("invalid_input", "The input is not valid.", issueDetails(e));
  const code = errorCodeOf(e);
  // a rate-limited call says how long to wait, as a number a client can act on (the REST transport turns it into Retry-After)
  const wait = e.params?.seconds;
  if (code === "rate_limited" && typeof wait === "number") return fail(code, t(e.key, e.params), { key: e.key, retry_after_seconds: wait });
  return fail(code, t(e.key, e.params), { key: e.key });
}

/** The entities the data page has a label for (audit.entity.* in the language files). */
export const AUDIT_ENTITIES = ["profile", "purchase", "spool", "system", "print", "equipment", "settings", "location"] as const;

/** The entity of the fallback audit row: the first word of the capability name when the page has a label for it, else "system". */
export const auditEntityOf = (capabilityName: string): string => {
  const first = capabilityName.split("_")[0] ?? "";
  return (AUDIT_ENTITIES as readonly string[]).includes(first) ? first : "system";
};

/** The most targets and characters a fallback summary names; the rest is counted, so a 50-spool batch does not fill the log. */
const MAX_TARGETS = 20;
const MAX_TARGET_CHARS = 200;

/**
 * What a call was about, for the summary of the fallback row: the spool code(s), the print id, the profile number, the purchase
 * number or the storage place number of the input, in the order given, joined by ", ". Only the code or the number an agent already sees (it named the entity
 * with it), never the database id of a spool. A longer list is cut at a whole code (20 codes or 200 characters) and ends with
 * ", ... (+N)"; one code longer than 200 characters is cut to 200. A value of another type is ignored, and an input with no target
 * gives "".
 */
export const targetOf = (input: Record<string, unknown>): string => {
  const items: string[] = [];
  if (typeof input.spool_code === "string") items.push(input.spool_code);
  if (Array.isArray(input.spool_codes)) for (const c of input.spool_codes) if (typeof c === "string") items.push(c);
  // a batch of moves names its spools one per item, and may name one twice
  if (Array.isArray(input.moves))
    items.push(...new Set((input.moves as { spool_code?: unknown }[]).map((m) => m?.spool_code).filter((c) => typeof c === "string")));
  if (typeof input.print_id === "number") items.push(String(input.print_id));
  if (typeof input.profile_id === "number") items.push(`profile ${input.profile_id}`);
  if (typeof input.purchase_id === "number") items.push(`purchase ${input.purchase_id}`);
  if (typeof input.location_id === "number") items.push(`location ${input.location_id}`);
  const shown: string[] = [];
  let length = 0;
  for (const item of items) {
    const next = length + (shown.length ? 2 : 0) + item.length;
    if (shown.length >= MAX_TARGETS || (shown.length > 0 && next > MAX_TARGET_CHARS)) break;
    shown.push(item.slice(0, MAX_TARGET_CHARS));
    length = Math.min(next, MAX_TARGET_CHARS);
  }
  const rest = items.length - shown.length;
  return shown.join(", ") + (rest > 0 ? `, ... (+${rest})` : "");
};

export async function execute(cap: Capability, rawInput: unknown, ctx: CapabilityContext): Promise<ExecuteResult> {
  const parsed = cap.input.safeParse(rawInput ?? {});
  if (!parsed.success) return fail("invalid_input", "The input is not valid.", issueDetails(parsed.error));
  // `confirm` and `client_ref` are the transport's fields: they never reach the domain call and are not part of the input hash
  const { confirm, client_ref: clientRef, ...input } = parsed.data as Record<string, unknown> & { confirm?: boolean; client_ref?: string };
  if (cap.kind === "destructive" && confirm !== true) {
    const what = cap.confirmText?.(input as never) ?? "This call removes data.";
    return fail("confirm_required", `${what} Repeat the call with confirm: true to carry it out.`);
  }
  // the references are kept per token: a call that does not come from one (the interface itself) has nowhere to keep it
  const tokenId = ctx.tokenId;
  if (clientRef !== undefined && typeof tokenId !== "number")
    return fail("invalid_input", "client_ref is only available to an access token.");
  // The domain call, and the safety net of the log: a write that finished and left no audit row (its domain function does not call
  // audit()) gets one row here, with the surface and the actor of the call, so an agent's write is never invisible in the log.
  // It runs inside the idempotency transaction (the row is stored with the write) and not on a replay, which writes nothing.
  const writeOne = (): unknown => {
    const traced = () => {
      if (cap.kind !== "read" && auditRowsInCall() === 0) {
        // the summary names the target too (the entity id stays null: the id of a spool does not go into the log of an agent's call)
        const target = targetOf(input);
        audit(auditEntityOf(cap.name), null, "call", target ? `${cap.name} ${target}` : cap.name);
      }
    };
    const value = cap.run(input as never, ctx);
    if (value instanceof Promise) return value.then((v) => (traced(), v));
    traced();
    return value;
  };
  try {
    // the context is set around the whole call, so every audit row the domain writes carries the surface and the actor
    const value = await runWithRequestContext({ source: ctx.source, actor: ctx.actor }, () =>
      clientRef === undefined || typeof tokenId !== "number"
        ? writeOne()
        : // a repeated reference answers from the store and does not reach `run`, so a replay writes no audit row
          runWithClientRef({ tokenId, clientRef, capability: cap.name, input, run: writeOne }),
    );
    return { ok: true, value };
  } catch (e) {
    if (e instanceof ZodError || e instanceof AppError) return refusal(e);
    // anything else is a fault of the server: the cause is logged, and the answer does not carry it
    log.error("capability.internal", errFields(e));
    return fail("internal", "The server could not carry out the call.");
  }
}
