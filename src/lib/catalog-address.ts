// The address of the SpoolmanDB list, as the settings page stores it. Used both when the value is saved and again when the list
// is downloaded (the stored value is read again at that moment), so a value that was never checked cannot reach the network.
// Pure: no I/O, no environment, so the same rules are testable in one place.

export const DEFAULT_SPOOLMANDB_URL = "https://donkie.github.io/SpoolmanDB/filaments.json";

export type CatalogAddressProblem = "empty" | "unparsable" | "scheme" | "credentials" | "host";

export type CatalogAddressCheck = { ok: true; url: string } | { ok: false; problem: CatalogAddressProblem };

// The machine itself: localhost, any 127.x.x.x address, the IPv6 loopback.
const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

// "This network" (0.0.0.0/8) and link-local 169.254.0.0/16 (where cloud metadata services live) for an IPv4 address.
const forbiddenIPv4 = (first: number, second: number): boolean => first === 0 || (first === 169 && second === 254);

// Addresses that point at the metadata service, at an unspecified address, or at the link-local range. A download must never go
// there. The URL parser has already put IPv4 literals in canonical form; the IPv4-mapped IPv6 form ([::ffff:a.b.c.d]) is read
// back to its IPv4 address, so it cannot be used to reach the same place. Private LAN addresses stay allowed: a self-hosted copy
// of the list is a documented use.
const forbiddenHost = (hostname: string): boolean => {
  if (hostname === "metadata.google.internal") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (v4) return forbiddenIPv4(Number(v4[1]), Number(v4[2]));
  const mapped = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/i.exec(hostname);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    return forbiddenIPv4(high >> 8, high & 0xff);
  }
  if (hostname === "[::]" || hostname === "[fe80::1]" || /^\[fe80:/i.test(hostname)) return true;
  return false;
};

/** Checks an address typed or stored for the catalogue. https is allowed; plain http only to this computer (for tests). */
export function checkCatalogAddress(raw: string): CatalogAddressCheck {
  const text = raw.trim();
  if (text === "") return { ok: false, problem: "empty" };
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    // Not an address at all: the designed answer is "unparsable", the parser's message adds nothing for the user.
    return { ok: false, problem: "unparsable" };
  }
  if (parsed.username !== "" || parsed.password !== "") return { ok: false, problem: "credentials" };
  if (forbiddenHost(parsed.hostname)) return { ok: false, problem: "host" };
  if (parsed.protocol === "https:") return { ok: true, url: parsed.href };
  if (parsed.protocol === "http:" && LOOPBACK_HOST.test(parsed.hostname)) return { ok: true, url: parsed.href };
  if (parsed.protocol === "http:" || parsed.protocol === "https:") return { ok: false, problem: "host" };
  return { ok: false, problem: "scheme" };
}

/** A redirect is followed only to the same scheme, host and port as the address it was asked from. */
export function isSameOriginRedirect(from: string, to: string): boolean {
  try {
    const a = new URL(from);
    const b = new URL(to);
    return a.protocol === b.protocol && a.host === b.host;
  } catch {
    // An address that does not parse is never the same origin: the redirect is refused (fail closed).
    return false;
  }
}
