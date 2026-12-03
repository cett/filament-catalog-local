// The two route catches that used to drop their cause: the health probe (503) and the backup (500). Each now writes one log line
// with the cause, and the answer is exactly what it was. The database layer is replaced so a failure can be made on purpose, as
// tests/api-health.test.ts does; the working paths are pinned in tests/api-routes.test.ts and tests/api-route-contract.test.ts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  pingFails: false,
  pingMessage: "database unavailable",
  backupMessage: "backup failed",
  backupCode: undefined as unknown,
  /** When set, the message of the backup error is an ENOENT text that quotes the real temporary path the route passed in. */
  quotePath: false,
  lastPath: "",
}));
vi.mock("@/server/database-ops", () => ({
  pingDatabase: () => {
    if (db.pingFails) throw new Error(db.pingMessage);
  },
  backupDatabaseTo: (tmp: string) => {
    db.lastPath = tmp;
    const message = db.quotePath ? `ENOENT: no such file or directory, open '${tmp}'` : db.backupMessage;
    return Promise.reject(Object.assign(new Error(message), db.backupCode === undefined ? {} : { code: db.backupCode }));
  },
}));

import { GET as backupGet } from "@/app/api/backup/route";
import { GET as healthGet } from "@/app/api/health/route";

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  db.pingFails = false;
  db.pingMessage = "database unavailable";
  db.backupMessage = "backup failed";
  db.backupCode = undefined;
  db.quotePath = false;
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** The one line a spy got, parsed; the time is checked for its shape and removed so the rest can be compared whole. */
const lineOf = (spy: ReturnType<typeof vi.spyOn>) => {
  expect(spy).toHaveBeenCalledTimes(1);
  const { ts, ...rest } = JSON.parse(String(spy.mock.calls[0][0]));
  expect(ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  return rest;
};

describe("GET /api/health: the cause of a 503 is logged", () => {
  it("writes one warn line with the event and the error, and the answer does not change", async () => {
    db.pingFails = true;
    const res = healthGet();
    expect(lineOf(warn)).toEqual({ level: "warn", event: "health.db_unavailable", err: "Error: database unavailable" });
    expect(error).not.toHaveBeenCalled();
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBeNull();
    expect(await res.json()).toEqual({ status: "error", db: "unavailable" });
  });

  it("writes nothing when the probe is fine", async () => {
    const res = healthGet();
    expect(res.status).toBe(200);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("cuts a long error to 300 characters and carries no stack", () => {
    db.pingFails = true;
    db.pingMessage = "x".repeat(400);
    healthGet();
    const line = lineOf(warn);
    expect(line.err).toHaveLength(300);
    expect(line.err.startsWith("Error: xxx")).toBe(true);
    expect(JSON.stringify(line)).not.toContain("    at ");
  });

  it("logs an error without a message as its name", () => {
    db.pingFails = true;
    db.pingMessage = "";
    healthGet();
    expect(lineOf(warn).err).toBe("Error");
  });
});

describe("GET /api/backup: the cause of a 500 is logged", () => {
  it("writes one error line with the event and the error, and the answer does not change", async () => {
    const res = await backupGet();
    expect(lineOf(error)).toEqual({ level: "error", event: "backup.failed", err: "Error" });
    expect(warn).not.toHaveBeenCalled();
    expect(res.status).toBe(500);
    expect(Object.fromEntries(res.headers.entries())).toEqual({ "content-type": "application/json" });
    expect(await res.json()).toEqual({ error: "backup_failed" });
  });

  it("logs the kind of error and its string code, never the message, which quotes a path of the user's folders", async () => {
    db.backupMessage = "ENOSPC: no space left on device, write '/Users/someone/secret-folder/backup.db'";
    db.backupCode = "ENOSPC";
    const res = await backupGet();
    const line = lineOf(error);
    expect(line).toEqual({ level: "error", event: "backup.failed", err: "Error", code: "ENOSPC" });
    expect(Object.keys(line)).toEqual(["level", "event", "err", "code"]);
    for (const leak of ["someone", "secret-folder", "backup.db", "no space"]) expect(JSON.stringify(line)).not.toContain(leak);
    expect(res.status).toBe(500);
  });

  it("for an ENOENT-like error that quotes the real temporary path: the line is err and code only, the path is nowhere, the answer and the cleanup are unchanged", async () => {
    db.quotePath = true;
    db.backupCode = "ENOENT";
    const res = await backupGet();
    // the message the route's error carried really held the path (the cell is not vacuous), and the directory is gone afterwards
    expect(db.lastPath).toContain("filament-catalog-backup-");
    expect(fs.existsSync(path.dirname(db.lastPath))).toBe(false);
    const raw = String(error.mock.calls[0][0]);
    expect(Object.keys(JSON.parse(raw))).toEqual(["level", "event", "ts", "err", "code"]);
    expect(lineOf(error)).toEqual({ level: "error", event: "backup.failed", err: "Error", code: "ENOENT" });
    for (const leak of [
      db.lastPath,
      path.dirname(db.lastPath),
      path.basename(path.dirname(db.lastPath)),
      os.tmpdir(),
      "backup.db",
      "no such file",
    ])
      expect(raw).not.toContain(leak);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "backup_failed" });
  });

  it("leaves the code out when it is not a string", async () => {
    db.backupCode = 28;
    await backupGet();
    expect(lineOf(error)).toEqual({ level: "error", event: "backup.failed", err: "Error" });
  });
});
