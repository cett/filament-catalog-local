// The entry point of the SpoolmanDB catalogue for the rest of the app: ONE catalogue per process, built from the settings on
// first use. The page code calls `getCatalog().load()` and gets a state; nothing starts by itself (no timer, no download at start-up).
//
// The catalogue is kept on `globalThis` (like the database holder) because Next.js can load a module more than once in development
// and between route bundles, and a second copy would download the list a second time and keep a second index in memory. It is built
// again when the address, the on/off switch (both read from the settings table on every call) or the cache folder changes. A switched
// off catalogue has an empty address, so switching it off or on is a change of the address the holder is compared with. The cache
// lifetime (the advanced settings) is read the same way and is part of the same comparison.
import { getDb, type DBX } from "@/db/client";
import { retiredEnvSet } from "@/config/env";
import { CATALOG_ADDRESS_KEY, CATALOG_ENABLED_KEY } from "@/lib/app-settings";
import { log } from "@/lib/log";
import { getCacheTtlMs, getCatalogAddress, getCatalogEnabled } from "@/server/app-settings";
import { getSetting } from "@/server/settings";
import { createCache, catalogCacheDir } from "./cache";
import { createCatalog, type Catalog } from "./state";

/** The address the catalogue uses now: "" while the search is switched off, the stored (or default) address otherwise. */
export function catalogUrl(db: DBX = getDb()): string {
  logRetiredEnvOnce(db);
  return getCatalogEnabled(db) ? getCatalogAddress(db) : "";
}

// The old environment variable is only the starting value of the catalogue settings (src/server/app-settings.ts). One line names
// it while it is set: "in use" until the Settings page saves the catalogue card, "ignored" after that. The value is never logged.
let retiredLogged = false;
function logRetiredEnvOnce(db: DBX): void {
  if (retiredLogged) return;
  retiredLogged = true;
  const set = retiredEnvSet();
  if (set.length === 0) return;
  const saved = getSetting(CATALOG_ENABLED_KEY, db) !== null || getSetting(CATALOG_ADDRESS_KEY, db) !== null;
  log.warn(saved ? "config.retired_env_ignored" : "config.retired_env_in_use", { names: set.join(",") });
}

interface Holder {
  catalog: Catalog;
  url: string;
  dir: string | null;
  ttlMs: number;
}

const g = globalThis as unknown as { __filamentCatalogSpoolmanDb?: Holder };

export function getCatalog(): Catalog {
  const url = catalogUrl();
  const dir = catalogCacheDir();
  const ttlMs = getCacheTtlMs();
  const held = g.__filamentCatalogSpoolmanDb;
  if (held && held.url === url && held.dir === dir && held.ttlMs === ttlMs) return held.catalog;
  const catalog = createCatalog({
    url,
    // looked up at the time of the call, so whatever `fetch` the process has then is the one used (the tests replace it)
    fetch: (address, init) => globalThis.fetch(address, init),
    cache: createCache(dir),
    now: () => Date.now(),
    ttlMs,
  });
  g.__filamentCatalogSpoolmanDb = { catalog, url, dir, ttlMs };
  return catalog;
}

/** Forgets the catalogue held by the process (the next `getCatalog()` builds a new one). For tests and a "start over" of the settings. */
export function resetCatalog(): void {
  g.__filamentCatalogSpoolmanDb = undefined;
}

export type { Catalog, CatalogState, CatalogStatus } from "./state";
