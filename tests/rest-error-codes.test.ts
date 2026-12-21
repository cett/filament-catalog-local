import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { log } from "@/lib/log";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, getCapability } from "@/server/capabilities";
import { ERROR_CODES } from "@/server/error-codes";
import { MAX_BODY_BYTES } from "@/server/http-guard";
import { handleRestRequest } from "@/server/rest/endpoint";
import { addSpoolEvent } from "@/server/stock";
import { newSpool } from "./capabilities-helpers";

// Every code of the error table reaches the client through a REAL path of the endpoint, with the HTTP status of the table and the one
// error shape. A code with no case here fails the test, so a new code cannot be added to the table without a path that proves it.
// Two codes cannot be provoked by an exposed capability today (confirm_required and conflict need a destructive one, and none is
// exposed before the later slice): they are provoked through a capability that is added to the exposed set for this file only.

let extraExposed: string[] = [];
vi.mock("@/server/mcp/protocol", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/mcp/protocol")>();
  const { CAPABILITIES: all } = await import("@/server/capabilities");
  return { ...real, exposedTools: () => [...real.exposedTools(), ...extraExposed.map((n) => all.find((c) => c.name === n)!)] };
});

const HOST = "127.0.0.1:3210";
let token: string;
beforeEach(() => {
  extraExposed = [];
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  saveRestEnabled(true);
  token = createApiToken("agent-a").token;
});

type Opts = { token?: string | null; origin?: string; query?: Record<string, unknown>; body?: unknown; raw?: string };
const rest = (name: string, o: Opts = {}) => {
  const cap = getCapability(name);
  const method = cap?.method ?? "GET";
  const query = o.query ? "?" + new URLSearchParams(Object.entries(o.query).map(([k, v]) => [k, String(v)])).toString() : "";
  const headers: Record<string, string> = { host: HOST };
  if (o.token !== null) headers.authorization = `Bearer ${o.token ?? token}`;
  if (o.origin !== undefined) headers.origin = o.origin;
  return handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}${query}`, {
      method,
      headers,
      body: method === "GET" ? undefined : (o.raw ?? JSON.stringify(o.body ?? {})),
    }),
    name,
  );
};

/** A spool with two stored measures, and the first of its events (for the edit and delete previews). */
function spoolWithEvents() {
  const s = newSpool({ initialWeightG: 1000 });
  for (const [at, g] of [
    ["2026-04-01", 900],
    ["2026-04-10", 700],
  ] as const)
    addSpoolEvent(s.id, {
      type: "measure",
      at,
      remainingG: g,
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
      note: null,
      printNote: null,
      printFailed: false,
    } as never);
  const events = getDb()
    .select()
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, s.id))
    .all()
    .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  return { ...s, first: events[0]!, last: events[events.length - 1]! };
}

/** One way to provoke each code of the table. A function, so that the state is made when the case runs. */
const CASES: Record<keyof typeof ERROR_CODES, () => Promise<Response>> = {
  invalid_input: () => rest("spool_list", { query: { limit: "x" } }),
  unauthorized: () => rest("spool_list", { token: null }),
  forbidden_origin: () => rest("spool_list", { origin: "https://other.example" }),
  not_found: () => rest("spool_get", { query: { spool_code: "NO-SUCH" } }),
  method_not_allowed: () =>
    handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_list`, { method: "DELETE", headers: { host: HOST, authorization: `Bearer ${token}` } }),
      "spool_list",
    ),
  payload_too_large: () => rest("print_add", { raw: "x".repeat(MAX_BODY_BYTES + 1) }),
  // a repeat of the reference with another input
  client_ref_conflict: async () => {
    const s = newSpool();
    const body = { name: "a", at: "2026-03-01", lines: [{ spool_code: s.code, used_g: 1 }], client_ref: "ref-e" };
    expect((await rest("print_add", { body })).status).toBe(200);
    return rest("print_add", { body: { ...body, name: "b" } });
  },
  // the line is dated before a stored event of its spool
  rule_violation: () => {
    const s = spoolWithEvents();
    return rest("print_add", { body: { name: "late", at: "2026-01-01", lines: [{ spool_code: s.code, used_g: 1 }] } });
  },
  // the data changed since the preview (here: a fingerprint that is not the preview's)
  preview_stale: () => {
    const s = spoolWithEvents();
    return rest("spool_event_apply", { body: { spool_code: s.code, change: "delete", event_id: s.last.id, fingerprint: "0".repeat(16) } });
  },
  // a drying dated before a stored event is not written without a preview
  preview_required: () => {
    const s = spoolWithEvents();
    return rest("spool_dry_batch", { body: { spool_codes: [s.code], dry_temp_c: 50, dry_hours: 4, at: "2026-01-01" } });
  },
  internal: () => {
    const run = vi.spyOn(getCapability("spool_list")!, "run").mockImplementation(() => {
      throw new Error("injected");
    });
    return rest("spool_list").finally(() => run.mockRestore());
  },
  // the destructive profile_delete is exposed for this file only, and called without confirm
  confirm_required: () => {
    extraExposed = ["profile_delete"];
    const s = newSpool();
    return rest("profile_delete", { body: { profile_id: s.pid } });
  },
  // a second backup right after the first: the interval of ten minutes
  rate_limited: async () => {
    await rest("backup_create", { body: {} });
    return rest("backup_create", { body: {} });
  },
  // the same capability with confirm, on a profile that still has stock
  conflict: () => {
    extraExposed = ["profile_delete"];
    const s = newSpool();
    return rest("profile_delete", { body: { profile_id: s.pid, confirm: true } });
  },
};

describe("every code of the error table has a real path on the endpoint", () => {
  it("has a case for every code, and none for a code that is not in the table", () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(ERROR_CODES).sort());
  });

  it.each(Object.keys(ERROR_CODES))("%s: the status of the table, the code, one error shape, no CORS, no cache", async (code) => {
    const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
    const r = await CASES[code as keyof typeof ERROR_CODES]();
    spy.mockRestore();
    expect(r.status, `${code} answered ${r.status}`).toBe(ERROR_CODES[code as keyof typeof ERROR_CODES]);
    const body = (await r.json()) as { error: { code: string; message: string } };
    expect(Object.keys(body)).toEqual(["error"]);
    expect(body.error.code).toBe(code);
    expect(typeof body.error.message).toBe("string");
    expect(body.error.message.length).toBeGreaterThan(0);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect([...r.headers.keys()].filter((h) => h.startsWith("access-control-"))).toEqual([]);
  });

  it("rate_limited carries Retry-After, the whole seconds of details.retry_after_seconds, and no other code carries one", async () => {
    const r = await CASES.rate_limited();
    const body = (await r.json()) as { error: { details: { retry_after_seconds: number } } };
    const wait = body.error.details.retry_after_seconds;
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
    expect(r.headers.get("retry-after")).toBe(String(wait));
    expect((await CASES.not_found()).headers.get("retry-after")).toBeNull();
    expect((await CASES.invalid_input()).headers.get("retry-after")).toBeNull();
  });

  it("an internal fault is logged and its cause is not in the answer", async () => {
    const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
    const r = await CASES.internal();
    expect(JSON.stringify(await r.json())).not.toContain("injected");
    expect(spy).toHaveBeenCalledWith("capability.internal", expect.anything());
    spy.mockRestore();
  });

  it("a capability that is not exposed stays a 404 although the registry has it (the extra exposure is only this file's)", async () => {
    expect(CAPABILITIES.some((c) => c.name === "profile_delete")).toBe(true);
    const r = await rest("profile_delete", { body: { profile_id: 1 } });
    expect(r.status).toBe(404);
  });
});
