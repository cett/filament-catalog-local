import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { isAllowedHost, isLocalHost, parseAllowedHosts, proxy } from "@/proxy";

// The fixtures are neutral names: `filament.home` and `192.0.2.20` (a documentation address) stand for a reverse proxy name and a LAN
// address; nothing here is a real host of anyone.

describe("Host-ellenőrzés (DNS rebinding ellen)", () => {
  it.each(["127.0.0.1", "127.0.0.1:3210", "localhost:3000", "LOCALHOST", "[::1]:3210"])("helyi cím átmegy: %s", (h) => {
    expect(isLocalHost(h)).toBe(true);
  });
  it.each([null, "", "evil.example", "evil.example:3210", "127.0.0.1.evil.example", "localhost.evil.example:3210", "192.168.1.10:3210"])(
    "idegen cím elutasítva: %s",
    (h) => {
      expect(isLocalHost(h)).toBe(false);
    },
  );
});

describe("parseAllowedHosts: the list of FILAMENT_CATALOG_ALLOWED_HOSTS", () => {
  it("nothing set, empty, only commas and spaces: no entry and nothing rejected", () => {
    for (const raw of [undefined, "", "   ", ",", " , ,, "]) {
      expect(parseAllowedHosts(raw), JSON.stringify(raw)).toEqual({ hosts: [], rejected: [] });
    }
  });

  it("one or several entries, trimmed and lower-cased, empty items skipped", () => {
    expect(parseAllowedHosts("filament.home")).toEqual({ hosts: ["filament.home"], rejected: [] });
    expect(parseAllowedHosts("filament.home,192.0.2.20")).toEqual({ hosts: ["filament.home", "192.0.2.20"], rejected: [] });
    expect(parseAllowedHosts("  Filament.HOME ,, 192.0.2.20 ,")).toEqual({ hosts: ["filament.home", "192.0.2.20"], rejected: [] });
  });

  it("a single label, an underscore and a hyphen are plain host names", () => {
    expect(parseAllowedHosts("nas,my_box,print-farm.lan").hosts).toEqual(["nas", "my_box", "print-farm.lan"]);
  });

  it("IPv6 in square brackets is accepted, in lower case", () => {
    expect(parseAllowedHosts("[fd00::1],[FD00::A]")).toEqual({ hosts: ["[fd00::1]", "[fd00::a]"], rejected: [] });
    expect(parseAllowedHosts("[::ffff:192.0.2.1]").hosts).toEqual(["[::ffff:192.0.2.1]"]);
  });

  it.each([
    "filament.home:3210", // a port
    "http://filament.home", // a scheme
    "filament.home/path", // a path
    "*.filament.home", // a wildcard
    "*",
    "fil ament.home", // a space inside the name
    "user@filament.home", // credentials
    "fd00::1", // IPv6 without brackets
    "[fd00::1]:3210", // a port after the brackets
    "[nothex]", // not an IPv6 address
    "[]",
    "[192.0.2.1]", // brackets around an IPv4 address (no colon)
    "filament..home", // an empty label
    ".filament.home",
    "filament.home.", // a trailing dot
    "filament.home?x=1",
    "filament.home#x",
    "filament.home%2f",
    "fïlament.home", // not ASCII (the Host header carries the punycode form)
  ])("an invalid entry is left out and reported as written: %s", (bad) => {
    expect(parseAllowedHosts(`ok.example,${bad}`)).toEqual({ hosts: ["ok.example"], rejected: [bad] });
  });

  it("a rejected entry is quoted as written (trimmed, original case), and the others stay in order", () => {
    expect(parseAllowedHosts("a.example, B.example:80 ,c.example")).toEqual({
      hosts: ["a.example", "c.example"],
      rejected: ["B.example:80"],
    });
  });
});

describe("isAllowedHost: the exact match", () => {
  const extra = parseAllowedHosts("filament.home,192.0.2.20,[fd00::1]").hosts;

  it("without a list it is the old behaviour: the three local names only", () => {
    for (const h of ["127.0.0.1", "localhost", "[::1]", "LocalHost:3210"]) expect(isAllowedHost(h, []), h).toBe(true);
    for (const h of ["filament.home", "192.0.2.20", null, ""]) expect(isAllowedHost(h, []), String(h)).toBe(false);
  });

  it.each([
    "filament.home",
    "filament.home:3210",
    "FILAMENT.HOME",
    "Filament.Home:80",
    "  filament.home  ",
    "192.0.2.20",
    "192.0.2.20:3210",
    "[fd00::1]",
    "[FD00::1]:3210",
  ])("a listed name passes, whatever the case, port or spaces: %s", (h) => {
    expect(isAllowedHost(h, extra)).toBe(true);
  });

  it.each(["127.0.0.1", "localhost:3210", "[::1]"])("the local names stay valid with a list: %s", (h) => {
    expect(isAllowedHost(h, extra)).toBe(true);
  });

  it.each([
    "filament.home.evil.example", // a longer name that starts with a listed one
    "evil.filament.home", // a subdomain of a listed one (no suffix match)
    "evilfilament.home", // a name that ends with a listed one
    "xfilament.home",
    "filament.homes",
    "filament",
    "192.0.2.2",
    "192.0.2.200",
    "192.0.2.20.evil.example",
    "[fd00::2]",
    "[fd00::]",
    "evil.example",
    "evil.example:3210",
    "",
    null,
  ])("a name that only resembles a listed one is refused: %s", (h) => {
    expect(isAllowedHost(h, extra)).toBe(false);
  });

  it("the list is not read as a pattern: a dot matches only a dot, and a wildcard never matches", () => {
    expect(isAllowedHost("filamentxhome", extra)).toBe(false);
    expect(isAllowedHost("a.filament.home", parseAllowedHosts("*.filament.home").hosts)).toBe(false);
    expect(isAllowedHost("evil.example", parseAllowedHosts("*").hosts)).toBe(false);
    // even a "*" that got past the parser (it cannot) would be a plain name to compare with, never a pattern
    expect(isAllowedHost("evil.example", ["*"])).toBe(false);
    expect(isAllowedHost("a.filament.home", ["*.filament.home"])).toBe(false);
  });

  it("a port is not part of the match: any port of a listed name passes, a port alone does not", () => {
    expect(isAllowedHost("filament.home:1", extra)).toBe(true);
    expect(isAllowedHost("filament.home:65535", extra)).toBe(true);
    expect(isAllowedHost(":3210", extra)).toBe(false);
  });
});

describe("proxy(): the setting is read when a request arrives", () => {
  const req = (host: string | null) => ({ headers: new Headers(host === null ? {} : { host }) }) as never;
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    warn.mockRestore();
  });

  // NextResponse.next() carries this header; a 403 does not
  const passes = (host: string | null) => {
    const res = proxy(req(host));
    return res.status === 200 && res.headers.get("x-middleware-next") === "1";
  };

  it("not set: only the local names pass, a LAN name is refused with the plain-text 403", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", undefined as unknown as string);
    expect(passes("127.0.0.1:3210")).toBe(true);
    expect(passes("filament.home")).toBe(false);
    const res = proxy(req("filament.home"));
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("Forbidden: this app only answers on 127.0.0.1 / localhost.\n");
  });

  it("empty or only spaces behaves exactly like not set", () => {
    for (const v of ["", "   ", ","]) {
      vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", v);
      expect(passes("filament.home"), JSON.stringify(v)).toBe(false);
      expect(passes("localhost"), JSON.stringify(v)).toBe(true);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("a value set between two requests is seen by the next one (nothing is frozen at load), and removing it closes the door again", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", undefined as unknown as string);
    expect(passes("filament.home")).toBe(false);
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "filament.home");
    expect(passes("filament.home")).toBe(true);
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "other.example");
    expect(passes("filament.home")).toBe(false);
    expect(passes("other.example")).toBe(true);
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", undefined as unknown as string);
    expect(passes("other.example")).toBe(false);
  });

  it("several names, case and a port: the listed ones pass, the lookalikes and a missing Host do not", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", " Filament.Home , 192.0.2.20 ");
    expect(passes("filament.home:3210")).toBe(true);
    expect(passes("192.0.2.20:3210")).toBe(true);
    expect(passes("127.0.0.1")).toBe(true);
    expect(passes("evil.filament.home")).toBe(false);
    expect(passes("filament.home.evil.example")).toBe(false);
    expect(passes("evil.example")).toBe(false);
    expect(passes(null)).toBe(false);
  });

  it("an invalid entry is skipped with ONE warning that quotes it, however many requests follow; the valid ones still work", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "filament.home,bad entry!/x,*.wild.example");
    for (let i = 0; i < 5; i++) expect(passes("filament.home")).toBe(true);
    expect(passes("wild.example")).toBe(false);
    // one JSON line per ignored item (the logger of the app), naming the setting and quoting the item as written
    const lines = warn.mock.calls.map((c: unknown[]) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(lines.map((l) => l.entry)).toEqual(["bad entry!/x", "*.wild.example"]);
    expect(
      lines.every((l) => l.level === "warn" && l.event === "allowed_hosts_entry_ignored" && l.setting === "FILAMENT_CATALOG_ALLOWED_HOSTS"),
    ).toBe(true);
    // the app is not stopped by it: the local names still pass
    expect(passes("localhost")).toBe(true);
  });

  it("an invalid entry never opens the door: with only invalid entries a foreign name stays refused", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "*,evil.example:80,http://evil.example");
    expect(passes("evil.example")).toBe(false);
    expect(passes("anything.example")).toBe(false);
    expect(passes("127.0.0.1")).toBe(true);
  });
});
