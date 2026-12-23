import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, resolveDbFile, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createApiToken } from "@/server/api-tokens/store";
import {
  BACKUP_DIR_NAME,
  BACKUP_KEEP,
  BACKUP_MIN_INTERVAL_S,
  BACKUP_RUNNING_RETRY_S,
  backupFileName,
  backupTimeOf,
  createBackup,
} from "@/server/backup";
import * as databaseOps from "@/server/database-ops";
import { exposedTools, handleMcpMessage, type McpContext } from "@/server/mcp/protocol";
import { newProfile } from "./capabilities-helpers";

// The backup an agent can ask for. The clock is a parameter (or a pinned Date): no test waits for the real ten minutes.
// The folder is the one next to the test database, emptied before each test.

const dataDir = path.dirname(resolveDbFile());
const dir = path.join(dataDir, BACKUP_DIR_NAME);

const T0 = new Date("2026-03-05T10:30:00.000Z");
const at = (secondsAfterT0: number) => new Date(T0.getTime() + secondsAfterT0 * 1000);
const listing = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
const mode = (p: string) => fs.statSync(p).mode & 0o777;
// Windows has no POSIX file modes (a file reads back as 0o666) and making a symbolic link needs a privilege an ordinary user
// does not have, so these two checks run where they mean something; the copy, the interval and the rotation are checked everywhere.
const POSIX = process.platform !== "win32";
/** A symbolic link where the system allows one (true); on Windows without the privilege the link case is left out (false). */
const linkIfAllowed = (target: string, at: string): boolean => {
  try {
    fs.symlinkSync(target, at);
    return true;
  } catch (e) {
    if (POSIX || (e as NodeJS.ErrnoException).code !== "EPERM") throw e;
    return false;
  }
};

/** An empty file with a copy's name (a stand-in for an older copy: only the name carries its time). */
const seed = (when: Date) => {
  fs.mkdirSync(dir, { recursive: true });
  const name = backupFileName(when);
  fs.writeFileSync(path.join(dir, name), "x");
  return name;
};

beforeEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the name of a copy", () => {
  it("is the UTC time to the second, fixed width, and reads back", () => {
    expect(backupFileName(T0)).toBe("filament-20260305-103000.db");
    expect(backupTimeOf("filament-20260305-103000.db")).toBe(T0.getTime());
    // single digits are padded: the names sort in time order
    expect(backupFileName(new Date("2026-01-02T03:04:05Z"))).toBe("filament-20260102-030405.db");
  });

  it("is a copy of ours only when the whole name is the pattern and the time exists", () => {
    for (const bad of [
      "filament-20261301-000000.db", // month 13
      "filament-20260230-000000.db", // 30 February rolls over to March: not itself
      "filament-20260305-250000.db", // hour 25
      "filament-20260305-1030.db", // the old minute-only shape
      "Filament-20260305-103000.db",
      "filament-20260305-103000.db.bak",
      "xfilament-20260305-103000.db",
      "filament-20260305-103000.DB",
      ".filament-20260305-103000.db.tmp",
      "../filament-20260305-103000.db",
    ])
      expect(backupTimeOf(bad), bad).toBeNull();
  });
});

describe("createBackup", () => {
  it("writes a real, complete copy of the database under the final name, 0600 in a 0700 folder", async () => {
    newProfile();
    const r = await createBackup(T0);
    expect(r.file_name).toBe("filament-20260305-103000.db");
    expect(listing()).toEqual([r.file_name]);
    const file = path.join(dir, r.file_name);
    if (POSIX) {
      expect(mode(file)).toBe(0o600);
      expect(mode(dir)).toBe(0o700);
    }
    expect(r.size_bytes).toBe(fs.statSync(file).size);
    expect(r.size_bytes).toBeGreaterThan(0);
    // the copy is a database with the data of the live one, not an empty file
    const copy = new Database(file, { readonly: true });
    try {
      const n = (copy.prepare("SELECT count(*) AS n FROM material_profiles").get() as { n: number }).n;
      expect(n).toBe(getDb().select().from(schema.materialProfiles).all().length);
      expect(n).toBeGreaterThan(0);
    } finally {
      copy.close();
    }
  });

  it("answers metadata only: the name, the size, the time and the count, with no path", async () => {
    const r = await createBackup(T0);
    expect(Object.keys(r).sort()).toEqual(["created_at", "file_name", "kept", "size_bytes"]);
    expect(r).toMatchObject({ created_at: "2026-03-05T10:30:00.000Z", kept: 1 });
    expect(r.file_name).not.toMatch(/[\\/]/);
    expect(JSON.stringify(r)).not.toContain(dataDir);
  });

  it("tightens a folder that was made open before (the mode of the folder is set, not assumed)", async () => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
    fs.chmodSync(dir, 0o755);
    await createBackup(T0);
    if (POSIX) expect(mode(dir)).toBe(0o700);
  });

  it("writes one audit row, with the name and no path, labelled as the system", async () => {
    const before = getDb().select().from(schema.auditEvents).all().length;
    await createBackup(T0);
    const rows = getDb().select().from(schema.auditEvents).all().slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: "system", entityId: null, action: "backup", summary: "backup filament-20260305-103000.db" });
  });

  describe("the interval", () => {
    it("refuses a second copy inside ten minutes with the seconds left, and allows it at exactly ten", async () => {
      await createBackup(T0);
      const wait = async (s: number) => {
        try {
          await createBackup(at(s));
          return null;
        } catch (e) {
          expect(e).toBeInstanceOf(AppError);
          return (e as AppError).params;
        }
      };
      expect(BACKUP_MIN_INTERVAL_S).toBe(600);
      expect(await wait(0)).toEqual({ minutes: 10, seconds: 600 });
      expect(await wait(1)).toEqual({ minutes: 10, seconds: 599 });
      expect(await wait(599)).toEqual({ minutes: 10, seconds: 1 });
      // a part of a second still counts as the next whole second to wait
      expect(await wait(599.4)).toEqual({ minutes: 10, seconds: 1 });
      expect(listing()).toEqual(["filament-20260305-103000.db"]);
      expect(await wait(600)).toBeNull();
      expect(listing()).toHaveLength(2);
    });

    it("is read from the copies on disk, not from memory: a copy made before this process started holds it", async () => {
      seed(at(-120));
      await expect(createBackup(T0)).rejects.toMatchObject({ key: "backupCopy.error.rateLimited", params: { seconds: 480 } });
      expect(listing()).toHaveLength(1);
    });

    it("counts the NEWEST copy: an older one does not release it", async () => {
      seed(at(-86400));
      seed(at(-60));
      await expect(createBackup(T0)).rejects.toMatchObject({ params: { seconds: 540 } });
    });

    it("is not held by a file that is not a copy: a foreign name, a half-written copy, a folder or a link of the pattern", async () => {
      fs.mkdirSync(dir, { recursive: true });
      const fresh = backupFileName(at(-10));
      fs.writeFileSync(path.join(dir, "notes.txt"), "x");
      fs.writeFileSync(path.join(dir, `.${fresh}.tmp`), "x");
      fs.mkdirSync(path.join(dir, fresh));
      linkIfAllowed(path.join(dir, "notes.txt"), path.join(dir, backupFileName(at(-20))));
      const r = await createBackup(T0);
      expect(r.file_name).toBe(backupFileName(T0));
    });

    it("is not locked by a copy named after a time that has not come (the clock was set back)", async () => {
      seed(at(86400));
      const r = await createBackup(T0);
      expect(r.file_name).toBe(backupFileName(T0));
      expect(listing()).toHaveLength(2);
    });

    it("lets only one of two calls at the same moment through", async () => {
      const [a, b] = await Promise.allSettled([createBackup(T0), createBackup(T0)]);
      expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
      const lost = (a.status === "rejected" ? a : b) as PromiseRejectedResult;
      // its own refusal with a short, honest wait: a copy takes seconds, not the ten minutes of the interval
      expect(lost.reason).toMatchObject({ key: "backupCopy.error.running", params: { seconds: BACKUP_RUNNING_RETRY_S } });
      expect(BACKUP_RUNNING_RETRY_S).toBeLessThan(BACKUP_MIN_INTERVAL_S / 10);
      expect(listing()).toHaveLength(1);
      // the flag is released: the next call works once the interval is over
      await expect(createBackup(at(600))).resolves.toBeDefined();
    });
  });

  describe("the rotation", () => {
    it("keeps ten: the eleventh copy removes the oldest, and only that one", async () => {
      expect(BACKUP_KEEP).toBe(10);
      const names = Array.from({ length: 10 }, (_, i) => seed(at(-(11 - i) * 3600)));
      const r = await createBackup(T0);
      expect(r.kept).toBe(10);
      const left = listing();
      expect(left).toHaveLength(10);
      expect(left).not.toContain(names[0]);
      for (const n of names.slice(1)) expect(left).toContain(n);
      expect(left).toContain(r.file_name);
    });

    it("the log line names every copy the rotation deleted, by file name only, and names none when nothing was deleted", async () => {
      const names = Array.from({ length: 12 }, (_, i) => seed(at(-(13 - i) * 3600)));
      const before = getDb().select().from(schema.auditEvents).all().length;
      const r = await createBackup(T0);
      const rows = getDb().select().from(schema.auditEvents).all().slice(before);
      expect(rows).toHaveLength(1);
      // 12 + the new one = 13: the three oldest went, in that order
      expect(rows[0]!.summary).toBe(`backup ${r.file_name}, removed ${names[0]}, ${names[1]}, ${names[2]}`);
      expect(rows[0]!.summary).not.toContain(dir);
      expect(rows[0]!.summary).not.toContain(path.sep);
      for (const gone of names.slice(0, 3)) expect(listing()).not.toContain(gone);
    });

    it("trims a folder that is over the limit (copies from an older setting) down to ten, oldest first", async () => {
      const names = Array.from({ length: 13 }, (_, i) => seed(at(-(14 - i) * 3600)));
      const r = await createBackup(T0);
      expect(r.kept).toBe(10);
      expect(listing()).toEqual([...names.slice(4), r.file_name].sort());
    });

    it("below ten removes nothing", async () => {
      const names = Array.from({ length: 3 }, (_, i) => seed(at(-(4 - i) * 3600)));
      const r = await createBackup(T0);
      expect(r.kept).toBe(4);
      expect(listing()).toEqual([...names, r.file_name].sort());
    });

    it("never removes what is not a copy of ours: foreign files, a half-written copy, a folder and a link of the pattern stay", async () => {
      fs.mkdirSync(dir, { recursive: true });
      const foreign = ["notes.txt", "filament-latest.db", "filament-20261301-000000.db", "filament-20260101-000000.db.bak", "README"];
      for (const f of foreign) fs.writeFileSync(path.join(dir, f), "keep");
      fs.writeFileSync(path.join(dir, ".filament-20200101-000000.db.tmp"), "keep");
      // a folder and a link with a name of the pattern, older than every copy: they are not regular files, so not candidates
      fs.mkdirSync(path.join(dir, "filament-20200101-000000.db"));
      const linked = linkIfAllowed(path.join(dir, "notes.txt"), path.join(dir, "filament-20200102-000000.db"));
      const names = Array.from({ length: 10 }, (_, i) => seed(at(-(11 - i) * 3600)));
      await createBackup(T0);
      const left = listing();
      for (const f of foreign) expect(left, f).toContain(f);
      expect(left).toContain(".filament-20200101-000000.db.tmp");
      expect(left).toContain("filament-20200101-000000.db");
      if (linked) expect(left).toContain("filament-20200102-000000.db");
      expect(fs.readFileSync(path.join(dir, "notes.txt"), "utf8")).toBe("keep");
      expect(left).not.toContain(names[0]);
    });

    it("does not remove the copy it just made when the clock was set back and every other copy is newer by name", async () => {
      const names = Array.from({ length: 10 }, (_, i) => seed(at(86400 + i * 3600)));
      const r = await createBackup(T0);
      const left = listing();
      expect(left).toHaveLength(10);
      expect(left).toContain(r.file_name);
      // the one that went is the oldest of the OTHERS
      expect(left).not.toContain(names[0]);
    });
  });

  describe("a failure", () => {
    it("leaves no copy and no half-written file, answers without a path, and logs the kind only", async () => {
      const secret = path.join(dataDir, "owner-private-folder");
      vi.spyOn(databaseOps, "backupDatabaseTo").mockImplementation(async (dest) => {
        fs.writeFileSync(dest, "half");
        throw Object.assign(new Error(`ENOSPC: no space left on device, write '${secret}'`), { code: "ENOSPC" });
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const err = await createBackup(T0).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(AppError);
      expect(String((err as Error).message)).not.toContain(secret);
      expect(listing()).toEqual([]);
      const lines = logged.mock.calls.map((c) => String(c[0])).join("\n");
      expect(lines).toContain("backup.failed");
      expect(lines).toContain("ENOSPC");
      expect(lines).not.toContain(secret);
      expect(lines).not.toContain("no space left");
      // a failed copy does not hold the interval and does not leave the flag set
      vi.restoreAllMocks();
      await expect(createBackup(T0)).resolves.toBeDefined();
    });

    it("writes no audit row", async () => {
      vi.spyOn(databaseOps, "backupDatabaseTo").mockRejectedValue(new Error("boom"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const before = getDb().select().from(schema.auditEvents).all().length;
      await expect(createBackup(T0)).rejects.toThrow("backup failed");
      expect(getDb().select().from(schema.auditEvents).all()).toHaveLength(before);
    });
  });
});

describe("the backup_create tool, as an agent calls it", () => {
  const token = createApiToken("agent-a");
  const ctx: McpContext = { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() };
  let rpcId = 0;
  const call = async (args: unknown = {}) => {
    const r = await handleMcpMessage(
      { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: "filament_backup_create", arguments: args } },
      ctx,
    );
    if (!r || !("result" in r)) throw new Error("expected a result");
    const res = r.result as { content: { text: string }[]; isError: boolean };
    return { isError: res.isError, body: JSON.parse(res.content[0]!.text) as Record<string, unknown> };
  };

  it("is listed as a write that is not destructive and not idempotent", async () => {
    const r = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx);
    const tools = (r as { result: { tools: { name: string; annotations: Record<string, boolean>; description: string }[] } }).result.tools;
    const t = tools.find((x) => x.name === "filament_backup_create")!;
    expect(t.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    // the description says what the copy does not hold, how often it can be made and that restoring is by hand
    expect(t.description).toMatch(/NOT in the copy/);
    expect(t.description).toMatch(/10 minutes/);
    expect(t.description).toMatch(/by hand/);
  });

  it("makes a copy and logs it as the agent's call; a second call at once is rate_limited with the seconds to wait", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const before = getDb().select().from(schema.auditEvents).all().length;
    const first = await call();
    expect(first.isError).toBe(false);
    expect(first.body).toMatchObject({ file_name: "filament-20260305-103000.db", kept: 1 });
    expect(JSON.stringify(first.body)).not.toContain(dataDir);

    vi.setSystemTime(at(100));
    const second = await call();
    expect(second.isError).toBe(true);
    expect(second.body.error).toMatchObject({
      code: "rate_limited",
      details: { key: "backupCopy.error.rateLimited", retry_after_seconds: 500 },
    });
    expect((second.body.error as { message: string }).message).toBe(
      "A backup was made less than 10 minutes ago. Try again in 500 seconds.",
    );
    expect(listing()).toEqual(["filament-20260305-103000.db"]);

    // after the interval a copy is made again (the copy of the first call is not forgotten: the time is on disk)
    vi.setSystemTime(at(600));
    expect((await call()).isError).toBe(false);
    expect(listing()).toHaveLength(2);

    const rows = getDb().select().from(schema.auditEvents).all().slice(before);
    const backups = rows.filter((r) => r.action === "backup");
    expect(backups).toHaveLength(2);
    for (const r of backups) expect(r).toMatchObject({ entity: "system", source: "mcp", actor: "agent-a" });
    // the call's own audit row replaced the fallback row: no "call" row for the capability
    expect(rows.filter((r) => r.action === "call" && r.summary.startsWith("backup_create"))).toEqual([]);
  });

  it("a call that finds a copy being made is rate_limited with the short wait of 5 seconds, not the 600 of the interval", async () => {
    const first = call();
    const second = await call();
    expect(second.isError).toBe(true);
    expect(second.body.error).toMatchObject({
      code: "rate_limited",
      details: { key: "backupCopy.error.running", retry_after_seconds: 5 },
      message: "A backup is being made right now. Try again in 5 seconds.",
    });
    expect((await first).isError).toBe(false);
  });

  it("says in the description and in both docs that the copy holds the token hashes, so a restore brings revoked tokens back", () => {
    const cap = exposedTools().find((c) => c.name === "backup_create")!;
    expect(cap.description).toMatch(/hashes of the access tokens/);
    expect(cap.description).toMatch(/revoked since/);
    const root = path.resolve(import.meta.dirname, "..");
    const en = fs.readFileSync(path.join(root, "docs/en/3-operations.md"), "utf8");
    const hu = fs.readFileSync(path.join(root, "docs/hu/3-operations.md"), "utf8");
    expect(en).toMatch(/holds the hashes of the access tokens: restoring an old copy brings back the tokens that were revoked since/);
    expect(hu).toMatch(/tokenek hash-eit is tartalmazza: egy régi másolat visszaállítása a közben visszavont tokeneket is visszahozza/);
    // the copies are on the machine: ten calls push the old ones out, and only a copy of the folder kept elsewhere is durable
    expect(en).toMatch(/same machine as the data\. Whoever holds a token can push the old copies out with ten calls, ten minutes apart/);
    expect(en).toMatch(/only a copy of the `backups` folder that you keep outside this machine/);
    expect(hu).toMatch(/ugyanazon a gépen vannak, mint az adat\. Egy token birtokosa tíz hívással, tíz percenként kiforgathatja/);
    expect(hu).toMatch(/csak a `backups` mappa gépen kívül őrzött másolata/);
    // and what the sentence says is the code: ten stay, ten minutes apart
    expect(BACKUP_KEEP).toBe(10);
    expect(BACKUP_MIN_INTERVAL_S).toBe(600);
  });

  it("takes no field (an unknown one is refused and nothing is written)", async () => {
    for (const args of [{ path: "/tmp/x" }, { confirm: true }, { client_ref: "r-1" }]) {
      const r = await call(args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
      expect(r.body.error).toMatchObject({ code: "invalid_input" });
    }
    expect(listing()).toEqual([]);
  });

  it("answers internal, with no path and no cause, when the copy cannot be made", async () => {
    vi.spyOn(databaseOps, "backupDatabaseTo").mockRejectedValue(new Error(`EACCES: permission denied, open '${dataDir}/x'`));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await call();
    expect(r.isError).toBe(true);
    expect(r.body.error).toMatchObject({ code: "internal", message: "The server could not carry out the call." });
    expect(JSON.stringify(r.body)).not.toContain(dataDir);
    expect(JSON.stringify(r.body)).not.toContain("EACCES");
    expect(listing()).toEqual([]);
  });
});
