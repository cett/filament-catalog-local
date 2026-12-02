import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { closeDb, resolveDbFile, resolveUploadDir } from "@/db/client";

// Helpers for the cells that run the command line scripts (scripts/*.ts) in the test process, so the coverage counts them.
// A script runs its body when it is imported: the cell sets process.argv and the environment, imports the script afresh
// (vi.resetModules), and reads what it printed and how it ended. Nothing here touches the real store: every run gets a
// directory of its own under the system temp directory, and the helper refuses to run if the database path is not inside it.

/** What a script run left behind. `exit` is undefined while no process.exit call was seen. */
export interface ScriptRun {
  log: string[];
  error: string[];
  stdout: string;
  exit: number | undefined;
  /** An error that ended the import and was not a process.exit (an uncaught throw of the script). */
  thrown: unknown;
}

class ExitSignal extends Error {
  constructor(readonly code: number) {
    super(`process.exit(${code})`);
  }
}

export interface RunOptions {
  /**
   * process.exit throws (the default): the script stops where it called exit, as it does in a real process, and the import
   * rejects with the exit code recorded. Set to false for a script whose exit is called from an asynchronous handler: there a
   * thrown signal would be an unhandled rejection, so the call is only recorded.
   */
  exitThrows?: boolean;
  /** For a script that finishes asynchronously: the run is over when this is true (polled). */
  until?: (run: ScriptRun) => boolean;
  /** The working directory the script sees (process.cwd). Default: the real one. */
  cwd?: string;
}

const text = (args: unknown[]) => args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");

/** Whether a path lies under the system temp directory (the directory itself, or its real path on a platform with a link). */
function insideTemp(file: string): boolean {
  const abs = path.resolve(file);
  return abs.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) || abs.startsWith(os.tmpdir() + path.sep);
}

/** Runs `load()` (a dynamic import of one script) as the command `node script ...args` would. */
export async function runScript(load: () => Promise<unknown>, args: string[] = [], options: RunOptions = {}): Promise<ScriptRun> {
  const run: ScriptRun = { log: [], error: [], stdout: "", exit: undefined, thrown: undefined };
  const dbFile = resolveDbFile();
  if (dbFile !== ":memory:" && !insideTemp(dbFile))
    throw new Error(`refusing to run a script against a database outside the temp directory: ${dbFile}`);
  // a backup copies the upload directory and a restore points the user at it: it must not be a real one either
  const uploadDir = resolveUploadDir();
  if (!insideTemp(uploadDir))
    throw new Error(`refusing to run a script against an upload directory outside the temp directory: ${uploadDir}`);
  const argv = process.argv;
  process.argv = ["node", "script", ...args];
  const spies: Array<{ mockRestore: () => void }> = [
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void run.log.push(text(a))),
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void run.error.push(text(a))),
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      run.stdout += String(chunk);
      return true;
    }),
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      run.exit = code ?? 0;
      if (options.exitThrows ?? true) throw new ExitSignal(run.exit);
    }) as never),
  ];
  if (options.cwd) spies.push(vi.spyOn(process, "cwd").mockReturnValue(options.cwd));
  try {
    vi.resetModules();
    try {
      await load();
    } catch (e) {
      if (!(e instanceof ExitSignal)) run.thrown = e;
    }
    if (options.until)
      await vi.waitFor(
        () => {
          if (!options.until!(run)) throw new Error("the script has not finished");
        },
        { timeout: 5000, interval: 10 },
      );
  } finally {
    for (const s of spies) s.mockRestore();
    process.argv = argv;
  }
  return run;
}

/** A directory of its own for one cell; `cleanup()` removes it and closes the shared database connection first. */
export function tempStore(): { dir: string; db: string; uploads: string; cleanup: () => void } {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "filament-script-")));
  return {
    dir,
    db: path.join(dir, "store", "test.db"),
    uploads: path.join(dir, "store", "uploads"),
    cleanup: () => {
      closeDb();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Points the shared database and upload settings at a store, and gives back what to restore. */
export function useStore(store: { db: string; uploads: string }): () => void {
  const before = { db: process.env.DATABASE_URL, uploads: process.env.UPLOAD_DIR };
  process.env.DATABASE_URL = `file:${store.db}`;
  process.env.UPLOAD_DIR = store.uploads;
  return () => {
    closeDb();
    if (before.db === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before.db;
    if (before.uploads === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = before.uploads;
  };
}
