// The state machine of the SpoolmanDB catalogue: ties the downloader, the on-disk copy and the search index together, and answers
// one question for the page: "what can I search, and how fresh is it?". It NEVER throws at the caller; every problem is a state:
//
//   ok           a list younger than 24 hours (from memory, from the disk copy, or just downloaded / confirmed by a 304)
//   stale        the list is older than 24 hours and a refresh failed: the old list is still searchable, with its date
//   unavailable  no list at all and the download failed (no network, bad status ...)
//   disabled     the address setting is empty or "off": the search is off and nothing touches the disk or the network
//   invalid      the download arrived but is not a catalogue; the previous list (if any) stays searchable
//
// The list is processed once per process (`held`); a download runs only on a call (a user's search), never by itself, and only
// one runs at a time. After a failed refresh the next try waits `retryMs` (a dead network must not make every search wait for a
// timeout); the page's explicit "refresh now" (`refresh: true`) skips that wait. Counts and reasons are logged, never content.
import { isCatalogOff } from "@/config/env";
import { errKind, log } from "@/lib/log";
import { CACHE_TTL_MS, isFresh, metaFor, type CacheMeta, type CatalogCache } from "./cache";
import { createDownloader, type DownloadFailure, type DownloadOptions } from "./fetch";
import { EMPTY_INDEX, buildIndex, type CatalogIndex } from "./search";
import { validateCatalog, type InvalidReason } from "./validate";

export type CatalogStatus = "ok" | "stale" | "unavailable" | "disabled" | "invalid";

export interface CatalogState {
  status: CatalogStatus;
  /** What can be searched: empty for disabled and unavailable, the previous list for stale and invalid when there is one. */
  index: CatalogIndex;
  /** When the list in `index` was fetched or last confirmed (milliseconds since the epoch), null when there is none. */
  fetchedAt: number | null;
  /** Why the state is not ok: a download failure, or why the file was refused. Null for ok and disabled. */
  reason: DownloadFailure | InvalidReason | "not-json" | null;
  /** Entries of the file in `index` that were left out as invalid (0 when there is none). */
  dropped: number;
}

export interface CatalogDeps {
  /** The configured address; empty, only spaces or the word "off" (any case) means the catalogue is switched off. */
  url: string;
  fetch: DownloadOptions["fetch"];
  cache: CatalogCache;
  now: () => number;
  /** How long a failed refresh is not tried again (default 60 s). */
  retryMs?: number;
  /** How long a copy is fresh (default 24 hours). */
  ttlMs?: number;
  limits?: Pick<DownloadOptions, "headersMs" | "totalMs" | "maxBytes" | "maxRedirects">;
}

export const DEFAULT_RETRY_MS = 60_000;

interface Held {
  index: CatalogIndex;
  meta: CacheMeta;
  dropped: number;
}

type Parsed = { ok: true; held: Omit<Held, "meta"> } | { ok: false; reason: InvalidReason | "not-json" };

/** The bytes of a downloaded or cached file as a validated, indexed list. */
function parseCatalog(bytes: Uint8Array): Parsed {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (e) {
    log.warn("spoolmandb.parse_failed", errKind(e));
    return { ok: false, reason: "not-json" };
  }
  const v = validateCatalog(raw);
  if (!v.ok) {
    log.warn("spoolmandb.file_refused", { reason: v.reason, total: v.total, dropped: v.dropped });
    return { ok: false, reason: v.reason };
  }
  if (v.dropped > 0) log.warn("spoolmandb.entries_dropped", { total: v.total, dropped: v.dropped, duplicates: v.duplicates });
  return { ok: true, held: { index: buildIndex(v.entries), dropped: v.dropped } };
}

export function createCatalog(deps: CatalogDeps) {
  const disabled = isCatalogOff(deps.url);
  const ttl = deps.ttlMs ?? CACHE_TTL_MS;
  const retryMs = deps.retryMs ?? DEFAULT_RETRY_MS;
  const downloader = disabled ? null : createDownloader(deps.url, { fetch: deps.fetch, ...deps.limits });

  let held: Held | null = null;
  let diskChecked = false;
  let failure: { at: number; invalid: boolean; reason: CatalogState["reason"] } | null = null;
  let inflight: Promise<CatalogState> | null = null;

  const stateOf = (status: CatalogStatus, reason: CatalogState["reason"]): CatalogState => ({
    status,
    index: held?.index ?? EMPTY_INDEX,
    fetchedAt: held?.meta.fetchedAt ?? null,
    reason,
    dropped: held?.dropped ?? 0,
  });

  /** The state after a failed refresh: the previous list, if there is one, is still served. */
  const failed = (f: NonNullable<typeof failure>): CatalogState =>
    stateOf(f.invalid ? "invalid" : held ? "stale" : "unavailable", f.reason);

  async function run(refresh: boolean): Promise<CatalogState> {
    const now = deps.now();

    // the copy on disk is read (and checked) once per process, the first time it is needed
    if (!diskChecked) {
      diskChecked = true;
      const copy = await deps.cache.read();
      if (copy) {
        const parsed = parseCatalog(copy.bytes);
        if (parsed.ok) held = { ...parsed.held, meta: copy.meta };
      }
    }

    if (held && !refresh && isFresh(held.meta, now, ttl)) return stateOf("ok", null);
    if (!refresh && failure && failure.at <= now && now - failure.at < retryMs) return failed(failure);

    const answer = await downloader!.download(held ? { etag: held.meta.etag, lastModified: held.meta.lastModified } : undefined);

    if (answer.kind === "not-modified") {
      if (!held) {
        // cannot happen: the downloader accepts a 304 only for a request that carried validators, and those come from `held`
        failure = { at: now, invalid: false, reason: "http-status" };
        return failed(failure);
      }
      held = { ...held, meta: { ...held.meta, fetchedAt: now } };
      failure = null;
      await deps.cache.touch(held.meta);
      return stateOf("ok", null);
    }

    if (answer.kind === "error") {
      failure = { at: now, invalid: false, reason: answer.reason };
      log.warn("spoolmandb.refresh_failed", { reason: answer.reason, hasCopy: held !== null });
      return failed(failure);
    }

    const parsed = parseCatalog(answer.bytes);
    if (!parsed.ok) {
      failure = { at: now, invalid: true, reason: parsed.reason };
      return failed(failure);
    }
    held = { ...parsed.held, meta: metaFor(answer.bytes, answer, now) };
    failure = null;
    await deps.cache.write(answer.bytes, held.meta);
    return stateOf("ok", null);
  }

  return {
    /**
     * The current state of the catalogue. `refresh: true` is the user's explicit "refresh now": it skips both the freshness
     * check and the wait after a failure. Calls that arrive during a run share it.
     */
    load(options: { refresh?: boolean } = {}): Promise<CatalogState> {
      if (disabled) return Promise.resolve(stateOf("disabled", null));
      if (inflight) return inflight;
      // run() has no throwing path of its own; this is the net under it, so that whatever goes wrong stays a state of the page
      const p = run(options.refresh === true)
        .then(undefined, (e: unknown): CatalogState => {
          log.warn("spoolmandb.state_failed", errKind(e));
          return stateOf(held ? "stale" : "unavailable", "network");
        })
        .finally(() => {
          if (inflight === p) inflight = null;
        });
      inflight = p;
      return p;
    },
  };
}

export type Catalog = ReturnType<typeof createCatalog>;
