import { errFields, log } from "@/lib/log";
import { json } from "@/server/api-response";
import { authenticateToken } from "@/server/api-tokens/store";
import { parseBearer } from "@/server/api-tokens/token";
import { getMcpEnabled } from "@/server/app-settings";
import { RPC_ERROR, exposedTools, handleMcpMessage, type JsonRpcResponse } from "./protocol";

// The HTTP side of the MCP endpoint (POST /api/mcp), as one function from a Request to a Response so it can be tested without a
// server. The route file only hands every method of the path to it.
//
// The order of the checks is the contract, and each step answers the same way whatever follows it:
//   1. the switch (mcp_enabled) is off     -> 404 not_found, for EVERY method and body: nothing says the path exists
//   2. any method but POST                 -> 405 method_not_allowed (stateless: no GET stream, no session)
//   3. a browser Origin that is not ours   -> 403 forbidden_origin (DNS rebinding and cross-site pages; no Origin passes)
//   4. no token, malformed, unknown, revoked -> the SAME 401 unauthorized (the body never tells which)
//   5. a body over the cap                 -> 413 payload_too_large (read only after the token is good, and never buffered past the cap)
//   6. the JSON-RPC message goes to the protocol core with the token's NAME as the actor (the token never travels further).
// No CORS header is ever sent: a browser page cannot read an answer.

/** The largest request body, in bytes. A message of this protocol is a short JSON object. */
export const MCP_MAX_BODY_BYTES = 1024 * 1024;

const NO_STORE = { noStore: true } as const;

/** An error answer: `{ error: code }` and the status, never cached. */
const fail = (code: string, status: number, headers?: Record<string, string>) => json({ error: code }, { status, ...NO_STORE, headers });

/** The answer to a fault of the server: a JSON-RPC internal error with no cause in it. The caller logs the cause under `mcp.endpoint`. */
const internalFault = () => {
  const fault: JsonRpcResponse = { jsonrpc: "2.0", id: null, error: { code: RPC_ERROR.internal, message: "Internal error." } };
  return json(fault, { status: 500, ...NO_STORE });
};

/** The 401 of every authentication failure: one body, so the answer does not tell an unknown token from a revoked one. */
const unauthorized = () => fail("unauthorized", 401, { "WWW-Authenticate": 'Bearer realm="filament-catalog"' });

/**
 * Whether the Origin header lets the request through. No Origin (an ordinary agent client, a command line) passes. An Origin passes
 * only when it is exactly this app's own origin: its host (with the port) equals the Host header of the request. `null`, a
 * different host, a different port and anything that is not a URL are refused.
 */
export function originAllowed(origin: string | null, host: string | null): boolean {
  if (origin === null) return true;
  if (host === null) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    // an Origin that is not a URL is not ours: refused, the same as a foreign one
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  return parsed.host.toLowerCase() === host.trim().toLowerCase();
}

/** The body text, or null when it is over `max` bytes. Stops reading at the cap, so a huge body is never held in memory. */
async function readCapped(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleMcpRequest(req: Request): Promise<Response> {
  if (!getMcpEnabled()) return fail("not_found", 404);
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
