// The on-disk copy of the downloaded catalogue: `<data folder>/cache/spoolmandb/filaments.json` plus `meta.json` (when it was
// fetched, the ETag and Last-Modified the server gave, the size and the SHA-256 of the file). It is a cache, not user data:
// it is not part of the backup and the restore, it can be deleted at any time, and nothing here ever throws at the caller.
//
// Where is "the data folder"? The database file's folder: the Windows launcher puts the database, the uploads and this cache
// side by side there, and a plain checkout has ./data. (The uploads folder is a separate setting and is not used, so the
// backup of the uploads never sweeps the cache in.) An in-memory database has no folder: then the cache is memory only.
//
// Rules:
//  - a copy is fresh for 24 hours; a copy "from the future" (a changed clock, a damaged meta file) is not fresh;
//  - the pair is checked on every read: the meta file must be well formed and the size and SHA-256 must match the data file.
//    Anything else is "no copy" (and the next download replaces it), never an error;
//  - a write goes to temporary files first and only then renames them over the live ones, so an interrupted write leaves
//    the previous copy as it was. If the folder cannot be written the answer is `false`, and the caller keeps the list in memory.
import { createHash, randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { resolveDbFile } from "@/db/client";
import { errKind, log } from "@/lib/log";
import { DOWNLOAD_LIMITS } from "./fetch";

/** How long a downloaded copy counts as fresh. */
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const DATA_FILE = "filaments.json";
export const META_FILE = "meta.json";

export interface CacheMeta {
  /** When the copy was fetched (or last confirmed by a 304), milliseconds since the epoch. */
  fetchedAt: number;
  etag: string | null;
  lastModified: string | null;
  /** Bytes of the data file. */
  size: number;
  /** Lower-case hex SHA-256 of the data file. */
  sha256: string;
}

export interface CacheEntry {
  bytes: Uint8Array;
  meta: CacheMeta;
}

/** The file operations the cache uses: the real ones by default, a stand-in in the tests that need a failing disk. */
export type FsOps = Pick<typeof fsp, "mkdir" | "readFile" | "writeFile" | "rename" | "rm">;

const text = z.string().max(256).nullable();
const metaSchema = z.object({
  fetchedAt: z.number().int().nonnegative(),
  etag: text,
  lastModified: text,
  size: z.number().int().nonnegative().max(DOWNLOAD_LIMITS.maxBytes),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The cache folder next to the database file, or null when there is none (an in-memory database). */
export function catalogCacheDir(dbFile: string = resolveDbFile()): string | null {
  if (dbFile === ":memory:") return null;
  return path.join(path.dirname(dbFile), "cache", "spoolmandb");
}

/** The meta of a fresh download (or of a 304 that confirmed the copy again). */
export function metaFor(bytes: Uint8Array, validators: { etag: string | null; lastModified: string | null }, now: number): CacheMeta {
  return { fetchedAt: now, etag: validators.etag, lastModified: validators.lastModified, size: bytes.byteLength, sha256: sha256Hex(bytes) };
}

/** True while the copy is younger than the time to live. A copy dated in the future is not fresh. */
export function isFresh(meta: CacheMeta, now: number, ttlMs: number = CACHE_TTL_MS): boolean {
  const age = now - meta.fetchedAt;
  return age >= 0 && age < ttlMs;
}

/** A missing file is the normal "no copy yet", not a problem worth a log line. */
const isMissing = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === "ENOENT";

export function createCache(dir: string | null, ops: FsOps = fsp) {
  /** Reads and checks the pair. Null when there is none, or when it is damaged. */
  async function read(): Promise<CacheEntry | null> {
    if (dir === null) return null;
    try {
      const metaText = await ops.readFile(path.join(dir, META_FILE), "utf8");
      const meta = metaSchema.parse(JSON.parse(metaText));
      const bytes = new Uint8Array(await ops.readFile(path.join(dir, DATA_FILE)));
      if (bytes.byteLength !== meta.size || sha256Hex(bytes) !== meta.sha256) {
        log.warn("spoolmandb.cache_mismatch");
        return null;
      }
      return { bytes, meta };
    } catch (e) {
      if (!isMissing(e)) log.warn("spoolmandb.cache_unreadable", errKind(e));
      return null;
    }
  }

  /**
   * Writes the copy. Both files go to temporary names first, then are renamed over the live ones, so a failure before the
   * renames leaves the previous pair untouched. Returns false (never throws) when the folder cannot be written.
   */
  async function write(bytes: Uint8Array, meta: CacheMeta): Promise<boolean> {
    if (dir === null) return false;
    const tag = `${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    const tmpData = path.join(dir, `${DATA_FILE}.${tag}`);
    const tmpMeta = path.join(dir, `${META_FILE}.${tag}`);
    try {
      await ops.mkdir(dir, { recursive: true });
      await ops.writeFile(tmpData, bytes);
      await ops.writeFile(tmpMeta, JSON.stringify(meta));
      await ops.rename(tmpData, path.join(dir, DATA_FILE));
      await ops.rename(tmpMeta, path.join(dir, META_FILE));
      return true;
    } catch (e) {
      log.warn("spoolmandb.cache_write_failed", errKind(e));
      // the temporary files are removed if they exist; a failing removal only leaves a stray *.tmp file behind
      await Promise.all([tmpData, tmpMeta].map((f) => ops.rm(f, { force: true }).then(undefined, () => undefined)));
      return false;
    }
  }

  /**
   * Rewrites only the meta file (a 304 confirmed the copy: the data is the same, the fetch time moves). Same temporary file
   * and rename; false (never a throw) when it fails, and then the old meta stays.
   */
  async function touch(meta: CacheMeta): Promise<boolean> {
    if (dir === null) return false;
    const tmpMeta = path.join(dir, `${META_FILE}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
    try {
      await ops.writeFile(tmpMeta, JSON.stringify(meta));
      await ops.rename(tmpMeta, path.join(dir, META_FILE));
      return true;
    } catch (e) {
      log.warn("spoolmandb.cache_write_failed", errKind(e));
      await ops.rm(tmpMeta, { force: true }).then(undefined, () => undefined);
      return false;
    }
  }

  return { read, write, touch };
}

export type CatalogCache = ReturnType<typeof createCache>;
