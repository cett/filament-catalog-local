// The process-wide catalogue (src/server/catalogdb/index.ts): one per process, built from the settings (the address and the on/off
// switch, both in the settings table) on first use, built again when the address, the switch or the cache folder changes. The
// network is a stand-in `fetch`; the database and its cache folder are temporary ones.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/db/client";
import { CATALOG_ADDRESS_DEFAULT } from "@/lib/app-settings";
import { getCatalog, resetCatalog } from "@/server/catalogdb";
import { catalogUrl } from "@/server/catalogdb/index";
import { saveCatalogAddress, saveCatalogEnabled } from "@/server/app-settings";
import { setSetting } from "@/server/settings";
import { jsonResponse } from "./catalogdb-helpers";

const LIST = JSON.stringify([
  { id: "a-1", manufacturer: "Maker", name: "One", material: "PLA" },
  { id: "a-2", manufacturer: "Maker", name: "Two", material: "PLA" },
  { id: "a-3", manufacturer: "Maker", name: "Three", material: "PETG" },
]);

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "catalogdb-index-"));
  vi.stubEnv("DATABASE_URL", `file:${path.join(tmp, "data", "x.db")}`);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  resetCatalog();
});
afterEach(() => {
  resetCatalog();
  // the temporary database is closed before its folder is removed: Windows does not delete an open file
  closeDb();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const stubFetch = (answer: () => Response | Promise<Response> = () => jsonResponse(LIST)) => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(String(url));
    return answer();
  });
  return calls;
};

describe("one catalogue per process", () => {
  it("the same settings give the very same catalogue", () => {
    expect(getCatalog()).toBe(getCatalog());
  });

  it("a changed address builds a new one", () => {
    saveCatalogAddress("https://one.example.test/f.json");
    const one = getCatalog();
    expect(getCatalog()).toBe(one);
    saveCatalogAddress("https://two.example.test/f.json");
    const two = getCatalog();
    expect(two).not.toBe(one);
    expect(getCatalog()).toBe(two);
  });

  it("switching the catalogue off and on again builds a new one each time", () => {
    const on = getCatalog();
    saveCatalogEnabled(false);
    const off = getCatalog();
    expect(off).not.toBe(on);
    saveCatalogEnabled(true);
    expect(getCatalog()).not.toBe(off);
  });

  it("a changed database file (and so a changed cache folder) builds a new one", () => {
    const one = getCatalog();
    vi.stubEnv("DATABASE_URL", `file:${path.join(tmp, "other", "y.db")}`);
    expect(getCatalog()).not.toBe(one);
  });

  it("an in-memory database has no cache folder and still has a catalogue (memory only)", async () => {
    vi.stubEnv("DATABASE_URL", ":memory:");
    stubFetch();
    const s = await getCatalog().load();
    expect(s.status).toBe("ok");
    expect(fs.existsSync(path.join(tmp, "cache"))).toBe(false);
  });

  it("resetCatalog makes the next call build a new one, and resetting an empty holder is fine", () => {
    const one = getCatalog();
    resetCatalog();
    expect(getCatalog()).not.toBe(one);
    resetCatalog();
    expect(() => resetCatalog()).not.toThrow();
  });

  it("a second copy of the module (a reload) finds the same catalogue: the holder is on globalThis", async () => {
    const a = (await import("@/server/catalogdb")).getCatalog();
    vi.resetModules();
    const again = await import("@/server/catalogdb");
    expect(again.getCatalog()).toBe(a);
  });
});

describe("what it is built from", () => {
  it("the default address is the SpoolmanDB list", async () => {
    expect(CATALOG_ADDRESS_DEFAULT).toBe("https://donkie.github.io/SpoolmanDB/filaments.json");
    const calls = stubFetch();
    const s = await getCatalog().load();
    expect(s.status).toBe("ok");
    expect(s.index.entries).toHaveLength(3);
    expect(calls).toEqual([CATALOG_ADDRESS_DEFAULT]);
  });

  it("the address saved in the settings is the one asked", async () => {
    saveCatalogAddress("https://mirror.example.test/list.json");
    const calls = stubFetch();
    await getCatalog().load();
    expect(calls).toEqual(["https://mirror.example.test/list.json"]);
  });

  it("a switched-off catalogue is disabled: nothing is requested or written to the cache folder", async () => {
    saveCatalogEnabled(false);
    expect(catalogUrl()).toBe("");
    const calls = stubFetch();
    const s = await getCatalog().load();
    expect(s).toMatchObject({ status: "disabled", fetchedAt: null });
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(tmp, "data", "cache"))).toBe(false);
  });

  it("the switch keeps the saved address: it is used again when the catalogue is switched on", async () => {
    saveCatalogAddress("https://mirror.example.test/list.json");
    saveCatalogEnabled(false);
    saveCatalogEnabled(true);
    expect(catalogUrl()).toBe("https://mirror.example.test/list.json");
  });

  it("the 0.3.0 variable is the starting value: its address is used while the Settings page has saved nothing", async () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://old.example.test/list.json");
    const calls = stubFetch();
    await getCatalog().load();
    expect(calls).toEqual(["https://old.example.test/list.json"]);
  });

  it.each(["off", "OFF", " off ", "", "  ", "http://mirror.example.test/list.json", "not an address"])(
    "the 0.3.0 variable %j (not a valid address) keeps the search switched off after the upgrade: nothing is requested",
    async (value) => {
      vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", value);
      const calls = stubFetch();
      expect(catalogUrl()).toBe("");
      const s = await getCatalog().load();
      expect(s.status).not.toBe("ok");
      expect(calls).toEqual([]);
    },
  );

  it("a save on the Settings page overrides the 0.3.0 variable for good, in both directions", async () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "off");
    saveCatalogEnabled(true);
    expect(catalogUrl()).toBe(CATALOG_ADDRESS_DEFAULT);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://old.example.test/list.json");
    saveCatalogEnabled(false);
    expect(catalogUrl()).toBe("");
    saveCatalogEnabled(true);
    saveCatalogAddress("https://new.example.test/list.json");
    expect(catalogUrl()).toBe("https://new.example.test/list.json");
  });

  it("the address follows the 0.3.0 variable until an address is saved, then the saved one decides", () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://old.example.test/list.json");
    saveCatalogEnabled(true);
    expect(catalogUrl()).toBe("https://old.example.test/list.json");
    setSetting("catalog_address", CATALOG_ADDRESS_DEFAULT);
    expect(catalogUrl()).toBe(CATALOG_ADDRESS_DEFAULT);
  });

  it("a second load is answered from memory, and the copy is on disk next to the database file", async () => {
    const calls = stubFetch();
    await getCatalog().load();
    await getCatalog().load();
    expect(calls).toHaveLength(1);
    expect(fs.readdirSync(path.join(tmp, "data", "cache", "spoolmandb")).sort()).toEqual(["filaments.json", "meta.json"]);
  });

  it("a restart (a new holder) reads the copy from disk and does not download again", async () => {
    const calls = stubFetch();
    await getCatalog().load();
    resetCatalog();
    const s = await getCatalog().load();
    expect(calls).toHaveLength(1);
    expect(s.status).toBe("ok");
    expect(s.index.entries).toHaveLength(3);
  });

  it("`fetch` is looked up when the request is made, not when the catalogue is built", async () => {
    const catalog = getCatalog();
    const calls = stubFetch();
    await catalog.load();
    expect(calls).toHaveLength(1);
  });

  it("the clock is the real one: the fetch time is now", async () => {
    stubFetch();
    const before = Date.now();
    const s = await getCatalog().load();
    expect(s.fetchedAt).toBeGreaterThanOrEqual(before);
    expect(s.fetchedAt).toBeLessThanOrEqual(Date.now());
  });
});

describe("the retired variable and an address written by hand", () => {
  it("the retired variable is named once in the log, and its value is never logged", async () => {
    const secret = "https://mirror.example.test/list.json?token=VALUE-THAT-MUST-NOT-APPEAR";
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", secret);
    // a fresh copy of the module, so the once-per-process flag starts unset
    vi.resetModules();
    const { log } = await import("@/lib/log");
    const warn = vi.spyOn(log, "warn");
    const { catalogUrl } = await import("@/server/catalogdb/index");
    catalogUrl();
    catalogUrl();
    const retired = warn.mock.calls.filter((c) => c[0] === "config.retired_env_in_use");
    expect(retired).toHaveLength(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("FILAMENT_CATALOG_SPOOLMANDB_URL");
    expect(logged).not.toContain("VALUE-THAT-MUST-NOT-APPEAR");
    expect(logged).not.toContain("mirror.example.test");
  });

  it("after the Settings page saved the catalogue card, the variable is named as ignored", async () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "off");
    vi.resetModules();
    const { log } = await import("@/lib/log");
    const warn = vi.spyOn(log, "warn");
    const settings = await import("@/server/app-settings");
    settings.saveCatalogEnabled(true);
    const { catalogUrl } = await import("@/server/catalogdb/index");
    expect(catalogUrl()).toBe(CATALOG_ADDRESS_DEFAULT);
    expect(warn.mock.calls.map((c) => c[0])).toContain("config.retired_env_ignored");
    expect(warn.mock.calls.map((c) => c[0])).not.toContain("config.retired_env_in_use");
  });

  it("an address written into the database by hand, past the check, is never requested", async () => {
    const bad = "http://mirror.example.test/list.json";
    setSetting("catalog_address", bad);
    const calls = stubFetch();
    const s = await getCatalog().load();
    expect(calls).not.toContain(bad);
    expect(calls).toEqual([CATALOG_ADDRESS_DEFAULT]);
    expect(s.status).toBe("ok");
  });
});

describe("the tests never reach the network", () => {
  it("with the global fetch as the test setup leaves it (it refuses), the answer is unavailable, not a throw", async () => {
    const s = await getCatalog().load();
    expect(s).toMatchObject({ status: "unavailable", reason: "network" });
  });
});

// The cache lifetime (the advanced settings) is read on each call: the same catalogue while it is unchanged, a new one once it
// is changed, so the new lifetime is in effect at the next load.
describe("the cache lifetime is part of the holder comparison", () => {
  it("keeps the catalogue while the lifetime is unchanged and builds a new one once it changes", () => {
    const first = getCatalog();
    expect(getCatalog()).toBe(first);
    setSetting("cache_ttl_hours", "48");
    const second = getCatalog();
    expect(second).not.toBe(first);
    expect(getCatalog()).toBe(second);
    setSetting("cache_ttl_hours", "24");
    expect(getCatalog()).not.toBe(second);
  });
});

describe("the stored lifetime decides when a copy is stale", () => {
  it("within the lifetime the copy is kept; past it the list is downloaded again", async () => {
    setSetting("cache_ttl_hours", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
      const calls = stubFetch();
      await getCatalog().load();
      vi.setSystemTime(new Date("2026-06-01T10:30:00Z"));
      await getCatalog().load();
      expect(calls).toHaveLength(1);
      vi.setSystemTime(new Date("2026-06-01T11:30:00Z"));
      await getCatalog().load();
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
