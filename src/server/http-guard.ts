// The protections the agent-facing HTTP endpoints share (the MCP endpoint and the REST one): the origin rule, the body cap, the
// answer headers. They live in one place so that the two channels cannot drift apart, and a change to a rule is a change to both.
// Nothing here knows an answer SHAPE (the MCP endpoint answers `{ error: code }`, the REST one `{ error: { code, message } }`): the
// shapes stay with their endpoint, the rules are shared.

/** The largest request body, in bytes. A call of either channel is a short JSON object. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** The option every answer of these endpoints passes to `json`: an answer about a token or your stock is never cached. */
export const NO_STORE = { noStore: true } as const;

/** The `WWW-Authenticate` value of every 401: it names the scheme, and says nothing about WHY the token was refused. */
export const BEARER_CHALLENGE = 'Bearer realm="filament-catalog"';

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
export async function readCapped(req: Request, max: number): Promise<string | null> {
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
