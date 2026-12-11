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

// The eight 16-bit groups of an IPv6 literal. The URL parser has already written the host in canonical form (lower case, the
// longest run of zeros compressed, no dotted tail), so only that form has to be read; anything else is "not understood".
const ipv6Groups = (inner: string): number[] | null => {
  const halves = inner.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 && fill < 1) return null;
  const parts = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill("0"), ...tail];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/i.test(p))) return null;
  return parts.map((p) => parseInt(p, 16));
};

// The IPv4 addresses an IPv6 literal carries, as [high group, low group] pairs: the IPv4-compatible (::/96), IPv4-mapped
// (::ffff:0:0/96), translated (::ffff:0:0:0/96) and NAT64 (64:ff9b::/96) forms, the 6to4 prefix (2002::/16, bits 16 to 47), and
// the Teredo prefix (2001:0::/32, where the client address is stored inverted in the last 32 bits).
const embeddedIPv4 = (g: number[]): number[][] => {
  const out: number[][] = [];
  const zeroHigh = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
  if (zeroHigh && (g[5] === 0xffff || g[5] === 0)) out.push([g[6], g[7]]);
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) out.push([g[6], g[7]]);
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) out.push([g[6], g[7]]);
  if (g[0] === 0x2002) out.push([g[1], g[2]]);
  if (g[0] === 0x2001 && g[1] === 0) out.push([~g[6] & 0xffff, ~g[7] & 0xffff]);
  return out;
};

// Addresses that point at the metadata service, at an unspecified address, or at the link-local range. A download must never go
// there, in any spelling of the same address: the IPv4 literal, the IPv4-mapped or NAT64 IPv6 form of it, or the link-local prefix
// fe80::/10. Private LAN addresses stay allowed: a self-hosted copy of the list is a documented use.
const forbiddenHost = (hostname: string): boolean => {
  if (hostname === "metadata.google.internal") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (v4) return forbiddenIPv4(Number(v4[1]), Number(v4[2]));
  if (!hostname.startsWith("[")) return false;
  const g = ipv6Groups(hostname.slice(1, -1));
  // a literal that cannot be read is refused: it is not an address the check understands
  if (g === null) return true;
  if (g.every((x) => x === 0)) return true; // [::] unspecified
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // [::1] is the loopback, judged by the loopback rule below
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if (g[0] === 0xfd00 && g[1] === 0x0ec2 && g.slice(2, 7).every((x) => x === 0) && g[7] === 0x254) return true; // AWS metadata over IPv6
  // NAT64 with a non-standard prefix (64:ff9b:1::/48) puts the IPv4 address where this check does not read it: refused whole
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;
  // the first two octets of the embedded address are the high group; the rule for the IPv4 range reads only those
  return embeddedIPv4(g).some(([high]) => forbiddenIPv4(high >> 8, high & 0xff));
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
