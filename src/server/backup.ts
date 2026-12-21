import fs from "node:fs";
import path from "node:path";
import { resolveDbFile } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { errKind, log } from "@/lib/log";
import { audit } from "./audit";
import { backupDatabaseTo } from "./database-ops";

// The backup an agent can ask for (the `backup_create` capability): a consistent copy of the database in the `backups` folder next to
// the database file. It is the counterweight of the write and delete tools: a client that has changed data can have a copy first.
// It is NOT the download of /api/backup (that one streams the copy to the browser and keeps nothing on the server).
//
// What the rules below guarantee:
//  - the folder is 0700 and a copy is 0600 (the copy holds the whole stock and the prices);
//  - a copy appears under its final name only when it is complete (written under a dot name, then renamed), so a half-written file
//    is never counted, never kept as a backup and never deleted as one;
//  - at most BACKUP_KEEP copies stay: after a new one, the OLDEST of them is removed. The only files this module ever deletes are the
//    ones whose name is exactly the pattern it writes (a regular file, not a link), so a file the owner put in the folder stays;
//  - two copies are at least BACKUP_MIN_INTERVAL_S apart. The time of the last copy is read from the NAME of the newest copy on disk,
//    not from a counter in memory: it survives a restart, and it needs no table.

/** The copies that stay in the folder. */
export const BACKUP_KEEP = 10;
/** The least time between two copies, in seconds. */
export const BACKUP_MIN_INTERVAL_S = 600;

/** What a call that finds another copy being made is told to wait, in seconds. */
export const BACKUP_RUNNING_RETRY_S = 5;

/** The folder name inside the data folder. */
export const BACKUP_DIR_NAME = "backups";

/** `filament-` + the UTC time down to the second + `.db`: fixed width, so the names sort in time order. */
const NAME = /^filament-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.db$/;

const p2 = (n: number) => String(n).padStart(2, "0");

/** The file name of a copy made at `at` (UTC). */
export function backupFileName(at: Date): string {
  return (
    `filament-${at.getUTCFullYear()}${p2(at.getUTCMonth() + 1)}${p2(at.getUTCDate())}` +
    `-${p2(at.getUTCHours())}${p2(at.getUTCMinutes())}${p2(at.getUTCSeconds())}.db`
  );
}

/** The time in a copy's name, or null when the name is not the pattern (or names a time that does not exist, like month 13). */
export function backupTimeOf(name: string): number | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  const t = Date.UTC(y, mo - 1, d, h, mi, s);
  // Date.UTC rolls an impossible date over (month 13, day 31 of June): only a name that reads back as itself is a copy of ours
  return backupFileName(new Date(t)) === name ? t : null;
}

/** The copies in the folder, oldest first: regular files with the exact name pattern (a link or a folder of that name is not one). */
function listBackups(dir: string): { name: string; time: number }[] {
  const out: { name: string; time: number }[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const time = backupTimeOf(e.name);
    if (time !== null) out.push({ name: e.name, time });
  }
  return out.sort((a, b) => a.time - b.time);
}

export interface BackupResult {
  /** the file name only: the answer never carries a path (the path holds the owner's folder names) */
  file_name: string;
  size_bytes: number;
  /** when the copy was made (ISO, UTC), the same instant as the time in the name */
  created_at: string;
  /** how many copies are in the folder now */
  kept: number;
}

/** A second call while one runs would pass the interval check too (nothing is on disk yet): it is refused like a call too soon. */
let running = false;

/**
 * Makes one copy. `now` is the clock (a parameter so a test pins the time and never waits). Throws AppError("backupCopy.error.rateLimited")
 * when the last copy is younger than the interval; any other failure is logged by kind only and thrown as a plain Error (the
 * capability layer answers `internal` without a cause, and no path reaches the log or the answer).
 */
export async function createBackup(now: Date = new Date()): Promise<BackupResult> {
  // its own refusal with a short wait: a copy takes seconds, and saying "ten minutes" would be a false wait
  if (running) throw new AppError("backupCopy.error.running", { seconds: BACKUP_RUNNING_RETRY_S });
  running = true;
  const dbFile = resolveDbFile();
  const dir = path.join(path.dirname(dbFile), BACKUP_DIR_NAME);
  let tmp: string | null = null;
  try {
    // an in-memory database has no folder to copy into; a test or a misconfiguration, never the owner's setup
    if (dbFile === ":memory:") throw new Error("the database is not a file");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // mkdir's mode is cut by the umask and does not apply to a folder that exists: set it
    fs.chmodSync(dir, 0o700);

    const nowMs = now.getTime();
    // a copy named after a time AFTER now (the clock was set back) does not hold the interval: it would lock the tool for as long as the
    // clock is behind it, with a wait that is not a real one
    const last = listBackups(dir)
      .filter((b) => b.time <= nowMs)
      .at(-1);
    if (last) {
      const wait = Math.ceil(BACKUP_MIN_INTERVAL_S - (nowMs - last.time) / 1000);
      if (wait > 0) throw new AppError("backupCopy.error.rateLimited", { minutes: BACKUP_MIN_INTERVAL_S / 60, seconds: wait });
    }

    const name = backupFileName(now);
    const final = path.join(dir, name);
    // a dot name never matches the pattern: a copy that fails half way is not a backup and is removed below
    tmp = path.join(dir, `.${name}.tmp`);
    await backupDatabaseTo(tmp);
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, final);
    tmp = null;

    // the rotation: the oldest copies go until BACKUP_KEEP remain. The new copy is never a candidate (the clock may have been set back,
    // which would make it the "oldest"), and only names that passed listBackups are removed.
    const all = listBackups(dir);
    const surplus = all.length - BACKUP_KEEP;
    const removed: string[] = [];
    if (surplus > 0) {
      for (const old of all.filter((b) => b.name !== name).slice(0, surplus)) {
        fs.rmSync(path.join(dir, old.name), { force: true });
        removed.push(old.name);
      }
    }

    const size = fs.statSync(final).size;
    // the log line names the new copy AND every copy the rotation deleted (file names only, never a path), so a deletion of an old
    // backup is never silent: whoever calls ten times in a row to push the old copies out leaves the names of the lost ones here
    audit("system", null, "backup", removed.length > 0 ? `backup ${name}, removed ${removed.join(", ")}` : `backup ${name}`);
    return { file_name: name, size_bytes: size, created_at: now.toISOString(), kept: listBackups(dir).length };
  } catch (e) {
    if (e instanceof AppError) throw e;
    // the kind of error only: a file system error quotes a path, and the path holds the owner's folder names
    log.error("backup.failed", errKind(e));
    throw new Error("backup failed");
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
    running = false;
  }
}
