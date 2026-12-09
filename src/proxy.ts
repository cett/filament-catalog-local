import { NextResponse, type NextRequest } from "next/server";
import { allowedHostsSetting } from "@/config/env";
import { log } from "@/lib/log";

// Helyi alkalmazás: csak a saját gép címein szolgálunk ki kérést. A szerver ugyan csak a 127.0.0.1-en figyel,
// de egy rosszindulatú weboldal a saját tartománynevét át tudja irányítani a 127.0.0.1-re (DNS rebinding),
// és így a böngészőn keresztül olvashatná vagy módosíthatná az adatokat. Az ilyen kérés Host fejléce idegen név,
// ezért elutasítjuk. (A Server Action-ök Origin = Host ellenőrzése így már csak helyi eredetet enged át.)
//
// A Docker-képnél a kérés a gép LAN-címén vagy egy fordított proxy nevén érkezik, ezért az üzemeltető a
// FILAMENT_CATALOG_ALLOWED_HOSTS változóban további gépneveket sorolhat fel. A lista csak BŐVÍT: a három helyi név mindig
// érvényes marad, és a lista nem hitelesítés (az app belépés nélküli marad).
const LOCAL_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

// A lista egy érvényes eleme: pont-tagolt név (vagy IPv4-cím), vagy szögletes zárójeles IPv6-cím. Pozitív illesztés, tehát
// minden más (/ * : @ szóköz ? # % stb.) érvénytelen. Port és séma nem lehet benne: a Host fejlécből a portot levágjuk.
const HOST_NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;
const HOST_IPV6 = /^\[(?=[0-9a-f:.]*:)[0-9a-f:.]+\]$/;

/** The Host header as a bare, lowercase name: spaces trimmed, a trailing `:port` removed (`[::1]:3210` gives `[::1]`). */
function hostName(host: string): string {
  return host.trim().toLowerCase().replace(/:\d+$/, "");
}

export type ParsedAllowedHosts = {
  /** The valid entries, normalised (trimmed, lower case). */
  hosts: string[];
  /** The entries that were left out because they are not a plain host name (as written, trimmed). */
  rejected: string[];
};

/**
 * Parses the comma separated list of `FILAMENT_CATALOG_ALLOWED_HOSTS`. Pure: no environment, no logging.
 * Empty items (a trailing comma, `a,,b`) are skipped without a warning; an invalid item is reported in `rejected` and left out.
 */
export function parseAllowedHosts(raw: string | undefined): ParsedAllowedHosts {
  const hosts: string[] = [];
  const rejected: string[] = [];
  for (const item of (raw ?? "").split(",")) {
    const entry = item.trim();
    if (entry === "") continue;
    const name = entry.toLowerCase();
    if (HOST_NAME.test(name) || HOST_IPV6.test(name)) hosts.push(name);
    else rejected.push(entry);
  }
  return { hosts, rejected };
}

/**
 * True when the Host header names this machine (the three local names) or one of the `extra` names. The match is exact on the
 * name with the port cut off: no wildcard, no suffix (a subdomain of a listed name is not the listed name), case does not matter.
 * `extra` must already be normalised, as `parseAllowedHosts` returns it.
 */
export function isAllowedHost(host: string | null, extra: readonly string[]): boolean {
  if (!host) return false;
  const name = hostName(host);
  return LOCAL_HOSTS.includes(name) || extra.includes(name);
}

/** Only the three local names (the behaviour before the setting existed). */
export function isLocalHost(host: string | null): boolean {
  return isAllowedHost(host, []);
}

// The environment is read on every request, never once at load: the value of `docker run -e` is a run-time setting, and a
// build-time constant would freeze whatever the build saw. The parse of the last seen text is kept so a request costs one
// string comparison; the warning for an invalid item is written once per item text for the life of the process.
//
// The set lives on globalThis because Next.js bundles this module twice (once for src/instrumentation.ts, which reports at
// start-up, once for the proxy itself): two module-level sets would each write the same warning.
const warnedKey = Symbol.for("filament-catalog.allowed-hosts.warned");
const globals = globalThis as { [warnedKey]?: Set<string> };
const warned = (globals[warnedKey] ??= new Set<string>());
let last: { raw: string; parsed: ParsedAllowedHosts } | null = null;

function allowedHostsFromEnv(): readonly string[] {
  const raw = allowedHostsSetting();
  if (last === null || last.raw !== raw) {
    const parsed = parseAllowedHosts(raw);
    for (const item of parsed.rejected) {
      if (warned.has(item)) continue;
      warned.add(item);
      // The one line names the item as written (cut to 100 characters) so the operator finds it in the container log.
      log.warn("allowed_hosts_entry_ignored", {
        setting: "FILAMENT_CATALOG_ALLOWED_HOSTS",
        entry: item.slice(0, 100),
        reason: "not a plain host name (no port, scheme, path, wildcard or spaces)",
      });
    }
    last = { raw, parsed };
  }
  return last.parsed.hosts;
}

// Read once at load too, so an invalid item is reported when the server starts and not only at the first request.
allowedHostsFromEnv();

export function proxy(req: NextRequest) {
  if (isAllowedHost(req.headers.get("host"), allowedHostsFromEnv())) return NextResponse.next();
  return new NextResponse("Forbidden: this app only answers on 127.0.0.1 / localhost.\n", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
