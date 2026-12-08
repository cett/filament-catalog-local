// The downloader of the SpoolmanDB catalogue. It never starts by itself (no timer, no start-up call): it runs only when
// a caller asks, and the caller is a user's search. It never throws: every failure is a result with a short reason, so
// the layer above can turn it into a state of the page instead of an error page.
//
// The rules (the measured file is 6 MiB and downloads in under a second, see the zeroth slice):
//  - only https; http only on the loopback, for the tests and a local stub. The URL is the owner's setting (an
//    environment variable), never anything a user of the page types, so there is no request-forgery surface from the UI;
//  - at most 3 redirects, each only to https and never to a local or private address (a catalogue host must not be able
//    to point the server at the machine's own network);
//  - 5 s until the response headers, 15 s for the whole download;
//  - the body is counted WHILE it streams, on the decoded bytes, against a 25 MiB cap. A Content-Length is only a hint:
//    a compressed bomb or a lying header does not pass;
//  - the content type must be JSON; the status must be exactly 200 (a 206 is a cut-off body), or 304 to a conditional
//    request;
//  - one download at a time: calls that arrive while one runs wait for the same promise.
//
// Nothing of the downloaded text is logged; a failure logs its short reason and the kind of the error, never its message
// (which can quote the address).
import { errKind, log } from "@/lib/log";

export const DOWNLOAD_LIMITS = {
  /** Until the response headers arrive. */
  headersMs: 5_000,
  /** The whole download, body included. */
  totalMs: 15_000,
  /** Decoded bytes of the body. */
  maxBytes: 25 * 1024 * 1024,
  maxRedirects: 3,
} as const;

/** What the downloader needs from `fetch`: injectable, so the tests never touch the network. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type DownloadFailure =
  | "bad-url" // not https (or http on the loopback), or it carries a user name or password
  | "timeout"
  | "network" // the request failed before a response (DNS, refused, reset ...)
  | "http-status" // a status other than 200 (or 304 to a conditional request)
  | "too-many-redirects"
  | "bad-redirect" // a redirect with no usable Location
  | "redirect-rejected" // a redirect to http, to a local or private address, or to an address with credentials
  | "bad-content-type"
  | "too-large"
  | "empty-body";

export type DownloadResult =
  | { kind: "ok"; bytes: Uint8Array; etag: string | null; lastModified: string | null }
  | { kind: "not-modified" }
  | { kind: "error"; reason: DownloadFailure; status?: number };

/** The validators of the copy we already hold, sent back so the server can answer 304. */
export interface Conditional {
  etag?: string | null;
  lastModified?: string | null;
}

export interface DownloadOptions {
  fetch: FetchLike;
  conditional?: Conditional;
  headersMs?: number;
  totalMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

/** A failure that is already a result: thrown inside the download to unwind, caught at its top, never leaves the module. */
class Failure extends Error {
  constructor(
    readonly reason: DownloadFailure,
    readonly status?: number,
  ) {
    super(reason);
  }
}

/** The string as a URL, or null when it is not one. */
function parseUrl(raw: string, base?: string | URL): URL | null {
  try {
    return new URL(raw, base);
  } catch {
    // an unparseable address is the answer "not a URL"; the caller reports it as a bad address or a bad redirect
    return null;
  }
}

const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

/** A host that must never be a redirect target: the loopback, the private ranges, link-local, unspecified (literal addresses only). */
function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (LOOPBACK_HOST.test(h) || h === "0.0.0.0" || h === "[::]" || h.endsWith(".localhost")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 0;
  }
  // IPv6 literals: unique local (fc00::/7), link-local (fe80::/10), and IPv4-mapped (::ffff:a.b.c.d, kept by the URL parser as hex)
  return /^\[(f[cd][0-9a-f:]*|fe[89ab][0-9a-f:]*|::ffff:[0-9a-f:.]+)\]$/.test(h);
}

/** The configured catalogue address as a URL, or null when it is not allowed: https, or http on the loopback only, no credentials. */
export function checkCatalogUrl(raw: string): URL | null {
  const u = parseUrl(raw.trim());
  if (!u || u.username || u.password) return null;
  if (u.protocol === "https:") return u;
  if (u.protocol === "http:" && LOOPBACK_HOST.test(u.hostname.toLowerCase())) return u;
  return null;
}

/** A header value that is safe to send back: printable ASCII, not empty, not long. A damaged cache file must not break the request. */
function headerValue(v: string | null | undefined): string | null {
  return typeof v === "string" && /^[\x20-\x7e]{1,256}$/.test(v) ? v : null;
}

/** Runs `p` but gives up after `ms` (aborting the request): a fetch that ignores its signal is cut off all the same. */
function within<T>(p: Promise<T>, ms: number, ctrl: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => {
        ctrl.abort();
        reject(new Failure("timeout"));
      },
      Math.max(1, ms),
    );
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Lets go of a response body nobody will read. A failing cancel changes nothing about the result. */
function discard(res: Response): void {
  if (res.body) res.body.cancel().then(undefined, () => undefined);
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** The real download. Throws `Failure` to unwind; `downloadCatalog` turns every outcome into a result. */
async function run(
  startUrl: URL,
  o: Required<Omit<DownloadOptions, "conditional">> & { conditional?: Conditional },
): Promise<DownloadResult> {
  const began = Date.now();
  const left = () => o.totalMs - (Date.now() - began);
  const ctrl = new AbortController();
  const headers: Record<string, string> = { Accept: "application/json" };
  const etag = headerValue(o.conditional?.etag);
  const lastModified = headerValue(o.conditional?.lastModified);
  if (etag) headers["If-None-Match"] = etag;
  if (lastModified) headers["If-Modified-Since"] = lastModified;
  const conditional = etag !== null || lastModified !== null;

  try {
    let current = startUrl;
    let hops = 0;
    let res: Response;
    for (;;) {
      res = await within(
        o.fetch(current.href, { method: "GET", redirect: "manual", signal: ctrl.signal, headers }),
        Math.min(o.headersMs, left()),
        ctrl,
      );
      if (!REDIRECT_STATUSES.has(res.status)) break;
      const location = res.headers.get("location");
      discard(res);
      if (hops >= o.maxRedirects) throw new Failure("too-many-redirects");
      const next = location ? parseUrl(location, current) : null;
      if (!next) throw new Failure("bad-redirect");
      if (next.protocol !== "https:" || next.username || next.password || isLocalHost(next.hostname))
        throw new Failure("redirect-rejected");
      current = next;
      hops++;
    }

    if (res.status === 304) {
      discard(res);
      if (conditional) return { kind: "not-modified" };
      throw new Failure("http-status", 304);
    }
    if (res.status !== 200) {
      discard(res);
      throw new Failure("http-status", res.status);
    }
    const mediaType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      discard(res);
      throw new Failure("bad-content-type");
    }
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > o.maxBytes) {
      discard(res);
      throw new Failure("too-large");
    }
    if (!res.body) throw new Failure("empty-body");

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await within(reader.read(), left(), ctrl);
        if (part.done) break;
        size += part.value.byteLength;
        if (size > o.maxBytes) throw new Failure("too-large");
        chunks.push(part.value);
      }
    } catch (e) {
      // the stream is abandoned on any failure; whatever the cancel says, the failure that got us here is the answer
      reader.cancel().then(undefined, () => undefined);
      throw e;
    }
    if (size === 0) throw new Failure("empty-body");
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    return { kind: "ok", bytes, etag: headerValue(res.headers.get("etag")), lastModified: headerValue(res.headers.get("last-modified")) };
  } finally {
    // after a success this changes nothing; after a failure it stops a request that is still running
    ctrl.abort();
  }
}

/**
 * One download of the catalogue. Never throws and never rejects. `fetch` is injected (the tests give it a stand-in; the
 * production caller passes the global one).
 */
export async function downloadCatalog(url: string, options: DownloadOptions): Promise<DownloadResult> {
  const start = checkCatalogUrl(url);
  if (!start) return { kind: "error", reason: "bad-url" };
  try {
    return await run(start, {
      fetch: options.fetch,
      conditional: options.conditional,
      headersMs: options.headersMs ?? DOWNLOAD_LIMITS.headersMs,
      totalMs: options.totalMs ?? DOWNLOAD_LIMITS.totalMs,
      maxBytes: options.maxBytes ?? DOWNLOAD_LIMITS.maxBytes,
      maxRedirects: options.maxRedirects ?? DOWNLOAD_LIMITS.maxRedirects,
    });
  } catch (e) {
    if (e instanceof Failure) return { kind: "error", reason: e.reason, ...(e.status !== undefined ? { status: e.status } : {}) };
    // anything else is the request itself failing (DNS, refused, reset, aborted): the kind of the error is logged, never its message
    log.warn("spoolmandb.download_failed", errKind(e));
    return { kind: "error", reason: "network" };
  }
}

/**
 * A downloader for one address that runs one download at a time: a call that arrives while a download runs gets the SAME
 * promise (and so the result of the first caller's request), not a second request.
 */
export function createDownloader(url: string, options: Omit<DownloadOptions, "conditional">) {
  let inflight: Promise<DownloadResult> | null = null;
  return {
    download(conditional?: Conditional): Promise<DownloadResult> {
      if (inflight) return inflight;
      const p = downloadCatalog(url, { ...options, conditional }).finally(() => {
        if (inflight === p) inflight = null;
      });
      inflight = p;
      return p;
    },
  };
}
