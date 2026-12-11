// The downloader of the SpoolmanDB catalogue (src/server/catalogdb/fetch.ts). The cells use an injected fetch, so no
// request leaves the machine; the few cells that need the real fetch (streaming decode, manual redirect, real abort)
// talk to a server the test starts itself on 127.0.0.1.
import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOWNLOAD_LIMITS, checkCatalogUrl, createDownloader, downloadCatalog, type FetchLike } from "@/server/catalogdb/fetch";
import { enc, jsonResponse, sent, streamResponse, tableFetch } from "./catalogdb-helpers";

const URL1 = "https://catalog.example/filaments.json";
const BODY = '[{"id":"a"}]';
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

afterEach(() => vi.restoreAllMocks());

describe("the global fetch is blocked in the tests", () => {
  it("rejects, so a stray network call fails the test (an unhandled one fails the run)", async () => {
    await expect(fetch("https://catalog.example/")).rejects.toThrow(/disabled in the tests/);
  });
});

describe("the limits", () => {
  it("are the documented ones", () => {
    expect(DOWNLOAD_LIMITS).toEqual({ headersMs: 5_000, totalMs: 15_000, maxBytes: 25 * 1024 * 1024, maxRedirects: 3 });
  });
});

describe("checkCatalogUrl: https, or http on the loopback only", () => {
  it.each([
    "https://donkie.github.io/SpoolmanDB/filaments.json",
    "https://catalog.example:8443/x.json",
    "http://127.0.0.1:3000/filaments.json",
    "http://127.5.6.7/f.json",
    "http://localhost:4010/f.json",
    "http://[::1]:4010/f.json",
    "  https://catalog.example/f.json  ",
  ])("accepts %s", (u) => expect(checkCatalogUrl(u)).not.toBeNull());

  it.each([
    "",
    "   ",
    "not a url",
    "http://catalog.example/f.json",
    "http://10.0.0.5/f.json",
    "http://192.168.1.2/f.json",
    "http://127.0.0.1.evil.example/f.json",
    "ftp://catalog.example/f.json",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:pass@catalog.example/f.json",
    "https://user@catalog.example/f.json",
    "http://user:pass@127.0.0.1/f.json",
    "//catalog.example/f.json",
  ])("rejects %j", (u) => expect(checkCatalogUrl(u)).toBeNull());
});

describe("downloadCatalog: a plain download", () => {
  it("returns the bytes and the validators, and sends a plain GET that does not follow redirects by itself", async () => {
    const { fetchLike, calls } = tableFetch({
      [URL1]: () => jsonResponse(BODY, { etag: '"abc"', "last-modified": "Wed, 18 Nov 2026 16:06:42 GMT" }),
    });
    const r = await downloadCatalog(URL1, { fetch: fetchLike });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(decode(r.bytes)).toBe(BODY);
    expect(r.etag).toBe('"abc"');
    expect(r.lastModified).toBe("Wed, 18 Nov 2026 16:06:42 GMT");
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("GET");
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(sent(calls[0].init)).toEqual({ Accept: "application/json" });
  });

  it("a response with no validators gives null for both", async () => {
    const { fetchLike } = tableFetch({ [URL1]: () => jsonResponse(BODY) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toMatchObject({ kind: "ok", etag: null, lastModified: null });
  });

  it("a validator that is not printable ASCII is dropped (never stored, never sent back)", async () => {
    const { fetchLike } = tableFetch({ [URL1]: () => jsonResponse(BODY, { etag: "x".repeat(300) }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toMatchObject({ kind: "ok", etag: null });
  });

  it("an address that is not allowed makes no request at all", async () => {
    const fetchLike = vi.fn<FetchLike>();
    for (const u of ["", "http://catalog.example/f.json", "ftp://x/y", "https://u:p@catalog.example/"]) {
      expect(await downloadCatalog(u, { fetch: fetchLike })).toEqual({ kind: "error", reason: "bad-url" });
    }
    expect(fetchLike).not.toHaveBeenCalled();
  });
});

describe("downloadCatalog: the conditional request", () => {
  const send = async (conditional?: { etag?: string | null; lastModified?: string | null }) => {
    const { fetchLike, calls } = tableFetch({ [URL1]: () => jsonResponse(BODY) });
    await downloadCatalog(URL1, { fetch: fetchLike, conditional });
    return sent(calls[0].init);
  };

  it("sends If-None-Match and If-Modified-Since when it holds a copy", async () => {
    expect(await send({ etag: '"abc"', lastModified: "Wed, 18 Nov 2026 16:06:42 GMT" })).toEqual({
      Accept: "application/json",
      "If-None-Match": '"abc"',
      "If-Modified-Since": "Wed, 18 Nov 2026 16:06:42 GMT",
    });
  });

  it("sends only the validator it has", async () => {
    expect(await send({ etag: '"abc"', lastModified: null })).toEqual({ Accept: "application/json", "If-None-Match": '"abc"' });
    expect(await send({ lastModified: "Wed, 18 Nov 2026 16:06:42 GMT" })).toEqual({
      Accept: "application/json",
      "If-Modified-Since": "Wed, 18 Nov 2026 16:06:42 GMT",
    });
    expect(await send({})).toEqual({ Accept: "application/json" });
    expect(await send()).toEqual({ Accept: "application/json" });
  });

  it.each([["x\r\nInjected: 1"], ["tab\there"], [""], ["é"], ["y".repeat(257)]])("never sends the damaged validator %j", async (bad) => {
    expect(await send({ etag: bad, lastModified: bad })).toEqual({ Accept: "application/json" });
  });

  it("a 304 to a conditional request is not-modified", async () => {
    const { fetchLike } = tableFetch({ [URL1]: () => new Response(null, { status: 304 }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike, conditional: { etag: '"abc"' } })).toEqual({ kind: "not-modified" });
    expect(await downloadCatalog(URL1, { fetch: fetchLike, conditional: { lastModified: "Wed, 18 Nov 2026 16:06:42 GMT" } })).toEqual({
      kind: "not-modified",
    });
  });

  it("a 304 to a plain request is an error: there is no copy it could confirm", async () => {
    const { fetchLike } = tableFetch({ [URL1]: () => new Response(null, { status: 304 }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "http-status", status: 304 });
    expect(await downloadCatalog(URL1, { fetch: fetchLike, conditional: { etag: "\u0001" } })).toEqual({
      kind: "error",
      reason: "http-status",
      status: 304,
    });
  });
});

describe("downloadCatalog: the status", () => {
  it.each([500, 502, 503, 404, 403, 429, 401])("%i is an http-status error carrying the status", async (status) => {
    const { fetchLike } = tableFetch({ [URL1]: () => new Response("nope", { status, headers: { "content-type": "application/json" } }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "http-status", status });
  });

  it.each([201, 202, 203, 206])("%i is not accepted: only exactly 200 is a whole catalogue (a 206 is a cut-off body)", async (status) => {
    const { fetchLike } = tableFetch({ [URL1]: () => new Response(BODY, { status, headers: { "content-type": "application/json" } }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "http-status", status });
  });

  it("an error body is released, not read", async () => {
    const { res, probe } = streamResponse([enc("x")], { status: 500 });
    const { fetchLike } = tableFetch({ [URL1]: () => res });
    await downloadCatalog(URL1, { fetch: fetchLike });
    expect(probe.cancelled).toBe(true);
  });
});

describe("downloadCatalog: the content type", () => {
  const run = async (contentType: string | null) => {
    const headers: Record<string, string> = {};
    const res = new Response(BODY, { status: 200, headers });
    res.headers.delete("content-type");
    if (contentType !== null) res.headers.set("content-type", contentType);
    const { fetchLike } = tableFetch({ [URL1]: () => res });
    return downloadCatalog(URL1, { fetch: fetchLike });
  };

  it.each([
    "application/json",
    "application/json; charset=utf-8",
    "APPLICATION/JSON",
    "Application/Json;charset=UTF-8",
    " application/json ",
  ])("accepts %j", async (ct) => expect((await run(ct)).kind).toBe("ok"));

  it.each([
    "text/html",
    "text/plain",
    "text/json",
    "application/jsonx",
    "application/xml",
    "application/json-seq",
    "image/png",
    "",
    "json",
  ])("rejects %j", async (ct) => expect(await run(ct)).toEqual({ kind: "error", reason: "bad-content-type" }));

  it("rejects a response with no content type", async () => {
    expect(await run(null)).toEqual({ kind: "error", reason: "bad-content-type" });
  });
});

describe("downloadCatalog: the size cap counts the stream", () => {
  const withCap = async (res: Response, maxBytes = 1000) => {
    const { fetchLike } = tableFetch({ [URL1]: () => res });
    return downloadCatalog(URL1, { fetch: fetchLike, maxBytes });
  };

  it("exactly the cap is accepted, one byte more is too large (also when it arrives in several chunks)", async () => {
    const exact = await withCap(streamResponse([new Uint8Array(600), new Uint8Array(400)]).res);
    expect(exact.kind).toBe("ok");
    if (exact.kind === "ok") expect(exact.bytes.byteLength).toBe(1000);
    const over = streamResponse([new Uint8Array(600), new Uint8Array(401)]);
    expect(await withCap(over.res)).toEqual({ kind: "error", reason: "too-large" });
    expect(over.probe.cancelled).toBe(true);
  });

  it("a stream with no Content-Length that never ends stops at the cap and is cancelled", async () => {
    const endless = streamResponse([new Uint8Array(300)], { endless: true });
    expect(await withCap(endless.res)).toEqual({ kind: "error", reason: "too-large" });
    expect(endless.probe.cancelled).toBe(true);
    expect(endless.probe.pulled).toBeLessThan(10);
  });

  it("a Content-Length over the cap is refused up front and the body is released", async () => {
    const big = streamResponse([new Uint8Array(10)], { headers: { "content-length": "5000" } });
    expect(await withCap(big.res)).toEqual({ kind: "error", reason: "too-large" });
    expect(big.probe.cancelled).toBe(true);
  });

  it("a Content-Length that lies (small, but the body is large) does not get the body through", async () => {
    const liar = streamResponse([new Uint8Array(900), new Uint8Array(900)], { headers: { "content-length": "10" } });
    expect(await withCap(liar.res)).toEqual({ kind: "error", reason: "too-large" });
    expect(liar.probe.cancelled).toBe(true);
  });

  it("an empty body is an error, not an empty catalogue", async () => {
    expect(await withCap(jsonResponse(""))).toEqual({ kind: "error", reason: "empty-body" });
    expect(await withCap(new Response(null, { status: 200, headers: { "content-type": "application/json" } }))).toEqual({
      kind: "error",
      reason: "empty-body",
    });
  });

  it("the default cap is 25 MiB: a 25 MiB body passes, one byte more does not", async () => {
    const cap = 25 * 1024 * 1024;
    const body = (n: number) => () => new Response(new Uint8Array(n), { headers: { "content-type": "application/json" } });
    const exact = await downloadCatalog(URL1, { fetch: tableFetch({ [URL1]: body(cap) }).fetchLike });
    expect(exact.kind).toBe("ok");
    if (exact.kind === "ok") expect(exact.bytes.byteLength).toBe(cap);
    expect(await downloadCatalog(URL1, { fetch: tableFetch({ [URL1]: body(cap + 1) }).fetchLike })).toEqual({
      kind: "error",
      reason: "too-large",
    });
  });
});

describe("downloadCatalog: time limits", () => {
  it("no response headers within the limit: timeout, and the request is aborted", async () => {
    let signal: AbortSignal | undefined;
    const fetchLike: FetchLike = (_u, init) => {
      signal = init.signal as AbortSignal;
      return new Promise<Response>(() => undefined);
    };
    const began = Date.now();
    expect(await downloadCatalog(URL1, { fetch: fetchLike, headersMs: 40, totalMs: 10_000 })).toEqual({ kind: "error", reason: "timeout" });
    expect(Date.now() - began).toBeLessThan(2000);
    expect(signal?.aborted).toBe(true);
  });

  it("headers that arrive in time are not cut off by the headers limit, even while the body takes longer", async () => {
    const slow = streamResponse([enc(BODY)], { delayMs: 120 });
    const { fetchLike } = tableFetch({ [URL1]: () => slow.res });
    const r = await downloadCatalog(URL1, { fetch: fetchLike, headersMs: 40, totalMs: 10_000 });
    expect(r.kind).toBe("ok");
  });

  it("a body that stalls after the headers hits the total limit", async () => {
    const stall = streamResponse([enc("[")], { stallAfter: 1 });
    const { fetchLike } = tableFetch({ [URL1]: () => stall.res });
    expect(await downloadCatalog(URL1, { fetch: fetchLike, headersMs: 5_000, totalMs: 80 })).toEqual({ kind: "error", reason: "timeout" });
    expect(stall.probe.cancelled).toBe(true);
  });

  it("the total limit covers the whole download: many quick chunks that add up past it still time out", async () => {
    const trickle = streamResponse(
      Array.from({ length: 50 }, () => enc("x")),
      { delayMs: 15 },
    );
    const { fetchLike } = tableFetch({ [URL1]: () => trickle.res });
    expect(await downloadCatalog(URL1, { fetch: fetchLike, totalMs: 100 })).toEqual({ kind: "error", reason: "timeout" });
  });

  it("a fetch that ignores its abort signal is cut off all the same", async () => {
    const fetchLike: FetchLike = () => new Promise<Response>((resolve) => setTimeout(() => resolve(jsonResponse(BODY)), 400));
    const began = Date.now();
    expect(await downloadCatalog(URL1, { fetch: fetchLike, headersMs: 30 })).toEqual({ kind: "error", reason: "timeout" });
    expect(Date.now() - began).toBeLessThan(300);
  });
});

describe("downloadCatalog: redirects", () => {
  const A = "https://catalog.example/a.json";
  const B = "https://mirror.example/b.json";
  const redirect =
    (to: string | null, status = 302) =>
    () =>
      new Response(null, { status, headers: to === null ? {} : { location: to } });

  const A2 = "https://catalog.example/b.json";
  it.each([301, 302, 303, 307, 308])("follows a %i to https on the same host and returns the final body", async (status) => {
    const { fetchLike, calls } = tableFetch({ [A]: redirect(A2, status), [A2]: () => jsonResponse(BODY) });
    expect(await downloadCatalog(A, { fetch: fetchLike })).toMatchObject({ kind: "ok" });
    expect(calls.map((c) => c.url)).toEqual([A, A2]);
  });

  it("resolves a relative Location against the current address", async () => {
    const { fetchLike, calls } = tableFetch({
      [A]: redirect("/moved/c.json"),
      "https://catalog.example/moved/c.json": () => jsonResponse(BODY),
    });
    expect((await downloadCatalog(A, { fetch: fetchLike })).kind).toBe("ok");
    expect(calls[1].url).toBe("https://catalog.example/moved/c.json");
  });

  it("allows exactly 3 redirects and refuses the 4th", async () => {
    const hop = (n: number) => `https://catalog.example/h${n}.json`;
    const table: Record<string, () => Response> = {
      [hop(0)]: redirect(hop(1)),
      [hop(1)]: redirect(hop(2)),
      [hop(2)]: redirect(hop(3)),
      [hop(3)]: () => jsonResponse(BODY),
    };
    expect((await downloadCatalog(hop(0), { fetch: tableFetch(table).fetchLike })).kind).toBe("ok");
    table[hop(3)] = redirect(hop(4));
    table[hop(4)] = () => jsonResponse(BODY);
    const four = tableFetch(table);
    expect(await downloadCatalog(hop(0), { fetch: four.fetchLike })).toEqual({ kind: "error", reason: "too-many-redirects" });
    expect(four.calls).toHaveLength(4);
  });

  it("a redirect loop ends at the limit", async () => {
    const { fetchLike } = tableFetch({ [A]: redirect(A) });
    expect(await downloadCatalog(A, { fetch: fetchLike })).toEqual({ kind: "error", reason: "too-many-redirects" });
  });

  it.each([
    ["http", "http://catalog.example/b.json"],
    ["http on the loopback", "http://127.0.0.1:8080/b.json"],
    ["another host", "https://mirror.example/b.json"],
    ["a sub-domain of the same host", "https://cdn.catalog.example/b.json"],
    ["a host that only starts like it", "https://catalog.example.evil.example/b.json"],
    ["a different host with the same ending", "https://evilcatalog.example/b.json"],
    ["localhost", "https://localhost/b.json"],
    ["a name that points to a private address (it cannot be told from a public name)", "https://internal.corp.example/b.json"],
    ["a literal 127.0.0.1", "https://127.0.0.1/b.json"],
    ["a literal 10.x address", "https://10.1.2.3/b.json"],
    ["the link-local metadata address", "https://169.254.169.254/latest/meta-data"],
    ["the IPv6 loopback", "https://[::1]/b.json"],
    ["an address with credentials", "https://user:pass@catalog.example/b.json"],
    ["ftp", "ftp://catalog.example/b.json"],
    ["a file address", "file:///etc/passwd"],
  ])("refuses a redirect to %s without requesting it", async (_name, target) => {
    const { fetchLike, calls } = tableFetch({ [A]: redirect(target) });
    expect(await downloadCatalog(A, { fetch: fetchLike })).toEqual({ kind: "error", reason: "redirect-rejected" });
    expect(calls).toHaveLength(1);
  });

  it("the origin rule: the same scheme, host and port, any path, is followed (the host name is case-insensitive)", async () => {
    for (const to of ["https://catalog.example/other/path.json", "https://CATALOG.example/b.json"]) {
      const { fetchLike } = tableFetch({ [A]: redirect(to), [new URL(to).href]: () => jsonResponse(BODY) });
      expect((await downloadCatalog(A, { fetch: fetchLike })).kind, to).toBe("ok");
    }
  });

  it("the origin rule: another port on the same host is refused, before the request is made", async () => {
    const { fetchLike, calls } = tableFetch({ [A]: redirect("https://catalog.example:8443/b.json") });
    expect(await downloadCatalog(A, { fetch: fetchLike })).toEqual({ kind: "error", reason: "redirect-rejected" });
    expect(calls).toHaveLength(1);
  });

  it("each hop is compared with the host it came from: a chain across hosts is refused at the first crossing", async () => {
    const { fetchLike, calls } = tableFetch({
      [A]: redirect("https://catalog.example/step2.json"),
      "https://catalog.example/step2.json": redirect(B),
      [B]: () => jsonResponse(BODY),
    });
    expect(await downloadCatalog(A, { fetch: fetchLike })).toEqual({ kind: "error", reason: "redirect-rejected" });
    expect(calls).toHaveLength(2);
  });

  it("a redirect with no Location, or one that is not an address, is bad-redirect", async () => {
    expect(await downloadCatalog(A, { fetch: tableFetch({ [A]: redirect(null) }).fetchLike })).toEqual({
      kind: "error",
      reason: "bad-redirect",
    });
    expect(await downloadCatalog(A, { fetch: tableFetch({ [A]: redirect("http://") }).fetchLike })).toEqual({
      kind: "error",
      reason: "bad-redirect",
    });
  });

  it("an http loopback address (the local test stub) may redirect to another http address on the same loopback host and port", async () => {
    const local = "http://127.0.0.1:4010/f.json";
    const same = "http://127.0.0.1:4010/g.json";
    const { fetchLike } = tableFetch({ [local]: redirect(same), [same]: () => jsonResponse(BODY) });
    expect((await downloadCatalog(local, { fetch: fetchLike })).kind).toBe("ok");
  });

  it("an http loopback address is not redirected to https: the scheme is part of the origin", async () => {
    const local = "http://127.0.0.1:4010/f.json";
    const { fetchLike, calls } = tableFetch({ [local]: redirect("https://127.0.0.1:4010/f.json") });
    expect(await downloadCatalog(local, { fetch: fetchLike })).toEqual({ kind: "error", reason: "redirect-rejected" });
    expect(calls).toHaveLength(1);
  });

  it("the validators go with every request of the chain", async () => {
    const { fetchLike, calls } = tableFetch({ [A]: redirect(A2), [A2]: () => new Response(null, { status: 304 }) });
    expect(await downloadCatalog(A, { fetch: fetchLike, conditional: { etag: '"abc"' } })).toEqual({ kind: "not-modified" });
    expect(calls.map((c) => sent(c.init)["If-None-Match"])).toEqual(['"abc"', '"abc"']);
  });
});

describe("downloadCatalog: a failing request", () => {
  it("a thrown network error is the network reason, and the log carries its kind, never its message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchLike: FetchLike = () => Promise.reject(new TypeError("fetch failed: getaddrinfo ENOTFOUND hidden-host.example"));
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "network" });
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("spoolmandb.download_failed");
    expect(line).toContain("TypeError");
    expect(line).not.toContain("hidden-host");
  });

  it("a fetch that throws at once (not a rejected promise) is the same answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchLike: FetchLike = () => {
      throw new Error("sync boom");
    };
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "network" });
  });

  it("an error while the body is read is the network reason", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.error(new Error("connection reset"));
      },
    });
    const { fetchLike } = tableFetch({ [URL1]: () => new Response(body, { headers: { "content-type": "application/json" } }) });
    expect(await downloadCatalog(URL1, { fetch: fetchLike })).toEqual({ kind: "error", reason: "network" });
  });

  it("never rejects, whatever the stand-in does", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const f of [
      () => Promise.reject(new Error("x")),
      () => Promise.reject("a string"),
      () => Promise.reject(undefined),
      () => Promise.resolve(undefined as unknown as Response),
      () => {
        throw "thrown string";
      },
    ] as FetchLike[]) {
      await expect(downloadCatalog(URL1, { fetch: f })).resolves.toMatchObject({ kind: "error" });
    }
  });
});

describe("createDownloader: one download at a time", () => {
  it("calls that arrive while one runs share its promise: a single request", async () => {
    let release: (r: Response) => void = () => undefined;
    const fetchLike = vi.fn<FetchLike>(() => new Promise<Response>((r) => (release = r)));
    const d = createDownloader(URL1, { fetch: fetchLike });
    const p1 = d.download();
    const p2 = d.download({ etag: '"other"' });
    const p3 = d.download();
    expect(p2).toBe(p1);
    expect(p3).toBe(p1);
    release(jsonResponse(BODY));
    const [a, b, c] = await Promise.all([p1, p2, p3]);
    expect(a.kind).toBe("ok");
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(fetchLike).toHaveBeenCalledTimes(1);
  });

  it("after it finishes, the next call is a new request", async () => {
    const fetchLike = vi.fn<FetchLike>(async () => jsonResponse(BODY));
    const d = createDownloader(URL1, { fetch: fetchLike });
    await d.download();
    await d.download();
    expect(fetchLike).toHaveBeenCalledTimes(2);
  });

  it("a failed download releases the slot too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchLike = vi
      .fn<FetchLike>()
      .mockRejectedValueOnce(new Error("down"))
      .mockImplementation(async () => jsonResponse(BODY));
    const d = createDownloader(URL1, { fetch: fetchLike });
    expect(await d.download()).toMatchObject({ kind: "error", reason: "network" });
    expect(await d.download()).toMatchObject({ kind: "ok" });
    expect(fetchLike).toHaveBeenCalledTimes(2);
  });

  it("the validators of the call that started the request are the ones sent", async () => {
    const { fetchLike, calls } = tableFetch({ [URL1]: () => new Response(null, { status: 304 }) });
    const d = createDownloader(URL1, { fetch: fetchLike });
    await Promise.all([d.download({ etag: '"first"' }), d.download({ etag: '"second"' })]);
    expect(calls).toHaveLength(1);
    expect(sent(calls[0].init)["If-None-Match"]).toBe('"first"');
  });

  it("a bad address still never touches the network and does not stick", async () => {
    const fetchLike = vi.fn<FetchLike>();
    const d = createDownloader("http://catalog.example/f.json", { fetch: fetchLike });
    expect(await d.download()).toEqual({ kind: "error", reason: "bad-url" });
    expect(await d.download()).toEqual({ kind: "error", reason: "bad-url" });
    expect(fetchLike).not.toHaveBeenCalled();
  });
});

// The real fetch against a server of our own on the loopback: what a stand-in cannot prove.
describe("downloadCatalog with the real fetch on the loopback", () => {
  const realFetch = (globalThis as { __testRealFetch?: typeof fetch }).__testRealFetch as typeof fetch;
  let server: http.Server | undefined;

  async function serve(handler: http.RequestListener): Promise<string> {
    server = http.createServer(handler);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  afterEach(async () => {
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
  });
  const real: FetchLike = (url, init) => realFetch(url, init);

  it("downloads a plain JSON file and sees the validators", async () => {
    const base = await serve((_req, res) => {
      res.writeHead(200, { "content-type": "application/json", etag: '"v1"' });
      res.end(BODY);
    });
    const r = await downloadCatalog(`${base}/f.json`, { fetch: real });
    expect(r).toMatchObject({ kind: "ok", etag: '"v1"' });
  });

  it("a gzip bomb (a few KiB on the wire, megabytes decoded) is stopped by the decoded count", async () => {
    const bomb = zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024, 0x20));
    expect(bomb.byteLength).toBeLessThan(64 * 1024);
    const base = await serve((_req, res) => {
      res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip", "content-length": String(bomb.byteLength) });
      res.end(bomb);
    });
    expect(await downloadCatalog(`${base}/f.json`, { fetch: real, maxBytes: 1024 * 1024 })).toEqual({ kind: "error", reason: "too-large" });
    // the same bomb under a cap that fits it decodes fine: the refusal above is the cap, not the encoding
    const ok = await downloadCatalog(`${base}/f.json`, { fetch: real, maxBytes: 9 * 1024 * 1024 });
    expect(ok.kind).toBe("ok");
    if (ok.kind === "ok") expect(ok.bytes.byteLength).toBe(8 * 1024 * 1024);
  });

  it("a redirect to http is seen as a redirect (not followed by the engine) and refused", async () => {
    let hits = 0;
    const base = await serve((req, res) => {
      hits++;
      if (req.url === "/start") {
        res.writeHead(302, { location: "http://127.0.0.1:9/never" });
        res.end();
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(BODY);
      }
    });
    expect(await downloadCatalog(`${base}/start`, { fetch: real })).toEqual({ kind: "error", reason: "redirect-rejected" });
    expect(hits).toBe(1);
  });

  it("a server that never answers is a timeout and the connection is aborted", async () => {
    let closed = false;
    const base = await serve((req) => {
      req.on("close", () => (closed = true));
    });
    expect(await downloadCatalog(`${base}/f.json`, { fetch: real, headersMs: 100 })).toEqual({ kind: "error", reason: "timeout" });
    await vi.waitFor(() => expect(closed).toBe(true));
  });

  it("a refused connection is the network reason", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const base = await serve(() => undefined);
    server!.closeAllConnections();
    await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    expect(await downloadCatalog(`${base}/f.json`, { fetch: real })).toEqual({ kind: "error", reason: "network" });
  });
});
