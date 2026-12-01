import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as quitGet, POST as quitPost } from "@/app/api/quit/route";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as fileGet } from "@/app/api/files/[id]/route";
import { createProfile } from "@/server/profiles";
import { saveUpload } from "@/server/uploads";
import { profile } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const PDF = new Uint8Array([...Buffer.from("%PDF-1.7\n")]);

describe("GET /api/health: the database answers", () => {
  it("answers ok with no-store caching when the database is reachable", async () => {
    const res = healthGet();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok", db: "ok" });
  });
});

describe("/api/quit: the quit switch, both ways", () => {
  it("reports disabled and refuses a quit when the switch is off", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "");
    expect(await (await quitGet()).json()).toEqual({ enabled: false });
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const res = quitPost(new Request("http://localhost/api/quit", { method: "POST", headers: { "x-fc-quit": "1" } }) as never);
    expect(res.status).toBe(403);
    expect(exit).not.toHaveBeenCalled();
  });

  it("with the switch on and the custom header, accepts the quit and exits after the response", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    vi.useFakeTimers();
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    expect(await (await quitGet()).json()).toEqual({ enabled: true });
    const res = quitPost(new Request("http://localhost/api/quit", { method: "POST", headers: { "x-fc-quit": "1" } }) as never);
    expect(res.status).toBe(200);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("refuses a request without the custom header even when the switch is on", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const res = quitPost(new Request("http://localhost/api/quit", { method: "POST" }) as never);
    expect(res.status).toBe(403);
    expect(exit).not.toHaveBeenCalled();
  });
});

describe("GET /api/files/[id]: a stored document, by id", () => {
  it("returns the file with its type and a sandboxed content policy", async () => {
    const id = createProfile(profile());
    const r = await saveUpload(id, new File([PDF], "datasheet.pdf"), "tds");
    if (!r.ok) throw new Error("upload should have been stored");
    const res = await fileGet(new Request("http://localhost/api/files/x") as never, { params: Promise.resolve({ id: String(r.id) }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(res.headers.get("Content-Disposition")).toContain("datasheet.pdf");
    expect(Number(res.headers.get("Content-Length"))).toBe(PDF.length);
  });

  it("answers not found for an id that is not a positive whole number, or that has no document", async () => {
    for (const bad of ["0", "-3", "abc", "1.5", "987654"]) {
      const res = await fileGet(new Request("http://localhost/api/files/x") as never, { params: Promise.resolve({ id: bad }) });
      expect(res.status).toBe(404);
    }
  });
});
