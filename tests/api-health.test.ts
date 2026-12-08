import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/health answers from what pingDatabase does: ok when it returns, 503 when it throws. The failing branch
// needs a database that does not answer, so the ping is replaced here (the working one is in api-routes.test.ts).

const ping = vi.hoisted(() => ({ calls: 0, fails: false }));
vi.mock("@/server/database-ops", () => ({
  pingDatabase: () => {
    ping.calls += 1;
    if (ping.fails) throw new Error("database unavailable");
  },
  backupDatabaseTo: () => Promise.resolve(),
}));

import { GET } from "@/app/api/health/route";

beforeEach(() => {
  ping.calls = 0;
  ping.fails = false;
});

describe("GET /api/health follows the ping", () => {
  it("200 with the ok body and no-store when the ping returns", async () => {
    const res = GET();
    expect(ping.calls).toBe(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok", db: "ok" });
  });

  it("503 with the unavailable body and no cache header when the ping throws", async () => {
    ping.fails = true;
    const res = GET();
    expect(ping.calls).toBe(1);
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBeNull();
    expect(await res.json()).toEqual({ status: "error", db: "unavailable" });
  });
});
