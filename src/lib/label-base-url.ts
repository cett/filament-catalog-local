// The base address of the labels: the part before /l/<code> and /s/<code> that the QR code of a label carries.
// Pure rules (no server imports): the settings card and the server use the same check. The app never calls this address.

/** The longest base address. A host name is at most 253 characters; a label's QR has to stay readable at 25 mm. */
export const LABEL_BASE_URL_MAX = 200;

// scheme, host and optional port, at most one trailing slash. No path, query, fragment or user name: matched on the text as
// typed, because URL() would quietly normalise "http://host/." or "http://host?" into something that looks clean.
const SHAPE = /^https?:\/\/[^/?#@\\\s]+\/?$/i;

/** The address as it is stored (lower-case scheme and host, default port and trailing slash dropped), or null when refused. */
export function parseLabelBaseUrl(text: string): string | null {
  const t = text.trim();
  if (t.length > LABEL_BASE_URL_MAX || !SHAPE.test(t)) return null;
  try {
    const url = new URL(t);
    return url.hostname ? url.origin : null;
  } catch {
    // the shape check above lets only what the parser can read through; a text it still refuses is an address that is not valid
    return null;
  }
}

/** Whether the address points back at the machine that reads it (a phone would open itself). Takes a parsed origin. */
export function isLoopbackUrl(origin: string): boolean {
  const host = new URL(origin).hostname;
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "0.0.0.0" || /^127(\.\d+){3}$/.test(host);
}

/** What the user is told about an address that is valid but probably not reachable. Nothing here refuses it. */
export type LabelUrlWarning = "loopback" | "hostNotAllowed" | "notLanAddress" | "reserveAddress";
