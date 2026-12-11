// The on-disk copy of the catalogue (src/server/catalogdb/cache.ts): a real temporary folder for the plain cells, a stand-in
// for the file operations where the disk has to fail on cue. No network.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_TTL_MS,
  DATA_FILE,
  META_FILE,
  catalogCacheDir,
  createCache,
  isFresh,
  metaFor,
  sha256Hex,
  type CacheMeta,
  type FsOps,
} from "@/server/catalogdb/cache";
import { enc } from "./catalogdb-helpers";

const NOW = 1_800_000_000_000;
const BYTES = enc('[{"id":"a"},{"id":"b"}]');
const V1 = { etag: '"v1"', lastModified: "Wed, 18 Nov 2026 16:06:42 GMT" };

let tmp: string;
let dir: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "catalogdb-cache-"));
  dir = path.join(tmp, "cache", "spoolmandb");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const leftovers = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")) : []);
const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
const warned = () => vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));

describe("catalogCacheDir", () => {
  it("is cache/spoolmandb next to the database file", () => {
    expect(catalogCacheDir("/srv/app/data/filament-catalog.db")).toBe(path.join("/srv/app/data", "cache", "spoolmandb"));
  });
  it("an in-memory database has no folder, so no disk cache", () => {
    expect(catalogCacheDir(":memory:")).toBeNull();
  });
  it("by default follows the database setting of the process (the test database lives in a temporary folder)", () => {
    const d = catalogCacheDir();
    expect(d).not.toBeNull();
    expect(d!.endsWith(path.join("cache", "spoolmandb"))).toBe(true);
    expect(path.dirname(path.dirname(d!))).toBe(path.dirname(String(process.env.DATABASE_URL).replace(/^file:/, "")));
  });
});

describe("metaFor and isFresh", () => {
  it("metaFor records the time, the validators, the size and the SHA-256", () => {
    expect(metaFor(BYTES, V1, NOW)).toEqual({
      fetchedAt: NOW,
      etag: '"v1"',
      lastModified: V1.lastModified,
      size: BYTES.byteLength,
      sha256: sha256Hex(BYTES),
    });
    expect(sha256Hex(enc("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("the time to live is 24 hours", () => {
    expect(CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("fresh below 24 hours, not fresh from exactly 24 hours", () => {
    const m = metaFor(BYTES, V1, NOW);
    expect(isFresh(m, NOW)).toBe(true);
    expect(isFresh(m, NOW + CACHE_TTL_MS - 1)).toBe(true);
    expect(isFresh(m, NOW + CACHE_TTL_MS)).toBe(false);
    expect(isFresh(m, NOW + 3 * CACHE_TTL_MS)).toBe(false);
  });

  it("a copy dated in the future (a changed clock, a damaged file) is not fresh", () => {
    const m = metaFor(BYTES, V1, NOW);
    expect(isFresh(m, NOW - 1)).toBe(false);
    expect(isFresh(m, NOW - 10 * CACHE_TTL_MS)).toBe(false);
  });

  it("takes another time to live when given one", () => {
    const m = metaFor(BYTES, V1, NOW);
    expect(isFresh(m, NOW + 999, 1000)).toBe(true);
    expect(isFresh(m, NOW + 1000, 1000)).toBe(false);
  });
});

describe("write and read on a real folder", () => {
  it("round-trips the bytes and the meta, with exactly the two files and no temporary leftovers", async () => {
    const cache = createCache(dir);
    const meta = metaFor(BYTES, V1, NOW);
    expect(await cache.write(BYTES, meta)).toBe(true);
    expect(files()).toEqual([DATA_FILE, META_FILE]);
    const back = await cache.read();
    expect(back).not.toBeNull();
    expect(Buffer.from(back!.bytes).equals(Buffer.from(BYTES))).toBe(true);
    expect(back!.meta).toEqual(meta);
    expect(JSON.parse(fs.readFileSync(path.join(dir, META_FILE), "utf8"))).toEqual(meta);
    expect(warned()).toEqual([]);
  });

  it("creates the folder, also several levels deep", async () => {
    const deep = path.join(tmp, "a", "b", "c");
    expect(await createCache(deep).write(BYTES, metaFor(BYTES, V1, NOW))).toBe(true);
    expect(fs.existsSync(path.join(deep, DATA_FILE))).toBe(true);
  });

  it("a second write replaces the first (the data and the meta together)", async () => {
    const cache = createCache(dir);
    await cache.write(BYTES, metaFor(BYTES, V1, NOW));
    const second = enc('[{"id":"c"}]');
    const m2 = metaFor(second, { etag: '"v2"', lastModified: null }, NOW + 5);
    expect(await cache.write(second, m2)).toBe(true);
    const back = await cache.read();
    expect(Buffer.from(back!.bytes).equals(Buffer.from(second))).toBe(true);
    expect(back!.meta).toEqual(m2);
    expect(files()).toEqual([DATA_FILE, META_FILE]);
  });

  it("a copy written by one cache object is read by another (a restart)", async () => {
    await createCache(dir).write(BYTES, metaFor(BYTES, V1, NOW));
    expect((await createCache(dir).read())?.meta.etag).toBe('"v1"');
  });

  it("a null validator survives the round trip", async () => {
    const cache = createCache(dir);
    await cache.write(BYTES, metaFor(BYTES, { etag: null, lastModified: null }, NOW));
    expect((await cache.read())?.meta).toMatchObject({ etag: null, lastModified: null });
  });
});

describe("read: no copy, or a damaged one, is null and never an error", () => {
  const seed = async () => {
    const cache = createCache(dir);
    await cache.write(BYTES, metaFor(BYTES, V1, NOW));
    return cache;
  };
  const metaPath = () => path.join(dir, META_FILE);
  const dataPath = () => path.join(dir, DATA_FILE);

  it("an empty or missing folder is silently null (a first start is not a problem)", async () => {
    expect(await createCache(dir).read()).toBeNull();
    fs.mkdirSync(dir, { recursive: true });
    expect(await createCache(dir).read()).toBeNull();
    expect(warned()).toEqual([]);
  });

  it("only one of the two files is null", async () => {
    const cache = await seed();
    fs.rmSync(metaPath());
    expect(await cache.read()).toBeNull();
    await seed();
    fs.rmSync(dataPath());
    expect(await cache.read()).toBeNull();
  });

  // Each damaged meta below keeps the size and the hash of the data that IS on disk, so only the shape check can refuse it
  // (a wrong size or hash would be caught by the comparison with the data file, which proves nothing about the shape check).
  const goodMeta = (): Record<string, unknown> => ({ ...metaFor(BYTES, V1, NOW) });
  const without = (key: string): Record<string, unknown> => {
    const m = goodMeta();
    delete m[key];
    return m;
  };
  it.each([
    ["not JSON", "{ nope"],
    ["empty", ""],
    ["an array", "[]"],
    ["null", "null"],
    ["a text time", JSON.stringify({ ...goodMeta(), fetchedAt: "now" })],
    ["a negative time", JSON.stringify({ ...goodMeta(), fetchedAt: -5 })],
    ["a fractional time", JSON.stringify({ ...goodMeta(), fetchedAt: 1.5 })],
    ["a number as the etag", JSON.stringify({ ...goodMeta(), etag: 5 })],
    ["an etag over 256 characters", JSON.stringify({ ...goodMeta(), etag: "x".repeat(257) })],
    ["a Last-Modified over 256 characters", JSON.stringify({ ...goodMeta(), lastModified: "x".repeat(257) })],
    ["an undefined-like etag (missing)", JSON.stringify(without("etag"))],
    ["a missing time", JSON.stringify(without("fetchedAt"))],
    ["a missing size", JSON.stringify(without("size"))],
    ["a missing hash", JSON.stringify(without("sha256"))],
    ["a negative size", JSON.stringify({ ...goodMeta(), size: -1 })],
    ["a fractional size", JSON.stringify({ ...goodMeta(), size: BYTES.byteLength + 0.5 })],
    ["a short hash", JSON.stringify({ ...goodMeta(), sha256: "abc" })],
  ])("a meta file that is %s is null", async (_name, content) => {
    const cache = await seed();
    fs.writeFileSync(metaPath(), content);
    expect(await cache.read()).toBeNull();
  });

  it("a meta that claims a size beyond the cap is refused before the data file is even read", async () => {
    await seed();
    fs.writeFileSync(metaPath(), JSON.stringify({ ...goodMeta(), size: 26 * 1024 * 1024 }));
    const readPaths: string[] = [];
    const ops: FsOps = {
      ...fsp,
      readFile: ((p: string, ...rest: unknown[]) => (
        readPaths.push(String(p)),
        (fsp.readFile as (...a: unknown[]) => unknown)(p, ...rest)
      )) as FsOps["readFile"],
    };
    expect(await createCache(dir, ops).read()).toBeNull();
    expect(readPaths.map((p) => path.basename(p))).toEqual([META_FILE]);
  });

  it("an upper-case hash is not accepted (the hash is compared as the lower-case hex we write)", async () => {
    await seed();
    fs.writeFileSync(metaPath(), JSON.stringify({ ...goodMeta(), sha256: sha256Hex(BYTES).toUpperCase() }));
    expect(await createCache(dir).read()).toBeNull();
  });

  it("data of the right size but other bytes (a flipped byte) is null: the hash is checked", async () => {
    const cache = await seed();
    const flipped = Buffer.from(BYTES);
    flipped[3] = flipped[3] ^ 0xff;
    expect(flipped.byteLength).toBe(BYTES.byteLength);
    fs.writeFileSync(dataPath(), flipped);
    expect(await cache.read()).toBeNull();
    expect(warned().some((l) => l.includes("spoolmandb.cache_mismatch"))).toBe(true);
  });

  it("truncated data and data with extra bytes are null: the size is checked", async () => {
    const cache = await seed();
    fs.writeFileSync(dataPath(), Buffer.from(BYTES).subarray(0, 5));
    expect(await cache.read()).toBeNull();
    fs.writeFileSync(dataPath(), Buffer.concat([Buffer.from(BYTES), Buffer.from(" ")]));
    expect(await cache.read()).toBeNull();
    fs.writeFileSync(dataPath(), "");
    expect(await cache.read()).toBeNull();
  });

  it("a damaged copy is replaced by the next write", async () => {
    const cache = await seed();
    fs.writeFileSync(metaPath(), "garbage");
    expect(await cache.read()).toBeNull();
    expect(await cache.write(BYTES, metaFor(BYTES, V1, NOW + 1))).toBe(true);
    expect((await cache.read())?.meta.fetchedAt).toBe(NOW + 1);
  });

  it("a log line for a damaged copy never carries the file content or the path", async () => {
    const cache = await seed();
    fs.writeFileSync(metaPath(), "MARKER-CONTENT {");
    await cache.read();
    const all = warned().join("\n");
    expect(all).toContain("spoolmandb.cache_unreadable");
    expect(all).not.toContain("MARKER-CONTENT");
    expect(all).not.toContain(tmp);
  });
});

describe("write: a failing disk leaves the previous copy as it was", () => {
  const real: FsOps = fsp;
  /** Real operations except the one that has to fail, on its n-th call (1 = the first). */
  function failing(op: keyof FsOps, nth = 1, partial = false): FsOps {
    let calls = 0;
    return {
      ...real,
      [op]: async (...args: unknown[]) => {
        calls++;
        if (calls === nth) {
          if (partial && op === "writeFile")
            await (real.writeFile as (...a: unknown[]) => Promise<void>)(args[0], Buffer.from(args[1] as Uint8Array).subarray(0, 4));
          throw Object.assign(new Error("injected failure"), { code: "EIO" });
        }
        return (real[op] as (...a: unknown[]) => Promise<unknown>)(...args);
      },
    } as FsOps;
  }
  const v2 = enc('[{"id":"newer"}]');
  const meta2 = () => metaFor(v2, { etag: '"v2"', lastModified: null }, NOW + 10);

  async function seeded() {
    await createCache(dir).write(BYTES, metaFor(BYTES, V1, NOW));
    return Buffer.from(fs.readFileSync(path.join(dir, DATA_FILE)));
  }

  it.each([
    ["the folder cannot be created", "mkdir", 1, false],
    ["the data file cannot be written", "writeFile", 1, false],
    ["the data file is written only halfway", "writeFile", 1, true],
    ["the meta file cannot be written", "writeFile", 2, false],
    ["the data file cannot be renamed into place", "rename", 1, false],
  ] as const)("%s: false, the old pair still reads, no temporary file is left", async (_name, op, nth, partial) => {
    const before = await seeded();
    const cache = createCache(dir, failing(op, nth, partial));
    expect(await cache.write(v2, meta2())).toBe(false);
    const back = await createCache(dir).read();
    expect(back).not.toBeNull();
    expect(Buffer.from(back!.bytes).equals(before)).toBe(true);
    expect(back!.meta.etag).toBe('"v1"');
    expect(leftovers()).toEqual([]);
    expect(warned().some((l) => l.includes("spoolmandb.cache_write_failed"))).toBe(true);
  });

  it("the meta rename failing after the data rename: false, and the mismatched pair is never served", async () => {
    await seeded();
    expect(await createCache(dir, failing("rename", 2)).write(v2, meta2())).toBe(false);
    // the new data is in place but the old meta describes the old data: the hash check turns that into "no copy"
    expect(await createCache(dir).read()).toBeNull();
    expect(leftovers()).toEqual([]);
  });

  it("a failing clean-up does not turn the answer into a throw", async () => {
    await seeded();
    const ops = { ...failing("writeFile", 1), rm: () => Promise.reject(new Error("cannot remove")) } as FsOps;
    await expect(createCache(dir, ops).write(v2, meta2())).resolves.toBe(false);
  });

  it("a folder that cannot exist (a file is in the way): false, no throw", async () => {
    fs.mkdirSync(path.join(tmp, "cache"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "cache", "spoolmandb"), "i am a file");
    const cache = createCache(dir);
    expect(await cache.write(BYTES, metaFor(BYTES, V1, NOW))).toBe(false);
    expect(await cache.read()).toBeNull();
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a read-only folder: false, the old copy stays", async () => {
    const before = await seeded();
    fs.chmodSync(dir, 0o555);
    try {
      expect(await createCache(dir).write(v2, meta2())).toBe(false);
      expect(Buffer.from((await createCache(dir).read())!.bytes).equals(before)).toBe(true);
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it("two writes at once end with one complete, matching pair", async () => {
    const a = enc('[{"id":"first-writer"}]');
    const b = enc('[{"id":"second-writer"}]');
    const cache = createCache(dir);
    await Promise.all([cache.write(a, metaFor(a, V1, NOW)), cache.write(b, metaFor(b, V1, NOW + 1))]);
    const back = await cache.read();
    // either order is fine, but never a data file with the other writer's meta
    expect(back === null || [Buffer.from(a), Buffer.from(b)].some((x) => x.equals(Buffer.from(back.bytes)))).toBe(true);
    expect(leftovers()).toEqual([]);
  });
});

describe("touch: a 304 moves only the fetch time", () => {
  const real: FsOps = fsp;
  const failOn = (op: keyof FsOps): FsOps =>
    ({ ...real, [op]: () => Promise.reject(Object.assign(new Error("injected failure"), { code: "EIO" })) }) as FsOps;
  const dataBefore = () => Buffer.from(fs.readFileSync(path.join(dir, DATA_FILE)));

  it("rewrites the meta (new time, same validators), leaves the data file byte for byte, leaves no temporary file", async () => {
    const cache = createCache(dir);
    await cache.write(BYTES, metaFor(BYTES, V1, NOW));
    const before = dataBefore();
    const later = { ...metaFor(BYTES, V1, NOW), fetchedAt: NOW + 5 * 60 * 1000 };
    expect(await cache.touch(later)).toBe(true);
    const back = await cache.read();
    expect(back!.meta).toEqual(later);
    expect(back!.meta.etag).toBe('"v1"');
    expect(Buffer.from(back!.bytes).equals(before)).toBe(true);
    expect(files()).toEqual([DATA_FILE, META_FILE]);
  });

  it.each(["writeFile", "rename"] as const)("%s failing: false, the old meta stays, no temporary file", async (op) => {
    await createCache(dir).write(BYTES, metaFor(BYTES, V1, NOW));
    const later = { ...metaFor(BYTES, V1, NOW), fetchedAt: NOW + 1000 };
    expect(await createCache(dir, failOn(op)).touch(later)).toBe(false);
    expect((await createCache(dir).read())!.meta.fetchedAt).toBe(NOW);
    expect(leftovers()).toEqual([]);
    expect(warned().some((l) => l.includes("spoolmandb.cache_write_failed"))).toBe(true);
  });

  it("a half-written meta file never replaces the old one", async () => {
    await createCache(dir).write(BYTES, metaFor(BYTES, V1, NOW));
    const ops = {
      ...real,
      writeFile: async (p: string, data: string) => {
        await real.writeFile(p, data.slice(0, 7));
        throw Object.assign(new Error("injected failure"), { code: "EIO" });
      },
    } as unknown as FsOps;
    expect(await createCache(dir, ops).touch({ ...metaFor(BYTES, V1, NOW), fetchedAt: NOW + 1000 })).toBe(false);
    expect((await createCache(dir).read())!.meta.fetchedAt).toBe(NOW);
    expect(leftovers()).toEqual([]);
  });

  it("a failing clean-up does not turn the answer into a throw", async () => {
    await createCache(dir).write(BYTES, metaFor(BYTES, V1, NOW));
    const ops = { ...failOn("writeFile"), rm: () => Promise.reject(new Error("cannot remove")) } as FsOps;
    await expect(createCache(dir, ops).touch(metaFor(BYTES, V1, NOW + 1))).resolves.toBe(false);
  });

  it("a missing folder: false, nothing is created", async () => {
    expect(await createCache(dir).touch(metaFor(BYTES, V1, NOW))).toBe(false);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("no folder (an in-memory database)", () => {
  it("write and touch are false, read is null, nothing touches the disk", async () => {
    const cache = createCache(null);
    expect(await cache.write(BYTES, metaFor(BYTES, V1, NOW))).toBe(false);
    expect(await cache.touch(metaFor(BYTES, V1, NOW))).toBe(false);
    expect(await cache.read()).toBeNull();
    expect(fs.readdirSync(tmp)).toEqual([]);
  });
});

describe("the meta type", () => {
  it("is what the file holds: five keys", () => {
    const m: CacheMeta = metaFor(BYTES, V1, NOW);
    expect(Object.keys(m).sort()).toEqual(["etag", "fetchedAt", "lastModified", "sha256", "size"]);
  });
});
