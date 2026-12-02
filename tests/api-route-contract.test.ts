import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { GET as backupGet } from "@/app/api/backup/route";
import { GET as exportGet } from "@/app/api/export/route";
import { GET as fileGet } from "@/app/api/files/[id]/route";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as quitGet, POST as quitPost } from "@/app/api/quit/route";
import { proxy } from "@/proxy";
import { createProfile } from "@/server/profiles";
import { getDocument, saveUpload } from "@/server/uploads";
import { profile } from "./helpers";

// Contract (characterization) tests for the HTTP routes: per route and per branch, the status, the complete
// header set and the body. They pin today's wire behavior, including the inconsistent cache headers, so a
// later refactor of the response code can be proven behavior-preserving. They must stay unchanged by it.

// A switch that lets one test make the database fail without touching the real one.
const fail = vi.hoisted(() => ({ sqlite: false, backup: false }));
vi.mock("@/db/client", async (importActual) => {
  const actual = await importActual<typeof import("@/db/client")>();
  return {
    ...actual,
    getSqlite: () => {
      if (fail.sqlite) throw new Error("database unavailable");
      const real = actual.getSqlite();
      if (!fail.backup) return real;
      return new Proxy(real, {
        get: (target, prop) => {
          if (prop === "backup") return () => Promise.reject(new Error("backup failed"));
          const value = Reflect.get(target, prop);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

afterEach(() => {
  fail.sqlite = false;
  fail.backup = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The complete response header set as a plain, lower-cased object. */
const headersOf = (res: Response) => Object.fromEntries(res.headers.entries());

const PDF = new Uint8Array([...Buffer.from("%PDF-1.7\n")]);
const quitReq = (headers: Record<string, string> = {}) => new Request("http://localhost/api/quit", { method: "POST", headers }) as never;

describe("contract: GET /api/health", () => {
  it("200: JSON body, no-store, nothing else", async () => {
    const res = healthGet();
    expect(res.status).toBe(200);
    expect(headersOf(res)).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(await res.json()).toEqual({ status: "ok", db: "ok" });
  });

  it("503: the error body, and NO cache header", async () => {
    fail.sqlite = true;
    const res = healthGet();
    expect(res.status).toBe(503);
    expect(headersOf(res)).toEqual({ "content-type": "application/json" });
    expect(await res.json()).toEqual({ status: "error", db: "unavailable" });
  });
});

describe("contract: /api/quit", () => {
  it("GET: the enabled flag follows the environment, always no-store", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    const on = quitGet();
    expect(on.status).toBe(200);
    expect(headersOf(on)).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(await on.json()).toEqual({ enabled: true });
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "0");
    const off = quitGet();
    expect(headersOf(off)).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(await off.json()).toEqual({ enabled: false });
  });

  it("POST 403: refused with no-store when the switch is off, or the custom header is missing or wrong", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "0");
    const switchOff = quitPost(quitReq({ "x-fc-quit": "1" }));
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    const noHeader = quitPost(quitReq());
    const wrongHeader = quitPost(quitReq({ "x-fc-quit": "yes" }));
    for (const res of [switchOff, noHeader, wrongHeader]) {
      expect(res.status).toBe(403);
      expect(headersOf(res)).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
      expect(await res.json()).toEqual({ ok: false });
    }
    expect(exit).not.toHaveBeenCalled();
  });

  it("POST 200: accepted with no-store, and the process exits only after the 300 ms delay", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    vi.useFakeTimers();
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const res = quitPost(quitReq({ "x-fc-quit": "1" }));
    expect(res.status).toBe(200);
    expect(headersOf(res)).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(await res.json()).toEqual({ ok: true });
    vi.advanceTimersByTime(299);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(0);
  });
});

describe("contract: GET /api/export", () => {
  const STAMP = /\d{4}-\d{2}-\d{2}/;

  it("json (also the default without a format): attachment, JSON type, no-store", async () => {
    createProfile(profile({ productName: "Contract", sku: "CON-1" }));
    for (const url of ["http://localhost/api/export?format=json", "http://localhost/api/export", "http://localhost/api/export?format="]) {
      const res = await exportGet(new Request(url));
      // an empty format= is not the same as a missing one: only the missing one falls back to json
      if (url.endsWith("format=")) {
        expect(res.status).toBe(400);
        continue;
      }
      expect(res.status).toBe(200);
      const h = headersOf(res);
      expect(h["content-type"]).toBe("application/json; charset=utf-8");
      expect(h["cache-control"]).toBe("no-store");
      expect(h["content-disposition"]).toMatch(new RegExp(`^attachment; filename="filament-catalog-${STAMP.source}\\.json"$`));
      expect(Object.keys(h).sort()).toEqual(["cache-control", "content-disposition", "content-type"]);
      expect(JSON.parse(await res.text())).toBeTypeOf("object");
    }
  });

  it("csv-profiles and csv-spools: attachment, CSV type, no-store, a dated .csv name", async () => {
    for (const format of ["csv-profiles", "csv-spools"]) {
      const res = await exportGet(new Request(`http://localhost/api/export?format=${format}`));
      expect(res.status).toBe(200);
      const h = headersOf(res);
      expect(h["content-type"]).toBe("text/csv; charset=utf-8");
      expect(h["cache-control"]).toBe("no-store");
      expect(h["content-disposition"]).toMatch(new RegExp(`^attachment; filename=".+-${STAMP.source}\\.csv"$`));
      expect(Object.keys(h).sort()).toEqual(["cache-control", "content-disposition", "content-type"]);
    }
  });

  it("400: an unknown, differently cased or empty format gets the exact error body and NO cache header", async () => {
    for (const format of ["xml", "JSON", "csv", "csv-profiles ", ""]) {
      const res = await exportGet(new Request(`http://localhost/api/export?format=${encodeURIComponent(format)}`));
      expect(res.status).toBe(400);
      expect(headersOf(res)).toEqual({ "content-type": "application/json" });
      expect(await res.json()).toEqual({ error: "bad_format", message: "format: json | csv-profiles | csv-spools" });
    }
  });

  it("with repeated format parameters the first one wins", async () => {
    const res = await exportGet(new Request("http://localhost/api/export?format=csv-spools&format=xml"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
  });
});

describe("contract: GET /api/backup", () => {
  it("200: SQLite bytes, exact length, attachment name, no-store, nothing else", async () => {
    createProfile(profile({ productName: "Backup contract" }));
    const res = await backupGet();
    expect(res.status).toBe(200);
    const h = headersOf(res);
    expect(h["content-type"]).toBe("application/vnd.sqlite3");
    expect(h["cache-control"]).toBe("no-store");
    expect(h["content-disposition"]).toMatch(/^attachment; filename="filament-catalog-backup-\d{8}-\d{4}\.db"$/);
    expect(Object.keys(h).sort()).toEqual(["cache-control", "content-disposition", "content-length", "content-type"]);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(h["content-length"]).toBe(String(bytes.length));
    expect(new TextDecoder().decode(bytes.subarray(0, 15))).toBe("SQLite format 3");
  });

  it("500: a failing backup answers the error body with NO cache header, and the temp directory is removed", async () => {
    fail.backup = true;
    const created = trackedTempDirs();
    const res = await backupGet();
    expect(res.status).toBe(500);
    expect(headersOf(res)).toEqual({ "content-type": "application/json" });
    expect(await res.json()).toEqual({ error: "backup_failed" });
    expectOwnTempDirGone(created);
  });

  it("removes the temp directory after a successful backup too", async () => {
    const created = trackedTempDirs();
    await backupGet();
    expectOwnTempDirGone(created);
  });
});

describe("contract: GET /api/files/[id]", () => {
  const call = (id: string) => fileGet(new Request("http://localhost/api/files/x") as never, { params: Promise.resolve({ id }) });

  it("200: the stored bytes with type, length, inline UTF-8 name, the sandbox policy and a private one-hour cache", async () => {
    const id = createProfile(profile());
    const r = await saveUpload(id, new File([PDF], "adatlap árvíztűrő.pdf"), "tds");
    if (!r.ok) throw new Error("upload should have been stored");
    const res = await call(String(r.id));
    expect(res.status).toBe(200);
    expect(headersOf(res)).toEqual({
      "content-type": "application/pdf",
      "content-length": String(PDF.length),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent("adatlap árvíztűrő.pdf")}`,
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "cache-control": "private, max-age=3600",
    });
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
  });

  it("404: an id that is not a positive whole number, or without a document, gets the exact body and NO cache header", async () => {
    for (const bad of ["0", "-3", "abc", "1.5", "", " ", "1e3", "987654", "Infinity", "NaN"]) {
      const res = await call(bad);
      expect(res.status, `id ${JSON.stringify(bad)}`).toBe(404);
      expect(headersOf(res)).toEqual({ "content-type": "application/json" });
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });

  it("404: a document whose stored file is gone, or whose stored name is not one the app wrote, is not served either", async () => {
    const pid = createProfile(profile());
    const gone = await saveUpload(pid, new File([PDF], "gone.pdf"), "tds");
    const odd = await saveUpload(pid, new File([PDF], "odd.pdf"), "tds");
    if (!gone.ok || !odd.ok) throw new Error("uploads should have been stored");
    fs.rmSync(getDocument(gone.id)!.file);
    // the file of the odd one EXISTS under the odd name: only the stored-name rule (32 hex digits + a known extension) refuses it
    const stored = getDocument(odd.id)!.file;
    fs.copyFileSync(stored, path.join(path.dirname(stored), "odd-name.pdf"));
    getDb().update(schema.documents).set({ storedName: "odd-name.pdf" }).where(eq(schema.documents.id, odd.id)).run();
    for (const id of [gone.id, odd.id]) {
      const res = await call(String(id));
      expect(res.status).toBe(404);
      expect(headersOf(res)).toEqual({ "content-type": "application/json" });
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });
});

describe("contract: the host guard in the proxy stays a plain-text 403", () => {
  it("answers a foreign host with a plain-text, no-store 403 (middleware, not a route handler)", async () => {
    const res = proxy(new Request("http://evil.example/api/health", { headers: { host: "evil.example" } }) as never);
    expect(res.status).toBe(403);
    expect(headersOf(res)).toEqual({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    expect(await res.text()).toBe("Forbidden: this app only answers on 127.0.0.1 / localhost.\n");
  });
});

/**
 * The temp directories THIS call creates: the route's own fs.mkdtempSync results, recorded by a pass-through spy.
 * Not a before/after listing of the shared temp directory: another test file's backup runs in a different worker
 * against the same directory, and its in-flight directory must not be able to fail this file.
 */
function trackedTempDirs(): string[] {
  const created: string[] = [];
  const real = fs.mkdtempSync;
  vi.spyOn(fs, "mkdtempSync").mockImplementation(((prefix: string, options?: never) => {
    const dir = real(prefix, options);
    created.push(dir);
    return dir;
  }) as never);
  return created;
}

/** The call made exactly one temp directory (so the spy was really in place) and it is gone again. */
function expectOwnTempDirGone(created: string[]) {
  expect(created).toHaveLength(1);
  expect(path.basename(created[0])).toMatch(/^filament-catalog-backup-/);
  expect(fs.existsSync(created[0])).toBe(false);
}
