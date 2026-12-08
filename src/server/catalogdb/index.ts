// The entry point of the SpoolmanDB catalogue for the rest of the app: ONE catalogue per process, built from the environment on
// first use. The page code calls `getCatalog().load()` and gets a state; nothing starts by itself (no timer, no download at start-up).
//
// The catalogue is kept on `globalThis` (like the database holder) because Next.js can load a module more than once in development
// and between route bundles, and a second copy would download the list a second time and keep a second index in memory. It is built
// again when the address setting or the cache folder changes (the tests change the environment between calls, and a changed
// DATABASE_URL moves the cache folder with the database).
import { spoolmanDbUrl } from "@/config/env";
import { createCache, catalogCacheDir } from "./cache";
import { createCatalog, type Catalog } from "./state";

interface Holder {
  catalog: Catalog;
  url: string;
  dir: string | null;
}

const g = globalThis as unknown as { __filamentCatalogSpoolmanDb?: Holder };

export function getCatalog(): Catalog {
  const url = spoolmanDbUrl();
  const dir = catalogCacheDir();
  const held = g.__filamentCatalogSpoolmanDb;
  if (held && held.url === url && held.dir === dir) return held.catalog;
  const catalog = createCatalog({
    url,
    // looked up at the time of the call, so whatever `fetch` the process has then is the one used (the tests replace it)
    fetch: (address, init) => globalThis.fetch(address, init),
    cache: createCache(dir),
    now: () => Date.now(),
  });
  g.__filamentCatalogSpoolmanDb = { catalog, url, dir };
  return catalog;
}

/** Forgets the catalogue held by the process (the next `getCatalog()` builds a new one). For tests and a "start over" of the settings. */
export function resetCatalog(): void {
  g.__filamentCatalogSpoolmanDb = undefined;
}

export type { Catalog, CatalogState, CatalogStatus } from "./state";
