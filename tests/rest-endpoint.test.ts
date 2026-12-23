import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { REST_ENABLED_KEY } from "@/lib/app-settings";
import { log } from "@/lib/log";
import { newSpool } from "./capabilities-helpers";
import { authenticateToken, createApiToken, revokeApiToken } from "@/server/api-tokens/store";
import { hashToken } from "@/server/api-tokens/token";
import { getRestEnabled, saveRestEnabled } from "@/server/app-settings";
import { ERROR_CODES } from "@/server/error-codes";
import { MAX_BODY_BYTES } from "@/server/http-guard";
import { exposedTools } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";

// The HTTP rules of GET|POST /api/v1/<capability>: the switch (off is one 404 for everything), the Origin, the token (one 401 for every
// failure), the name (unknown and not exposed are the same 404), the method (405 + Allow over the whole registry), the input of a GET
// and of a POST, the body cap, the error shape, and the audit row of a write. The function is called with a Request, as the route does.

vi.mock("@/server/api-tokens/store", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/api-tokens/store")>();
  return { ...real, authenticateToken: vi.fn(real.authenticateToken) };
});

vi.mock("@/server/app-settings", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/app-settings")>();
  return { ...real, getRestEnabled: vi.fn(real.getRestEnabled) };
});

const HOST = "127.0.0.1:3210";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

type Opts = {
  method?: string;
  token?: string | null;
  auth?: string;
  origin?: string;
  body?: BodyInit | null;
  query?: string;
  host?: string;
};
const send = (name: string, o: Opts = {}) => {
  const headers: Record<string, string> = { host: o.host ?? HOST, "content-type": "application/json" };
  if (o.auth !== undefined) headers.authorization = o.auth;
  else if (o.token !== null && o.token !== undefined) headers.authorization = `Bearer ${o.token}`;
  if (o.origin !== undefined) headers.origin = o.origin;
  const method = o.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  return handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}${o.query ?? ""}`, { method, headers, body: hasBody ? (o.body ?? "{}") : undefined }),
    name,
  );
};
const bodyOf = async (r: Response) => ({ status: r.status, text: await r.text() });
const errorOf = async (r: Response) => (await r.json()) as { error: { code: string; message: string; details?: unknown } };

let token: string;
let tokenId: number;
beforeEach(() => {
  // the stored references point at their token, so they go first
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  getSqlite().prepare("DELETE FROM audit_events WHERE entity IN ('token', 'settings') OR source = 'rest'").run();
  saveRestEnabled(true);
  const made = createApiToken("agent-a");
  token = made.token;
  tokenId = made.id;
  vi.mocked(authenticateToken).mockClear();
});

const NOT_FOUND = { status: 404, text: '{"error":{"code":"not_found","message":"Not found."}}' };

describe("the switch", () => {
  it("is off by default: every method, path and token gets the same 404, nothing is looked up", async () => {
    getSqlite().prepare("DELETE FROM settings WHERE key = ?").run(REST_ENABLED_KEY);
    const answers = await Promise.all(
      METHODS.flatMap((method) =>
        ["spool_list", "describe", "openapi.json", "no_such_thing", "profile_delete"].flatMap((name) => [
          send(name, { method, token }).then(bodyOf),
          send(name, { method, token: null }).then(bodyOf),
          send(name, { method, token: "garbage", origin: "https://evil.example" }).then(bodyOf),
        ]),
      ),
    );
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([404]));
    // HEAD has no body by the HTTP rules; every other answer is the same one
    expect(new Set(answers.filter((a) => a.text !== "").map((a) => a.text))).toEqual(new Set([NOT_FOUND.text]));
    expect(authenticateToken).not.toHaveBeenCalled();
  });

  it("closes the endpoint at the next request when switched off, and opens it again", async () => {
    expect((await send("spool_list", { token })).status).toBe(200);
    saveRestEnabled(false);
    expect((await send("spool_list", { token })).status).toBe(404);
    saveRestEnabled(true);
    expect((await send("spool_list", { token })).status).toBe(200);
  });
});

describe("the route file", () => {
  it("hands every method of the path to the one function, so none is answered by the framework", async () => {
    const route = await import("@/app/api/v1/[capability]/route");
    expect(Object.keys(route).sort()).toEqual(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT", "dynamic", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    // the name comes from the Promise params of the segment, not from the URL
    saveRestEnabled(true);
    const req = new Request(`http://${HOST}/api/v1/ignored`, { headers: { host: HOST, authorization: `Bearer ${token}` } });
    const r = await route.GET(req, { params: Promise.resolve({ capability: "spool_list" }) });
    expect(r.status).toBe(200);
    expect((await route.GET(req, { params: Promise.resolve({ capability: "nope" }) })).status).toBe(404);
  });
});

describe("the Origin", () => {
  it("no Origin and the app's own origin pass", async () => {
    expect((await send("spool_list", { token })).status).toBe(200);
    expect((await send("spool_list", { token, origin: `http://${HOST}` })).status).toBe(200);
  });

  it.each(["https://evil.example", "http://evil.example:3210", "http://127.0.0.1:9999", "null", "not a url", "file:///etc/passwd", ""])(
    "the Origin %j is 403 forbidden_origin, even with a good token, before the token is looked at",
    async (origin) => {
      const r = await send("spool_list", { token, origin });
      expect(r.status).toBe(403);
      expect((await errorOf(r)).error.code).toBe("forbidden_origin");
      const noToken = await send("spool_list", { token: null, origin });
      expect(noToken.status).toBe(403);
      expect(authenticateToken).not.toHaveBeenCalled();
    },
  );
});

describe("the token", () => {
  it("no header, a wrong scheme, a malformed, an unknown and a revoked token are the same 401, for every name", async () => {
    revokeApiToken(tokenId);
    const answers = await Promise.all(
      ["spool_list", "no_such_thing", "profile_delete", "openapi.json"].flatMap((name) => [
        send(name, { token: null }).then(bodyOf),
        send(name, { auth: "Basic dXNlcjpwYXNz" }).then(bodyOf),
        send(name, { auth: "Bearer" }).then(bodyOf),
        send(name, { auth: "Bearer not-a-token" }).then(bodyOf),
        send(name, { auth: `Bearer  ${token}` }).then(bodyOf),
        send(name, { token: "fcm_" + "A".repeat(43) }).then(bodyOf),
        send(name, { token }).then(bodyOf),
      ]),
    );
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([401]));
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    expect(JSON.parse(answers[0]!.text).error.code).toBe("unauthorized");
  });

  it("a token of the old prefix fil_ that is still stored is the same 401 for every name, is not looked up, and its last use is not written", async () => {
    const legacy = "fil_" + "Qz9_-".repeat(8) + "Qz9";
    getSqlite()
      .prepare("INSERT INTO api_tokens (name, prefix, hash) VALUES (?, ?, ?)")
      .run("agent-legacy", legacy.slice(0, 12), hashToken(legacy));
    vi.mocked(authenticateToken).mockClear();
    const names = ["spool_list", "no_such_thing", "profile_delete", "openapi.json"];
    const answers = await Promise.all(names.map((name) => send(name, { token: legacy }).then(bodyOf)));
    const unknown = await Promise.all(names.map((name) => send(name, { token: "fcm_" + legacy.slice(4) }).then(bodyOf)));
    expect(new Set([...answers, ...unknown].map((a) => a.status))).toEqual(new Set([401]));
    // one body to the byte: the answer does not say the token was a legacy one
    expect(new Set([...answers, ...unknown].map((a) => a.text)).size).toBe(1);
    expect(authenticateToken).toHaveBeenCalledTimes(names.length);
    expect(vi.mocked(authenticateToken).mock.calls.every(([presented]) => presented.startsWith("fcm_"))).toBe(true);
    const row = getSqlite().prepare("SELECT last_used_at AS used FROM api_tokens WHERE name = 'agent-legacy'").get() as {
      used: string | null;
    };
    expect(row.used).toBeNull();
  });

  it("the 401 names the scheme and is never cached", async () => {
    const r = await send("spool_list", { token: null });
    expect(r.headers.get("www-authenticate")).toBe('Bearer realm="filament-catalog"');
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toContain("application/json");
  });

  it("a revoked token stops at the next request; the other token keeps working", async () => {
    const other = createApiToken("agent-b");
    expect((await send("spool_list", { token })).status).toBe(200);
    revokeApiToken(tokenId);
    expect((await send("spool_list", { token })).status).toBe(401);
    expect((await send("spool_list", { token: other.token })).status).toBe(200);
  });

  it("an unauthorised POST is refused before its body is read", async () => {
    const r = await send("print_add", { method: "POST", token: null, body: "x".repeat(MAX_BODY_BYTES + 10) });
    expect(r.status).toBe(401);
  });

  it("a fault of the token lookup is a logged 500 internal with no cause in the answer", async () => {
    const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
    vi.mocked(authenticateToken).mockImplementationOnce(() => {
      throw new Error("secret-db-detail");
    });
    const r = await send("spool_list", { token });
    expect(r.status).toBe(500);
    const e = await errorOf(r);
    expect(e.error.code).toBe("internal");
    expect(JSON.stringify(e)).not.toContain("secret-db-detail");
    expect(spy).toHaveBeenCalledWith("rest.endpoint", expect.anything());
    spy.mockRestore();
  });

  describe("a fault of reading the switch", () => {
    const SECRET = "SQLITE_BUSY in /data/secret-path/filament.db";
    const fault = () =>
      vi.mocked(getRestEnabled).mockImplementationOnce(() => {
        throw new Error(SECRET);
      });

    it("is the one logged 500 internal (with and without a token, GET and POST), with nothing of the cause in the answer or in the log", async () => {
      const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
      const calls: [string, Opts][] = [
        ["spool_list", { token }],
        ["spool_list", { token: null }],
        ["print_add", { method: "POST", token }],
        ["openapi.json", { token }],
      ];
      for (const [name, o] of calls) {
        spy.mockClear();
        fault();
        const r = await send(name, o);
        const { status, text } = await bodyOf(r);
        expect(status, name).toBe(500);
        expect(JSON.parse(text)).toEqual({ error: { code: "internal", message: "The server could not carry out the call." } });
        expect(r.headers.get("content-type")).toContain("application/json");
        expect(r.headers.get("cache-control")).toBe("no-store");
        expect(text).not.toContain("SQLITE_BUSY");
        expect(text).not.toContain("secret-path");
        // one line, under the endpoint's name, with the kind of the error and not its message
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0]![0]).toBe("rest.endpoint");
        const line = JSON.stringify(spy.mock.calls[0]![1]);
        expect(line).toContain("Error");
        expect(line).not.toContain("SQLITE_BUSY");
        expect(line).not.toContain("secret-path");
        // the token is not even looked up: the switch is the first step
        expect(authenticateToken).not.toHaveBeenCalled();
      }
      spy.mockRestore();
    });

    it("is not a 404 that hides the fault, and the next request is answered normally", async () => {
      const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
      fault();
      expect((await send("spool_list", { token })).status).toBe(500);
      expect((await send("spool_list", { token })).status).toBe(200);
      spy.mockRestore();
    });
  });

  it("the token is never accepted in the query", async () => {
    const r = await send("spool_list", { token: null, query: `?access_token=${token}` });
    expect(r.status).toBe(401);
    const r2 = await send("spool_list", { token, query: `?access_token=${token}` });
    expect(r2.status).toBe(400);
    expect(JSON.stringify(await errorOf(r2))).not.toContain(token);
  });
});

describe("the name", () => {
  // Handler level: these are names handed straight to the handler. "spool_list/" is a case the real HTTP path does not deliver (the
  // framework redirects a trailing slash with 308 first; e2e/24-rest-access.spec.ts pins that layer), so it pins the handler's own
  // answer to that name, not the running server's.
  it("the handler answers an unknown name and a registry entry that is not exposed with the same 404 to the byte, and nothing is written", async () => {
    const before = getSqlite().prepare("SELECT COUNT(*) AS n FROM audit_events").get() as { n: number };
    const exposed = new Set(exposedTools().map((c) => c.name));
    // the one capability that stays on the interface for good (NOT_EXPOSED_TOOLS)
    const hidden = ["settings_catalog_save"];
    for (const name of hidden) expect(exposed.has(name), name).toBe(false);
    for (const method of ["GET", "POST"]) {
      const answers = await Promise.all(
        [...hidden, "no_such_thing", "SPOOL_LIST", "spool_list/", "constructor", "__proto__", ""].map((n) =>
          send(n, { method, token }).then(bodyOf),
        ),
      );
      expect(new Set(answers.map((a) => a.text))).toEqual(new Set([NOT_FOUND.text]));
      expect(new Set(answers.map((a) => a.status))).toEqual(new Set([404]));
    }
    const after = getSqlite().prepare("SELECT COUNT(*) AS n FROM audit_events").get() as { n: number };
    expect(after.n).toBe(before.n);
  });
});

describe("the method", () => {
  // generated from the registry: every exposed capability x every method
  it("every exposed capability answers its own method and 405 + Allow to all the others", async () => {
    const caps = exposedTools();
    expect(caps.length).toBeGreaterThan(10);
    for (const cap of caps) {
      for (const method of METHODS) {
        if (method === cap.method) continue;
        const r = await send(cap.name, { method, token });
        expect(r.status, `${method} ${cap.name}`).toBe(405);
        expect(r.headers.get("allow"), `${method} ${cap.name}`).toBe(cap.method);
        expect(r.headers.get("cache-control")).toBe("no-store");
        if (method !== "HEAD") expect((await errorOf(r)).error.code).toBe("method_not_allowed");
      }
    }
  });

  it("the method is checked after the token: a wrong method without a token is the 401", async () => {
    expect((await send("spool_list", { method: "DELETE", token: null })).status).toBe(401);
  });

  it("the writes are POST and the reads without a body are GET", () => {
    for (const c of exposedTools()) expect(c.method, c.name).toBe(c.kind === "read" && !c.body ? "GET" : "POST");
  });
});

describe("a GET", () => {
  it("answers 200 with the value as the body, JSON, never cached, with no CORS header", async () => {
    const s = newSpool();
    const r = await send("spool_get", { token, query: `?spool_code=${s.code}` });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toContain("application/json");
    expect([...r.headers.keys()].filter((h) => h.startsWith("access-control-"))).toEqual([]);
    const v = (await r.json()) as { code: string };
    expect(v.code).toBe(s.code);
  });

  it("types the query from the schema: a number, a boolean; a bad value is a 400 invalid_input with the field", async () => {
    expect((await send("spool_list", { token, query: "?limit=2&hide_demo=true" })).status).toBe(200);
    for (const query of ["?limit=abc", "?limit=", "?limit=1e1", "?limit=1.5", "?hide_demo=1", "?hide_demo="]) {
      const r = await send("spool_list", { token, query });
      expect(r.status, query).toBe(400);
      const e = await errorOf(r);
      expect(e.error.code).toBe("invalid_input");
      expect(JSON.stringify(e.error.details)).toContain(query.slice(1).split("=")[0]!);
    }
  });

  it("a repeated parameter and an unknown parameter are 400, and an out-of-range value is the executor's 400", async () => {
    expect((await send("spool_list", { token, query: "?limit=1&limit=2" })).status).toBe(400);
    expect((await send("spool_list", { token, query: "?nope=1" })).status).toBe(400);
    expect((await send("spool_list", { token, query: "?limit=0" })).status).toBe(400);
    expect((await send("spool_list", { token, query: "?limit=201" })).status).toBe(400);
  });

  it("never reads a body", async () => {
    const req = new Request(`http://${HOST}/api/v1/spool_list`, {
      method: "GET",
      headers: { host: HOST, authorization: `Bearer ${token}` },
    });
    const text = vi.spyOn(req, "text");
    const r = await handleRestRequest(req, "spool_list");
    expect(r.status).toBe(200);
    expect(text).not.toHaveBeenCalled();
  });

  it("a domain refusal keeps its code and status: an unknown spool is 404 not_found in the one error shape", async () => {
    const r = await send("spool_get", { token, query: "?spool_code=NO-SUCH" });
    expect(r.status).toBe(ERROR_CODES.not_found);
    const e = await errorOf(r);
    expect(Object.keys(e)).toEqual(["error"]);
    expect(e.error.code).toBe("not_found");
    expect(typeof e.error.message).toBe("string");
  });
});

describe("a POST", () => {
  const printBody = (code: string) => JSON.stringify({ name: "benchy", at: "2026-01-02", lines: [{ spool_code: code, used_g: 10 }] });
  const auditRows = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.source, "rest")).all();

  it("carries a write out: 200, the value, and the audit row says REST and the name of the token", async () => {
    const s = newSpool();
    const r = await send("print_add", { method: "POST", token, body: printBody(s.code) });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { id: number }).id).toBeGreaterThan(0);
    const rows = auditRows();
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((a) => a.actor))).toEqual(new Set(["agent-a"]));
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("an empty body is {} (the input rules refuse it), a body that is not a JSON object is 400 and is never quoted", async () => {
    const empty = await send("print_add", { method: "POST", token, body: "" });
    expect(empty.status).toBe(400);
    expect((await errorOf(empty)).error.code).toBe("invalid_input");
    for (const body of ["{ not json", "[1,2]", "null", "42", '"text-SECRET-MARK"', "{ SECRET-MARK"]) {
      const r = await send("print_add", { method: "POST", token, body });
      expect(r.status, body).toBe(400);
      const text = await r.text();
      expect(text).not.toContain("SECRET-MARK");
      expect(JSON.parse(text).error.code).toBe("invalid_input");
    }
  });

  it("a query string is refused (the input of a POST is its body), a token in it too", async () => {
    const s = newSpool();
    const r = await send("print_add", { method: "POST", token, body: printBody(s.code), query: `?access_token=${token}` });
    expect(r.status).toBe(400);
    expect(await r.text()).not.toContain(token);
    expect(auditRows()).toHaveLength(0);
  });

  it("the refusal names the body as the place of the input, and the token is in no log line or audit row either", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void lines.push(JSON.stringify(a))),
    );
    const s = newSpool();
    const r = await send("print_add", { method: "POST", token, body: printBody(s.code), query: `?access_token=${token}&x=1` });
    spies.forEach((spy) => spy.mockRestore());
    expect(r.status).toBe(400);
    const e = await errorOf(r);
    expect(e.error.code).toBe("invalid_input");
    // one detail per parameter name, each saying that a POST takes its input in the body
    expect(e.error.details).toEqual([
      { path: "access_token", message: expect.stringMatching(/in the body/) },
      { path: "x", message: expect.stringMatching(/in the body/) },
    ]);
    expect(JSON.stringify(e)).not.toContain(token);
    expect(lines.filter((l) => l.includes(token))).toEqual([]);
    expect(JSON.stringify(getSqlite().prepare("SELECT * FROM audit_events").all())).not.toContain(token);
  });

  it("an empty query string (a bare ?) is no query: the POST goes through", async () => {
    const s = newSpool();
    const r = await send("spool_update", {
      method: "POST",
      token,
      body: JSON.stringify({ spool_code: s.code, location: "Shelf Q" }),
      query: "?",
    });
    expect(r.status).toBe(200);
  });

  it("one byte over the cap is 413, by the stream and by the declared length; the cap itself is read", async () => {
    const pad = (n: number) => "{" + " ".repeat(n - 2) + "}";
    const atCap = await send("print_add", { method: "POST", token, body: pad(MAX_BODY_BYTES) });
    expect(atCap.status).toBe(400); // read, and refused by the input rules, not by the cap
    const over = await send("print_add", { method: "POST", token, body: pad(MAX_BODY_BYTES + 1) });
    expect(over.status).toBe(413);
    expect((await errorOf(over)).error.code).toBe("payload_too_large");
    const declared = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/print_add`, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}`, "content-length": String(MAX_BODY_BYTES + 1) },
        body: "{}",
      }),
      "print_add",
    );
    expect(declared.status).toBe(413);
    // a stream with no declared length, cut at the cap
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += chunk.byteLength;
        c.enqueue(chunk);
      },
    });
    const chunked = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/print_add`, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}` },
        body: stream,
        duplex: "half",
      } as RequestInit),
      "print_add",
    );
    expect(chunked.status).toBe(413);
    expect(sent).toBeLessThan(MAX_BODY_BYTES + 4 * chunk.byteLength);
  });

  it("an unknown field, a missing one and a wrong type are a 400 with details; nothing is written", async () => {
    const s = newSpool();
    for (const body of [
      JSON.stringify({ name: "x", at: "2026-01-02", lines: [{ spool_code: s.code, used_g: 1 }], extra: 1 }),
      JSON.stringify({ at: "2026-01-02", lines: [] }),
      JSON.stringify({ name: 5, at: "2026-01-02", lines: [] }),
    ]) {
      const r = await send("print_add", { method: "POST", token, body });
      expect(r.status).toBe(400);
      const e = await errorOf(r);
      expect(e.error.code).toBe("invalid_input");
      expect(Array.isArray(e.error.details)).toBe(true);
    }
    expect(auditRows()).toHaveLength(0);
  });

  it("a fault inside the call is a logged 500 internal and the answer carries nothing of it", async () => {
    const spy = vi.spyOn(log, "error").mockImplementation(() => undefined);
    const s = newSpool();
    const exec = await import("@/server/capabilities");
    const real = exec.CAPABILITIES.find((c) => c.name === "print_add")!;
    const run = vi.spyOn(real, "run").mockImplementation(() => {
      throw new Error("secret-internal-detail");
    });
    const r = await send("print_add", { method: "POST", token, body: printBody(s.code) });
    run.mockRestore();
    expect(r.status).toBe(500);
    const text = await r.text();
    expect(JSON.parse(text).error.code).toBe("internal");
    expect(text).not.toContain("secret-internal-detail");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("the error shape", () => {
  it("every transport error is {error:{code,message}} with the status of its code and the headers of every answer", async () => {
    const cases: [Response, string][] = [
      [await send("spool_list", { token: null }), "unauthorized"],
      [await send("spool_list", { token, origin: "https://evil.example" }), "forbidden_origin"],
      [await send("no_such_thing", { token }), "not_found"],
      [await send("spool_list", { method: "POST", token }), "method_not_allowed"],
      [await send("print_add", { method: "POST", token, body: "x".repeat(MAX_BODY_BYTES + 1) }), "payload_too_large"],
      [await send("spool_list", { token, query: "?limit=x" }), "invalid_input"],
    ];
    for (const [r, code] of cases) {
      expect(r.status, code).toBe(ERROR_CODES[code as keyof typeof ERROR_CODES]);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("content-type")).toContain("application/json");
      expect([...r.headers.keys()].filter((h) => h.startsWith("access-control-"))).toEqual([]);
      const e = await errorOf(r);
      expect(Object.keys(e)).toEqual(["error"]);
      expect(e.error.code).toBe(code);
      expect(typeof e.error.message).toBe("string");
    }
  });
});
