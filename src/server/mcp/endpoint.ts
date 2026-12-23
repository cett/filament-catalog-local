import { errFields, errKind, log } from "@/lib/log";
import { json } from "@/server/api-response";
import { authenticateToken } from "@/server/api-tokens/store";
import { parseBearer } from "@/server/api-tokens/token";
import { getMcpEnabled } from "@/server/app-settings";
import { BEARER_CHALLENGE, MAX_BODY_BYTES, NO_STORE, originAllowed, readCapped } from "@/server/http-guard";
import { RPC_ERROR, exposedTools, handleMcpMessage, type JsonRpcResponse } from "./protocol";

// The HTTP side of the MCP endpoint (POST /api/mcp), as one function from a Request to a Response so it can be tested without a
// server. The route file only hands every method of the path to it.
//
// The order of the checks is the contract, and each step answers the same way whatever follows it:
//   1. the switch (mcp_enabled) is off     -> 404 not_found, for EVERY method and body: nothing says the path exists
//      (a fault of reading the switch is the same JSON-RPC internal error as any fault of the server, with no cause in the answer)
//   2. any method but POST                 -> 405 method_not_allowed (stateless: no GET stream, no session)
//   3. a browser Origin that is not ours   -> 403 forbidden_origin (DNS rebinding and cross-site pages; no Origin passes)
//   4. no token, malformed, unknown, revoked -> the SAME 401 unauthorized (the body never tells which)
//   5. a body over the cap                 -> 413 payload_too_large (read only after the token is good, and never buffered past the cap)
//   6. the JSON-RPC message goes to the protocol core with the token's NAME as the actor (the token never travels further).
// No CORS header is ever sent: a browser page cannot read an answer.

// The origin rule, the body cap and the answer headers are shared with the REST endpoint (server/http-guard.ts); the names below are
// kept, so what imports them from here keeps working.
export { originAllowed };
/** The largest request body, in bytes. A message of this protocol is a short JSON object. */
export const MCP_MAX_BODY_BYTES = MAX_BODY_BYTES;

/** An error answer: `{ error: code }` and the status, never cached. */
const fail = (code: string, status: number, headers?: Record<string, string>) => json({ error: code }, { status, ...NO_STORE, headers });

/** The answer to a fault of the server: a JSON-RPC internal error with no cause in it. The caller logs the cause under `mcp.endpoint`. */
const internalFault = () => {
  const fault: JsonRpcResponse = { jsonrpc: "2.0", id: null, error: { code: RPC_ERROR.internal, message: "Internal error." } };
  return json(fault, { status: 500, ...NO_STORE });
};

/** The 401 of every authentication failure: one body, so the answer does not tell an unknown token from a revoked one. */
const unauthorized = () => fail("unauthorized", 401, { "WWW-Authenticate": BEARER_CHALLENGE });

export async function handleMcpRequest(req: Request): Promise<Response> {
  // the switch is read from the database: a fault of that read is a fault of the server (500, logged), never the framework's own error
  // page. The log carries the kind of the error (its name and code), not its message: a database message can quote a path or a query.
  let enabled: boolean;
  try {
    enabled = getMcpEnabled();
  } catch (e) {
    log.error("mcp.endpoint", errKind(e));
    return internalFault();
  }
  if (!enabled) return fail("not_found", 404);
  if (req.method !== "POST") return fail("method_not_allowed", 405, { Allow: "POST" });
  if (!originAllowed(req.headers.get("origin"), req.headers.get("host"))) return fail("forbidden_origin", 403);

  const token = parseBearer(req.headers.get("authorization"));
  // the lookup reads the database: a fault of it is a fault of the server (500, logged), not a refusal of the token
  let who: ReturnType<typeof authenticateToken>;
  try {
    who = token === null ? null : authenticateToken(token);
  } catch (e) {
    log.error("mcp.endpoint", errFields(e));
    return internalFault();
  }
  if (who === null) return unauthorized();

  const text = await readCapped(req, MCP_MAX_BODY_BYTES);
  if (text === null) return fail("payload_too_large", 413);

  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    // the text is not JSON: the answer is the JSON-RPC parse error; the error is not logged (its message would quote the body)
    const parseError: JsonRpcResponse = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } };
    return json(parseError, { status: 400, ...NO_STORE });
  }

  try {
    const answer = await handleMcpMessage(message, { source: "mcp", actor: who.name, tokenId: who.id, tools: exposedTools() });
    // a notification gets no body: 202 Accepted, as the streamable HTTP transport asks
    if (answer === null) return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
    return json(answer, { ...NO_STORE });
  } catch (e) {
    // handleMcpMessage answers its own faults; this is the last net, and the answer carries nothing of the fault
    log.error("mcp.endpoint", errFields(e));
    return internalFault();
  }
}
