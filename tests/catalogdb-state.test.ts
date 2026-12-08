// The state machine of the catalogue (src/server/catalogdb/state.ts): the downloader is a table of stand-in answers, the cache is
// the real one in a temporary folder, the clock is a variable the test moves. No network, no real waiting.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_TTL_MS,
  DATA_FILE,
  META_FILE,
  createCache,
  metaFor,
  sha256Hex,
  type CatalogCache,
  type FsOps,
} from "@/server/catalogdb/cache";
import type { FetchLike } from "@/server/catalogdb/fetch";
import { DEFAULT_RETRY_MS, createCatalog } from "@/server/catalogdb/state";
import { enc, jsonResponse, sent, tableFetch } from "./catalogdb-helpers";

const URL1 = "https://catalog.example.test/filaments.json";
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

/** A list of `n` valid entries named by `tag` (ids differ between tags, so two lists are told apart by their ids). */
const listOf = (n: number, tag = "a"): string =>
  JSON.stringify(
    Array.from({ length: n }, (_, i) => ({ id: `${tag}-${i}`, manufacturer: "Maker", name: `Item ${i}`, material: "PLA", weight: 1000 })),
  );
const ids = (s: { index: { entries: readonly { id: string }[] } }) => s.index.entries.map((e) => e.id).sort();

let tmp: string;
let dir: string;
let clock: number;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "catalogdb-state-"));
  dir = path.join(tmp, "cache", "spoolmandb");
  clock = NOW;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const warned = () => vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
const leftovers = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")) : []);
const diskMeta = () => JSON.parse(fs.readFileSync(path.join(dir, META_FILE), "utf8")) as { fetchedAt: number; etag: string | null };

/** A catalogue over `answers` (one stand-in answer per request, the last repeats) and the real cache in the temporary folder. */
function setup(
  answers: (() => Response | Promise<Response>)[],
  over: { cache?: CatalogCache; url?: string; retryMs?: number; ttlMs?: number } = {},
) {
  let i = 0;
  const { fetchLike, calls } = tableFetch({ [URL1]: () => answers[Math.min(i++, answers.length - 1)]() });
  const cache = over.cache ?? createCache(dir);
  const catalog = createCatalog({
    url: over.url ?? URL1,
    fetch: fetchLike,
    cache,
    now: () => clock,
    retryMs: over.retryMs,
    ttlMs: over.ttlMs,
  });
  return { catalog, calls, cache };
}
const ok =
  (body: string, headers: Record<string, string> = { etag: '"v1"' }) =>
  () =>
    jsonResponse(body, headers);
const notModified = () => new Response(null, { status: 304 });
const serverError = () => new Response("boom", { status: 500 });

/** Puts a copy on disk (as an earlier process would have left it), fetched `ageMs` before the clock. */
async function seedDisk(
  body: string,
  ageMs: number,
  validators: { etag: string | null; lastModified: string | null } = { etag: '"old"', lastModified: null },
) {
  const bytes = enc(body);
  await createCache(dir).write(bytes, metaFor(bytes, validators, clock - ageMs));
}

describe("a first download", () => {
  it("is ok: the list is searchable, the copy is on disk with its validators, one request without validators", async () => {
    const { catalog, calls } = setup([ok(listOf(3))]);
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW, reason: null, dropped: 0 });
    expect(ids(s)).toEqual(["a-0", "a-1", "a-2"]);
    expect(calls).toHaveLength(1);
    expect(sent(calls[0].init)["If-None-Match"]).toBeUndefined();
    const back = await createCache(dir).read();
    expect(back!.meta).toEqual(metaFor(enc(listOf(3)), { etag: '"v1"', lastModified: null }, NOW));
    expect(leftovers()).toEqual([]);
  });

  it("entries that failed validation are counted in `dropped` and logged as numbers only", async () => {
    const body = JSON.stringify([
      { id: "good-1", manufacturer: "Maker", name: "SECRET-NAME-1" },
      { id: "good-2", manufacturer: "Maker", name: "Two" },
      { id: "good-3", manufacturer: "Maker", name: "Three" },
      { id: "", name: "SECRET-NAME-2" },
    ]);
    const s = await setup([ok(body)]).catalog.load();
    expect(s).toMatchObject({ status: "ok", dropped: 1 });
    expect(ids(s)).toEqual(["good-1", "good-2", "good-3"]);
    const line = warned().find((l) => l.includes("spoolmandb.entries_dropped"));
    expect(line).toBeDefined();
    expect(warned().join("\n")).not.toContain("SECRET-NAME");
  });

  it("a state is a plain answer: the catalogue never throws when asked", async () => {
    const { catalog } = setup([ok(listOf(2))]);
    await expect(catalog.load()).resolves.toBeDefined();
    await expect(catalog.load({ refresh: true })).resolves.toBeDefined();
  });
});

describe("freshness: 24 hours", () => {
  it("a list younger than 24 hours is answered from memory, with no request", async () => {
    const { catalog, calls } = setup([ok(listOf(2))]);
    await catalog.load();
    clock = NOW + CACHE_TTL_MS - 1;
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW });
    expect(calls).toHaveLength(1);
  });

  it("from exactly 24 hours the next call asks again, conditionally", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified]);
    await catalog.load();
    clock = NOW + CACHE_TTL_MS;
    const s = await catalog.load();
    expect(calls).toHaveLength(2);
    expect(sent(calls[1].init)["If-None-Match"]).toBe('"v1"');
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW + CACHE_TTL_MS });
  });

  it("a fresh copy on disk is used without any request (a restart does not download again)", async () => {
    await seedDisk(listOf(4, "disk"), 3 * HOUR);
    const { catalog, calls } = setup([ok(listOf(1))]);
    const s = await catalog.load();
    expect(calls).toHaveLength(0);
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW - 3 * HOUR });
    expect(ids(s)).toHaveLength(4);
  });

  it("an expired copy on disk is revalidated with its ETag; a 304 keeps it and moves the time, in memory and on disk", async () => {
    await seedDisk(listOf(4, "disk"), 25 * HOUR);
    const { catalog, calls } = setup([notModified]);
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(sent(calls[0].init)["If-None-Match"]).toBe('"old"');
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW, reason: null });
    expect(ids(s)).toHaveLength(4);
    expect(diskMeta().fetchedAt).toBe(NOW);
    expect(diskMeta().etag).toBe('"old"');
    // the data file was not rewritten and still matches its meta
    expect((await createCache(dir).read())!.meta.sha256).toBe(sha256Hex(enc(listOf(4, "disk"))));
    expect(leftovers()).toEqual([]);
  });

  it("a 304 keeps the very same index (the list is not processed again)", async () => {
    const { catalog } = setup([ok(listOf(2)), notModified]);
    const first = await catalog.load();
    clock = NOW + 30 * HOUR;
    const second = await catalog.load();
    expect(second.index).toBe(first.index);
    expect(second.fetchedAt).toBe(NOW + 30 * HOUR);
  });

  it("a copy dated in the future is not fresh: it is asked again", async () => {
    await seedDisk(listOf(2, "future"), -2 * HOUR);
    const { catalog, calls } = setup([notModified]);
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(s.status).toBe("ok");
  });

  it("a shorter time to live is honoured", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified], { ttlMs: 1000 });
    await catalog.load();
    clock = NOW + 999;
    await catalog.load();
    expect(calls).toHaveLength(1);
    clock = NOW + 1000;
    await catalog.load();
    expect(calls).toHaveLength(2);
  });
});

describe("refresh: true", () => {
  it("skips the freshness check, but still asks conditionally", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified]);
    await catalog.load();
    clock = NOW + 1000;
    const s = await catalog.load({ refresh: true });
    expect(calls).toHaveLength(2);
    expect(sent(calls[1].init)["If-None-Match"]).toBe('"v1"');
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW + 1000 });
  });

  it("a new list replaces the old one", async () => {
    const { catalog } = setup([ok(listOf(2, "old")), ok(listOf(3, "new"), { etag: '"v2"' })]);
    await catalog.load();
    clock = NOW + 1000;
    const s = await catalog.load({ refresh: true });
    expect(ids(s)).toEqual(["new-0", "new-1", "new-2"]);
    expect(diskMeta().etag).toBe('"v2"');
  });

  it("skips the wait after a failure", async () => {
    const { catalog, calls } = setup([serverError, ok(listOf(2))]);
    expect((await catalog.load()).status).toBe("unavailable");
    clock = NOW + 1000;
    const s = await catalog.load({ refresh: true });
    expect(calls).toHaveLength(2);
    expect(s.status).toBe("ok");
  });

  it("a plain call after a refresh is the normal one (the option is per call)", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified]);
    await catalog.load();
    await catalog.load({ refresh: true });
    await catalog.load();
    expect(calls).toHaveLength(2);
  });
});

describe("a failed download", () => {
  it("without any copy: unavailable, an empty list, the reason, and the status of the answer is not an error", async () => {
    const { catalog } = setup([serverError]);
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "unavailable", fetchedAt: null, reason: "http-status", dropped: 0 });
    expect(s.index.entries).toHaveLength(0);
  });

  it("with an expired copy on disk (stale-if-error): stale, the old list with its date", async () => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR);
    const { catalog } = setup([serverError]);
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "stale", fetchedAt: NOW - 30 * HOUR, reason: "http-status" });
    expect(ids(s)).toHaveLength(4);
    // the disk copy was not touched by the failure
    expect(diskMeta().fetchedAt).toBe(NOW - 30 * HOUR);
  });

  it("with a list in memory (a later day): stale, and it recovers on the next good answer", async () => {
    const { catalog } = setup([ok(listOf(2, "one")), serverError, ok(listOf(3, "two"))], { retryMs: 1000 });
    await catalog.load();
    clock = NOW + 25 * HOUR;
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "stale", fetchedAt: NOW });
    expect(ids(s)).toEqual(["one-0", "one-1"]);
    clock += 1000;
    const r = await catalog.load();
    expect(r).toMatchObject({ status: "ok", reason: null });
    expect(ids(r)).toEqual(["two-0", "two-1", "two-2"]);
  });

  it("a request that never answers is a timeout state, not a hang", async () => {
    const fetchLike: FetchLike = () => new Promise<Response>(() => undefined);
    const catalog = createCatalog({
      url: URL1,
      fetch: fetchLike,
      cache: createCache(dir),
      now: () => clock,
      limits: { headersMs: 30, totalMs: 1000 },
    });
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "unavailable", reason: "timeout" });
  });

  it("a request that throws is the network state", async () => {
    const fetchLike: FetchLike = () => Promise.reject(new Error("ECONNREFUSED internal-host.example.test"));
    const catalog = createCatalog({ url: URL1, fetch: fetchLike, cache: createCache(dir), now: () => clock });
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "unavailable", reason: "network" });
    expect(warned().join("\n")).not.toContain("internal-host");
  });

  it("an address that is not allowed (http to a public host) is unavailable with the bad-url reason, and nothing is requested", async () => {
    const { catalog, calls } = setup([ok(listOf(2))], { url: "http://catalog.example.test/f.json" });
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "unavailable", reason: "bad-url" });
    expect(calls).toHaveLength(0);
  });

  it("a 304 to a request that carried no validators (the copy held has none) is a failure, the copy stays: stale", async () => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR, { etag: null, lastModified: null });
    const { catalog, calls } = setup([notModified]);
    const s = await catalog.load();
    expect(sent(calls[0].init)["If-None-Match"]).toBeUndefined();
    expect(s).toMatchObject({ status: "stale", reason: "http-status", fetchedAt: NOW - 30 * HOUR });
    expect(ids(s)).toHaveLength(4);
  });

  it("the reason is logged, the address is not", async () => {
    await setup([serverError]).catalog.load();
    const line = warned().find((l) => l.includes("spoolmandb.refresh_failed"));
    expect(line).toBeDefined();
    expect(line).toContain("http-status");
    expect(warned().join("\n")).not.toContain("catalog.example.test");
  });
});

describe("the wait after a failure (negative cache)", () => {
  it("within the wait no new request is made, and the answer is still the failure", async () => {
    const { catalog, calls } = setup([serverError, ok(listOf(2))]);
    await catalog.load();
    clock = NOW + DEFAULT_RETRY_MS - 1;
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(s).toMatchObject({ status: "unavailable", reason: "http-status" });
  });

  it("at the end of the wait the next call asks again", async () => {
    const { catalog, calls } = setup([serverError, ok(listOf(2))]);
    await catalog.load();
    clock = NOW + DEFAULT_RETRY_MS;
    const s = await catalog.load();
    expect(calls).toHaveLength(2);
    expect(s.status).toBe("ok");
  });

  it("the default wait is a minute, and a given wait is honoured", async () => {
    expect(DEFAULT_RETRY_MS).toBe(60_000);
    const { catalog, calls } = setup([serverError, serverError], { retryMs: 5000 });
    await catalog.load();
    clock = NOW + 4999;
    await catalog.load();
    expect(calls).toHaveLength(1);
    clock = NOW + 5000;
    await catalog.load();
    expect(calls).toHaveLength(2);
  });

  it("waiting does not drop the list that is held: it stays searchable, stale", async () => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR);
    const { catalog, calls } = setup([serverError]);
    await catalog.load();
    clock = NOW + 1000;
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(s.status).toBe("stale");
    expect(ids(s)).toHaveLength(4);
  });

  it("a clock that moved back does not freeze the wait: the failure is tried again", async () => {
    const { catalog, calls } = setup([serverError, ok(listOf(2))]);
    await catalog.load();
    clock = NOW - 5 * HOUR;
    await catalog.load();
    expect(calls).toHaveLength(2);
  });

  // The wait of an uncleared failure would block a request that is otherwise due, so these cells make a request due INSIDE the
  // wait of the earlier failure (a short time to live, a long wait) and count the requests.
  it("a good answer clears the failure: the next due request is made, not held back by the old failure", async () => {
    const { catalog, calls } = setup([ok(listOf(2, "a")), serverError, ok(listOf(2, "b")), serverError], { ttlMs: 1000, retryMs: 10_000 });
    await catalog.load();
    clock = NOW + 1000;
    expect((await catalog.load()).status).toBe("stale"); // failure at +1000
    clock = NOW + 1001;
    expect(ids(await catalog.load({ refresh: true }))).toEqual(["b-0", "b-1"]); // a good answer
    clock = NOW + 2001; // due again, still inside the wait of the failure at +1000
    expect((await catalog.load()).status).toBe("stale");
    expect(calls).toHaveLength(4);
  });

  it("a 304 clears the failure the same way", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), serverError, notModified, serverError], { ttlMs: 1000, retryMs: 10_000 });
    await catalog.load();
    clock = NOW + 1000;
    expect((await catalog.load()).status).toBe("stale");
    clock = NOW + 1001;
    expect((await catalog.load({ refresh: true })).status).toBe("ok");
    clock = NOW + 2001;
    expect((await catalog.load()).status).toBe("stale");
    expect(calls).toHaveLength(4);
  });
});

describe("a file that is not a catalogue", () => {
  const bad: [string, string | Uint8Array, string][] = [
    ["not JSON", "<html>sorry</html>", "not-json"],
    ["bytes that are not UTF-8", new Uint8Array([0x5b, 0xff, 0xfe, 0x5d]), "not-json"],
    [
      "a valid list with one byte that is not UTF-8 inside a name",
      new Uint8Array([...enc('[{"id":"x1","name":"'), 0xff, ...enc('"},{"id":"x2"},{"id":"x3"}]')]),
      "not-json",
    ],
    ["a JSON object, not a list", '{"id":"x"}', "not-array"],
    ["an empty list", "[]", "empty"],
    ["a list of which half is unusable", JSON.stringify([{ id: "ok-1" }, { id: "" }]), "too-many-invalid"],
  ];

  it.each(bad)("%s, with no earlier copy: invalid, an empty list, nothing is cached", async (_n, body, reason) => {
    const s = await setup([() => jsonResponse(body)]).catalog.load();
    expect(s).toMatchObject({ status: "invalid", reason, fetchedAt: null });
    expect(s.index.entries).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, DATA_FILE))).toBe(false);
  });

  it.each(bad)("%s, with an earlier copy: invalid, but the earlier list stays searchable and on disk", async (_n, body, reason) => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR);
    const s = await setup([() => jsonResponse(body)]).catalog.load();
    expect(s).toMatchObject({ status: "invalid", reason, fetchedAt: NOW - 30 * HOUR });
    expect(ids(s)).toHaveLength(4);
    expect((await createCache(dir).read())!.meta.etag).toBe('"old"');
  });

  it("the refusal is logged without content", async () => {
    await setup([() => jsonResponse('{"secret-looking-key":"SECRET-VALUE"}')]).catalog.load();
    const all = warned().join("\n");
    expect(all).toContain("spoolmandb.file_refused");
    expect(all).not.toContain("SECRET-VALUE");
  });

  it("a parse failure is logged by its kind, never with the text the parser quotes", async () => {
    await setup([() => jsonResponse('{"k": SECRET-VALUE')]).catalog.load();
    const all = warned().join("\n");
    expect(all).toContain("spoolmandb.parse_failed");
    expect(all).not.toContain("SECRET-VALUE");
  });

  it("is not asked again within the wait, and a good file afterwards replaces the state", async () => {
    const { catalog, calls } = setup([() => jsonResponse("[]"), ok(listOf(2, "fixed"))]);
    expect((await catalog.load()).status).toBe("invalid");
    expect((await catalog.load()).status).toBe("invalid");
    expect(calls).toHaveLength(1);
    clock = NOW + DEFAULT_RETRY_MS;
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "ok", reason: null });
    expect(ids(s)).toEqual(["fixed-0", "fixed-1"]);
  });

  it("a bad file that arrives after a good one keeps the good one (and says invalid until a good one comes)", async () => {
    const { catalog } = setup([ok(listOf(2, "good")), () => jsonResponse("{}")]);
    await catalog.load();
    clock = NOW + 1000;
    const s = await catalog.load({ refresh: true });
    expect(s).toMatchObject({ status: "invalid", fetchedAt: NOW });
    expect(ids(s)).toEqual(["good-0", "good-1"]);
  });
});

describe("disabled", () => {
  it.each(["", " ", "   \t ", "off", "OFF", "  Off \t"])("the address %j: disabled, no request, the disk is never touched", async (url) => {
    const cache = createCache(dir);
    const spies = [vi.spyOn(cache, "read"), vi.spyOn(cache, "write"), vi.spyOn(cache, "touch")];
    const { catalog, calls } = setup([ok(listOf(2))], { url, cache });
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "disabled", fetchedAt: null, reason: null, dropped: 0 });
    expect(s.index.entries).toHaveLength(0);
    expect((await catalog.load({ refresh: true })).status).toBe("disabled");
    expect(calls).toHaveLength(0);
    spies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("a copy that is on disk is ignored while disabled", async () => {
    await seedDisk(listOf(4, "disk"), HOUR);
    const s = await setup([ok(listOf(1))], { url: "" }).catalog.load();
    expect(s.status).toBe("disabled");
    expect(s.index.entries).toHaveLength(0);
  });
});

describe("one request at a time", () => {
  it("simultaneous calls share one request and one answer", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { catalog, calls } = setup([
      async () => {
        await gate;
        return jsonResponse(listOf(3));
      },
    ]);
    const all = [catalog.load(), catalog.load(), catalog.load({ refresh: true })];
    release();
    const states = await Promise.all(all);
    expect(calls).toHaveLength(1);
    expect(states[0]).toBe(states[1]);
    expect(states[2]).toBe(states[0]);
    expect(states[0].status).toBe("ok");
  });

  it("a call after the run is over starts a new one when it must", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified]);
    await catalog.load();
    await catalog.load({ refresh: true });
    expect(calls).toHaveLength(2);
  });

  it("the disk copy is read once per process, not on every call", async () => {
    const cache = createCache(dir);
    const read = vi.spyOn(cache, "read");
    const { catalog } = setup([serverError], { cache, retryMs: 0 });
    await catalog.load();
    await catalog.load({ refresh: true });
    await catalog.load({ refresh: true });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("two catalogues with the same disk do not share state (each holds its own list)", async () => {
    const one = setup([ok(listOf(2, "one"))]).catalog;
    const two = setup([ok(listOf(3, "two"))], { cache: createCache(path.join(tmp, "other")) }).catalog;
    expect(ids(await one.load())).toEqual(["one-0", "one-1"]);
    expect(ids(await two.load())).toEqual(["two-0", "two-1", "two-2"]);
  });
});

describe("the disk", () => {
  it("a damaged data file is no copy: the list is downloaded", async () => {
    await seedDisk(listOf(4, "disk"), HOUR);
    fs.writeFileSync(path.join(dir, DATA_FILE), "[{broken");
    const { catalog, calls } = setup([ok(listOf(2, "net"))]);
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(sent(calls[0].init)["If-None-Match"]).toBeUndefined();
    expect(ids(s)).toEqual(["net-0", "net-1"]);
    // and the download repaired the copy
    expect(ids({ index: { entries: JSON.parse(fs.readFileSync(path.join(dir, DATA_FILE), "utf8")) } })).toEqual(["net-0", "net-1"]);
  });

  it("a damaged meta file is no copy either", async () => {
    await seedDisk(listOf(4, "disk"), HOUR);
    fs.writeFileSync(path.join(dir, META_FILE), "garbage");
    const { catalog, calls } = setup([ok(listOf(2, "net"))]);
    expect(ids(await catalog.load())).toEqual(["net-0", "net-1"]);
    expect(calls).toHaveLength(1);
  });

  it("a copy whose hash matches but whose content is not a catalogue is no copy: the list is downloaded", async () => {
    await seedDisk("[]", HOUR);
    const { catalog, calls } = setup([ok(listOf(2, "net"))]);
    const s = await catalog.load();
    expect(calls).toHaveLength(1);
    expect(sent(calls[0].init)["If-None-Match"]).toBeUndefined();
    expect(s.status).toBe("ok");
  });

  it("a damaged copy and no network: unavailable (nothing is served from a damaged file)", async () => {
    await seedDisk(listOf(4, "disk"), HOUR);
    fs.writeFileSync(path.join(dir, DATA_FILE), "[{broken");
    const s = await setup([serverError]).catalog.load();
    expect(s.status).toBe("unavailable");
    expect(s.index.entries).toHaveLength(0);
  });

  it("a folder that cannot be written: the list works from memory and is not downloaded again", async () => {
    fs.mkdirSync(path.join(tmp, "cache"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "cache", "spoolmandb"), "i am a file");
    const { catalog, calls } = setup([ok(listOf(3))]);
    const first = await catalog.load();
    expect(first).toMatchObject({ status: "ok" });
    expect(ids(first)).toHaveLength(3);
    expect((await catalog.load()).index).toBe(first.index);
    expect(calls).toHaveLength(1);
    expect(warned().some((l) => l.includes("spoolmandb.cache_write_failed"))).toBe(true);
  });

  it("no folder at all (an in-memory database): memory only, a 304 works too", async () => {
    const { catalog, calls } = setup([ok(listOf(2)), notModified], { cache: createCache(null) });
    await catalog.load();
    clock = NOW + 30 * HOUR;
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW + 30 * HOUR });
    expect(calls).toHaveLength(2);
  });

  it("a 304 whose meta cannot be written is still ok in memory", async () => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR);
    const failingMeta = { ...fsp, writeFile: () => Promise.reject(new Error("read-only")) } as unknown as FsOps;
    const { catalog } = setup([notModified], { cache: createCache(dir, failingMeta) });
    const s = await catalog.load();
    expect(s).toMatchObject({ status: "ok", fetchedAt: NOW });
    expect(diskMeta().fetchedAt).toBe(NOW - 30 * HOUR);
    expect(leftovers()).toEqual([]);
  });

  it("an interrupted write does not damage the earlier copy, and the new list is used from memory", async () => {
    await seedDisk(listOf(4, "disk"), 30 * HOUR);
    let renames = 0;
    const ops = {
      ...fsp,
      rename: (...a: Parameters<typeof fsp.rename>) => (++renames === 1 ? Promise.reject(new Error("killed")) : fsp.rename(...a)),
    } as FsOps;
    const { catalog } = setup([ok(listOf(2, "new"))], { cache: createCache(dir, ops) });
    const s = await catalog.load();
    expect(ids(s)).toEqual(["new-0", "new-1"]);
    expect(s.status).toBe("ok");
    const onDisk = await createCache(dir).read();
    expect(onDisk!.meta.etag).toBe('"old"');
    expect(ids({ index: { entries: JSON.parse(Buffer.from(onDisk!.bytes).toString("utf8")) } })).toHaveLength(4);
    expect(leftovers()).toEqual([]);
  });
});

describe("the safety net: whatever goes wrong stays a state", () => {
  const exploding = (over: Partial<Record<"read" | "write" | "touch", () => Promise<never>>>): CatalogCache => {
    const real = createCache(dir);
    return { ...real, ...over } as unknown as CatalogCache;
  };
  const boom = () => Promise.reject(new Error("unexpected /home/x/path"));

  it("a cache that throws on read: unavailable, not a throw, and the error's text is not logged", async () => {
    const { catalog } = setup([ok(listOf(2))], { cache: exploding({ read: boom }) });
    const s = await catalog.load();
    expect(s.status).toBe("unavailable");
    expect(warned().join("\n")).not.toContain("/home/x");
    expect(warned().some((l) => l.includes("spoolmandb.state_failed"))).toBe(true);
  });

  it("after such a failure the next call works (the run is not stuck)", async () => {
    let first = true;
    const cache = exploding({ read: () => (first ? ((first = false), boom()) : Promise.resolve(null as never)) });
    const { catalog } = setup([ok(listOf(2))], { cache });
    expect((await catalog.load()).status).toBe("unavailable");
    expect((await catalog.load()).status).toBe("ok");
  });

  it("a cache that throws on write: the list is still given (stale if it was held, else unavailable), never a throw", async () => {
    const { catalog } = setup([ok(listOf(2))], { cache: exploding({ write: boom }) });
    await expect(catalog.load()).resolves.toMatchObject({ status: expect.stringMatching(/^(stale|unavailable)$/) });
  });
});
