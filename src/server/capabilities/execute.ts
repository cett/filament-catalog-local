import { ZodError } from "zod";
import { tFor } from "@/i18n/core";
import { AppError, translateError } from "@/i18n/errors";
import { errFields, log } from "@/lib/log";
import { errorCodeOf, type ErrorCode } from "../error-codes";
import { runWithRequestContext } from "../request-context";
import type { Capability, CapabilityContext } from "./types";

// The one place a capability is carried out: it checks the input, checks `confirm`, calls the domain function and turns whatever
// it throws into a stable code. The server actions do NOT go through it (they read a form and keep their own flash and redirect
// flow); the MCP and REST transports of later slices do, and nothing else may call a capability's `run`.
// The executor writes no audit row of its own. It sets the request context (`source`, `actor`) around the call, and the domain
// functions label the rows they write through `audit()`. `clientRef` is carried to the domain call for the slice that stores it.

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
  return fail(errorCodeOf(e), t(e.key, e.params), { key: e.key });
}

export async function execute(cap: Capability, rawInput: unknown, ctx: CapabilityContext): Promise<ExecuteResult> {
  const parsed = cap.input.safeParse(rawInput ?? {});
  if (!parsed.success) return fail("invalid_input", "The input is not valid.", issueDetails(parsed.error));
  const { confirm, ...input } = parsed.data as Record<string, unknown> & { confirm?: boolean };
  if (cap.kind === "destructive" && confirm !== true) {
    const what = cap.confirmText?.(input as never) ?? "This call removes data.";
    return fail("confirm_required", `${what} Repeat the call with confirm: true to carry it out.`);
  }
  try {
    // the context is set around the whole call, so every audit row the domain writes carries the surface and the actor
    const value = await runWithRequestContext({ source: ctx.source, actor: ctx.actor }, () => cap.run(input as never, ctx));
    return { ok: true, value };
  } catch (e) {
    if (e instanceof ZodError || e instanceof AppError) return refusal(e);
    // anything else is a fault of the server: the cause is logged, and the answer does not carry it
    log.error("capability.internal", errFields(e));
    return fail("internal", "The server could not carry out the call.");
  }
}
