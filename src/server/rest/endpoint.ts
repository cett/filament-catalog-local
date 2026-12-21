import { errFields, errKind, log } from "@/lib/log";
import { json } from "@/server/api-response";
import { authenticateToken } from "@/server/api-tokens/store";
import { parseBearer } from "@/server/api-tokens/token";
import { getRestEnabled } from "@/server/app-settings";
import { SCHEMA_VERSION, execute } from "@/server/capabilities";
import { queryToInput } from "@/server/capabilities/query";
import { CLIENT_REF_MAX } from "@/server/api-tokens/client-refs";
import { bodyLimitOf, type Capability } from "@/server/capabilities/types";
import { ERROR_CODES, type ErrorCode } from "@/server/error-codes";
import { BEARER_CHALLENGE, NO_STORE, originAllowed, readCapped } from "@/server/http-guard";
import { exposedTools } from "@/server/mcp/protocol";
import { buildOpenApi } from "./openapi";

/** The path segment that answers with the OpenAPI file instead of a capability. */
export const OPENAPI_NAME = "openapi.json";

// The HTTP side of the REST projection (GET|POST /api/v1/<capability>), as one function from a Request and a path name to a Response
// so it can be tested without a server. The route file hands every method of the path to it.
//
// The order of the checks is the contract, and each step answers the same way whatever follows it:
//   1. the switch (rest_enabled) is off      -> 404 not_found, for EVERY method and every name that reaches this function: nothing says it exists.
//      What the framework answers before this function is not ours: a trailing-slash address (/api/v1/<name>/) is first redirected with 308
//      to the one without (the same with and without a token), and a path this route does not match (/api/v1/a/b) gets the framework's own
//      404 page, not the JSON shape. A foreign Host gets the proxy's plain 403 first.
//   2. a browser Origin that is not ours     -> 403 forbidden_origin (no Origin passes)
//   3. no token, malformed, unknown, revoked -> the SAME 401 unauthorized (the body never tells which)
//   4. the name `openapi.json` answers the OpenAPI file (GET only, a token like everything else); a name that is unknown OR not exposed  -> the SAME 404 not_found, byte for byte (the token holder cannot tell them apart)
//   5. a method that is not the capability's  -> 405 method_not_allowed with Allow (GET or POST)
//   6. the input: a GET reads the typed query, a POST reads the body (capped, read only after the token is good); on a POST the
//      `Idempotency-Key` header is the same `client_ref` (see idempotencyKeyOf), and a GET ignores it
//   7. the executor carries the call out with the token's NAME as the actor (the token never travels further).
// The exposed set is the one list of the MCP endpoint (exposedTools), so the two channels cannot drift apart.
// Every answer of this function is JSON, never cached, and carries no CORS header: a browser page cannot read an answer.
// An error of this function is always `{ "error": { "code", "message" [, "details"] } }`, the transport errors included: one error shape.
// One thing is outside it: the answers the framework or the proxy gives before the handler (see step 1). A fault of the switch read itself
// (the database) is inside it: the one 500 `internal`, with nothing of the cause in the answer and only the kind of the error in the log.

/** An error answer: the one error shape and the status of the code. */
const fail = (code: ErrorCode, message: string, details?: unknown, headers?: Record<string, string>) =>
  json(
    { error: details === undefined ? { code, message } : { code, message, details } },
    { status: ERROR_CODES[code], ...NO_STORE, headers },
  );

/** The 404 of a switch that is off, an unknown name and a name that is not exposed: one body, so none of the three can be told apart. */
const notFound = () => fail("not_found", "Not found.");

/** The 401 of every authentication failure: one body, so the answer does not tell an unknown token from a revoked one. */
const unauthorized = () => fail("unauthorized", "A valid access token is required.", undefined, { "WWW-Authenticate": BEARER_CHALLENGE });

/** The answer to a fault of the server: nothing of the cause. The caller logs the cause under `rest.endpoint`. */
const internalFault = () => fail("internal", "The server could not carry out the call.");

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The name of the header that carries the `client_ref` of a POST. */
export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

/** A header is bytes, not text: only the printable ASCII range is one thing in the header and the same thing in a body. */
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;

/**
 * The `Idempotency-Key` of a POST: the same reference as the `client_ref` of the body (same length, same store, same per-token scope),
 * for a client that sends it as a header. Absent is `null`. A capability that takes no `client_ref` REFUSES the header instead of
 * ignoring it: a client that sends it believes a repeat is safe, and for a call that cannot be repeated safely (a file upload) the repeat
 * would write twice. A value that is empty, longer than the reference or not printable ASCII is refused too.
 */
function idempotencyKeyOf(req: Request, cap: Capability): { ok: true; key: string | null } | { ok: false; response: Response } {
  const raw = req.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (raw === null) return { ok: true, key: null };
  const refuse = (message: string) =>
    ({
      ok: false,
      response: fail("invalid_input", "The input is not valid.", [{ path: IDEMPOTENCY_KEY_HEADER, message }]),
    }) as const;
  if (!cap.clientRef) return refuse("This call does not take a reference, so it cannot be repeated safely. Send it without this header.");
  if (raw.length > CLIENT_REF_MAX || !PRINTABLE_ASCII.test(raw))
    return refuse(`The value is 1 to ${CLIENT_REF_MAX} printable ASCII characters.`);
  return { ok: true, key: raw };
}

/** The input of a POST: an empty body is `{}`; anything that is not a JSON object is refused without quoting it. */
function bodyInput(text: string): { ok: true; input: Record<string, unknown> } | { ok: false } {
  if (text.trim() === "") return { ok: true, input: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // the text is not JSON: the parse error is not kept (its message would quote the body)
    return { ok: false };
  }
  return isPlainObject(parsed) ? { ok: true, input: parsed } : { ok: false };
}

export async function handleRestRequest(req: Request, capabilityName: string): Promise<Response> {
  // the switch is read from the database: a fault of that read is a fault of the server (500, logged), never the framework's own error
  // page. The log carries the kind of the error (its name and code), not its message: a database message can quote a path or a query.
  let enabled: boolean;
  try {
    enabled = getRestEnabled();
  } catch (e) {
    log.error("rest.endpoint", errKind(e));
    return internalFault();
  }
  if (!enabled) return notFound();
  if (!originAllowed(req.headers.get("origin"), req.headers.get("host"))) return fail("forbidden_origin", "This origin is not allowed.");

  const token = parseBearer(req.headers.get("authorization"));
  // the lookup reads the database: a fault of it is a fault of the server (500, logged), not a refusal of the token
  let who: ReturnType<typeof authenticateToken>;
  try {
    who = token === null ? null : authenticateToken(token);
  } catch (e) {
    log.error("rest.endpoint", errFields(e));
    return internalFault();
  }
  if (who === null) return unauthorized();

  try {
    const exposed = exposedTools();
    // the OpenAPI file is a branch of this handler (one switch check, one order); a capability name has no dot, so there is no clash
    if (capabilityName === OPENAPI_NAME) {
      if (req.method !== "GET") return fail("method_not_allowed", "Use GET for this call.", undefined, { Allow: "GET" });
      if ([...new URL(req.url).searchParams.keys()].length > 0) return fail("invalid_input", "This call takes no parameters.");
      // built on every call, on purpose: measured at 3.7 to 4.8 ms (median of 200 builds, 59 exposed tools, 162 KB) and 4.8 to 7.7 ms for
      // the whole call with the token and the JSON text, on a loaded machine. Under 10 ms is not worth a cache that has to be reset
      // between tests and that could serve a stale document; measure again before adding one.
      return json(buildOpenApi(exposed, SCHEMA_VERSION), { ...NO_STORE });
    }
    const cap = exposed.find((c) => c.name === capabilityName);
    if (!cap) return notFound();
    if (req.method !== cap.method) return fail("method_not_allowed", `Use ${cap.method} for this call.`, undefined, { Allow: cap.method });

    let input: Record<string, unknown>;
    if (cap.method === "GET") {
      // a GET never reads a body; the typed query is its whole input
      const typed = queryToInput(cap, new URL(req.url).searchParams);
      if (!typed.ok) return fail("invalid_input", "The input is not valid.", typed.details);
      input = typed.input;
    } else {
      // the input of a POST is its body: a query string would be a second, unchecked way in, so it is refused (a token in it too)
      const query = [...new URL(req.url).searchParams.keys()];
      if (query.length > 0)
        return fail(
          "invalid_input",
          "The input is not valid.",
          [...new Set(query)].map((path) => ({ path, message: "This call takes its input in the body, not in the query." })),
        );
      // the header is checked before the body is read: a call that cannot take it is refused without reading a file-sized body
      const keyed = idempotencyKeyOf(req, cap);
      if (!keyed.ok) return keyed.response;
      // the cap of THIS capability (the name is known from the path, the token is already good): a file tool may carry a file, the rest
      // keep the 1 MiB; the read stops at the cap, so the body is never held in memory past it
      const text = await readCapped(req, bodyLimitOf(cap));
      if (text === null) return fail("payload_too_large", "The body is too large.");
      const body = bodyInput(text);
      if (!body.ok) return fail("invalid_input", "The body must be a JSON object.");
      input = body.input;
      if (keyed.key !== null) {
        // the header is the `client_ref`: with the same one in the body it is the same call, with another one the call is ambiguous
        if (typeof input.client_ref === "string" && input.client_ref !== keyed.key)
          return fail("invalid_input", "The input is not valid.", [
            { path: IDEMPOTENCY_KEY_HEADER, message: "The header and the client_ref of the body are not the same reference." },
          ]);
        // (a client_ref of the body that is not a string is left to the input check of the executor)
        if (input.client_ref === undefined) input = { ...input, client_ref: keyed.key };
      }
    }

    const result = await execute(cap, input, { source: "rest", actor: who.name, tokenId: who.id, exposed, toolPrefix: "" });
    // the body is the value itself: the same text the MCP channel carries in content[0].text
    if (result.ok) return json(result.value ?? null, { ...NO_STORE });
    // a call that came too soon says how long to wait in the standard header as well as in details.retry_after_seconds
    const wait = (result.error.details as { retry_after_seconds?: unknown } | undefined)?.retry_after_seconds;
    const retry =
      result.error.code === "rate_limited" && typeof wait === "number" && Number.isInteger(wait) && wait > 0
        ? { "Retry-After": String(wait) }
        : undefined;
    return fail(result.error.code, result.error.message, result.error.details, retry);
  } catch (e) {
    // the executor answers its own faults; this is the last net, and the answer carries nothing of the fault
    log.error("rest.endpoint", errFields(e));
    return internalFault();
  }
}
