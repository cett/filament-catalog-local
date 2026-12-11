// The process-wide catalogue (src/server/catalogdb/index.ts): one per process, built from the environment on first use, built again
// when the address or the cache folder changes. The network is a stand-in `fetch`; the cache folder is a temporary one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SPOOLMANDB_URL } from "@/config/env";
import { getCatalog, resetCatalog } from "@/server/catalogdb";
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
  it("the same environment gives the very same catalogue", () => {
    expect(getCatalog()).toBe(getCatalog());
  });

  it("a changed address builds a new one", () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://one.example.test/f.json");
    const one = getCatalog();
    expect(getCatalog()).toBe(one);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://two.example.test/f.json");
    const two = getCatalog();
    expect(two).not.toBe(one);
    expect(getCatalog()).toBe(two);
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
    expect(DEFAULT_SPOOLMANDB_URL).toBe("https://donkie.github.io/SpoolmanDB/filaments.json");
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", undefined as unknown as string);
    const calls = stubFetch();
    const s = await getCatalog().load();
    expect(s.status).toBe("ok");
    expect(s.index.entries).toHaveLength(3);
    expect(calls).toEqual([DEFAULT_SPOOLMANDB_URL]);
  });

  it("the address of the environment is the one asked", async () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://mirror.example.test/list.json");
    const calls = stubFetch();
    await getCatalog().load();
    expect(calls).toEqual(["https://mirror.example.test/list.json"]);
  });

  it.each(["", "  ", "off", " OFF "])(
    "an empty or off address (%j) switches it off: disabled, and nothing is requested or written",
    async (value) => {
      vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", value);
      const calls = stubFetch();
      const s = await getCatalog().load();
      expect(s).toMatchObject({ status: "disabled", fetchedAt: null });
      expect(calls).toEqual([]);
      expect(fs.existsSync(path.join(tmp, "data"))).toBe(false);
    },
  );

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

describe("the tests never reach the network", () => {
  it("with the global fetch as the test setup leaves it (it refuses), the answer is unavailable, not a throw", async () => {
    const s = await getCatalog().load();
    expect(s).toMatchObject({ status: "unavailable", reason: "network" });
  });
});
