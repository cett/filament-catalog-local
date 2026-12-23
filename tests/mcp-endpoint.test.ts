import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { MCP_ENABLED_KEY } from "@/lib/app-settings";
import { log } from "@/lib/log";
import { newSpool } from "./capabilities-helpers";
import { authenticateToken, createApiToken, revokeApiToken } from "@/server/api-tokens/store";
import { hashToken } from "@/server/api-tokens/token";
import { getMcpEnabled, saveMcpEnabled } from "@/server/app-settings";
import { MCP_MAX_BODY_BYTES, handleMcpRequest, originAllowed } from "@/server/mcp/endpoint";
import * as protocol from "@/server/mcp/protocol";

// The HTTP rules of POST /api/mcp: the switch (off is one 404 for everything), the method, the Origin, the token (one 401 for every
// failure), the body cap, and what reaches the protocol core (the token's NAME as the actor, the read tools only). The function is
// called with a Request, as the route handler does.

vi.mock("@/server/mcp/protocol", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/mcp/protocol")>();
  return { ...real, handleMcpMessage: vi.fn(real.handleMcpMessage) };
});

vi.mock("@/server/api-tokens/store", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/api-tokens/store")>();
  return { ...real, authenticateToken: vi.fn(real.authenticateToken) };
});

vi.mock("@/server/app-settings", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/app-settings")>();
  return { ...real, getMcpEnabled: vi.fn(real.getMcpEnabled) };
});

const URL_ = "http://127.0.0.1:3210/api/mcp";
const HOST = "127.0.0.1:3210";
const rpc = (method: string, id: number | null = 1, params?: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, ...(params === undefined ? {} : { params }) });

type Opts = { method?: string; token?: string | null; auth?: string; origin?: string; body?: BodyInit | null; host?: string };
const send = (o: Opts = {}) => {
  const headers: Record<string, string> = { host: o.host ?? HOST, "content-type": "application/json" };
  if (o.auth !== undefined) headers.authorization = o.auth;
  else if (o.token !== null && o.token !== undefined) headers.authorization = `Bearer ${o.token}`;
  if (o.origin !== undefined) headers.origin = o.origin;
  const method = o.method ?? "POST";
  const hasBody = method !== "GET" && method !== "HEAD";
  return handleMcpRequest(new Request(URL_, { method, headers, body: hasBody ? (o.body ?? rpc("ping")) : undefined }));
};
const bodyOf = async (r: Response) => ({ status: r.status, text: await r.text() });

let token: string;
let tokenId: number;
beforeEach(() => {
  // the stored references point at their token, so they go first
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  getSqlite().prepare("DELETE FROM audit_events WHERE entity IN ('token', 'settings')").run();
  saveMcpEnabled(true);
  const made = createApiToken("agent-a");
  token = made.token;
  tokenId = made.id;
  vi.mocked(protocol.handleMcpMessage).mockClear();
});

describe("the switch", () => {
  it("is off by default: every method and body gets the same 404, with or without a token", async () => {
    getSqlite().prepare("DELETE FROM settings WHERE key = ?").run(MCP_ENABLED_KEY);
    const answers = await Promise.all(
      (["POST", "GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const).flatMap((method) => [
        send({ method, token }).then(bodyOf),
        send({ method, token: null }).then(bodyOf),
        send({ method, token: "garbage", body: "{ not json" }).then(bodyOf),
        send({ method, token, origin: "https://evil.example", body: "x".repeat(MCP_MAX_BODY_BYTES + 1) }).then(bodyOf),
      ]),
    );
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([404]));
    // HEAD has no body by the HTTP rules; every other answer is the same one
    expect(new Set(answers.filter((a) => a.text !== "").map((a) => a.text))).toEqual(new Set(['{"error":"not_found"}']));
    expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
  });

  it("switching it off again closes the endpoint at the next request, and on opens it", async () => {
    expect((await send({ token })).status).toBe(200);
    saveMcpEnabled(false);
    expect((await send({ token })).status).toBe(404);
    saveMcpEnabled(true);
    expect((await send({ token })).status).toBe(200);
  });
});

describe("the method", () => {
  it.each(["GET", "PUT", "PATCH", "DELETE", "OPTIONS"])("%s is 405 with Allow: POST, before any token check", async (method) => {
    const r = await send({ method, token: null });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
    expect(await r.json()).toEqual({ error: "method_not_allowed" });
  });
});

describe("the route file", () => {
  it("hands every method of the path to the one function, so none is answered by the framework", async () => {
    const route = await import("@/app/api/mcp/route");
    for (const method of ["POST", "GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const)
      expect(route[method]).toBe(handleMcpRequest);
    expect(Object.keys(route).sort()).toEqual(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT", "dynamic", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });
});

describe("the Origin", () => {
  it("no Origin passes (an ordinary agent client)", async () => {
    expect((await send({ token })).status).toBe(200);
  });

  it("the app's own origin passes, in any letter case", async () => {
    expect((await send({ token, origin: `http://${HOST}` })).status).toBe(200);
    expect((await send({ token, origin: "http://127.0.0.1:3210" })).status).toBe(200);
  });

  it.each([
    "https://evil.example",
    "http://evil.example:3210",
    "http://127.0.0.1:9999",
    "http://127.0.0.1",
    "null",
    "not a url",
    "file:///etc/passwd",
    "ftp://127.0.0.1:3210",
    "",
  ])("the Origin %j is 403, even with a good token", async (origin) => {
    const r = await send({ token, origin });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "forbidden_origin" });
    expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
  });

  it("originAllowed compares the host with its port and refuses a missing Host", () => {
    expect(originAllowed(null, null)).toBe(true);
    expect(originAllowed("http://a.example:80", null)).toBe(false);
    expect(originAllowed("http://a.example", "a.example")).toBe(true);
    expect(originAllowed("http://a.example", "b.example")).toBe(false);
    expect(originAllowed("http://a.example.evil.example", "a.example")).toBe(false);
    expect(originAllowed("http://A.Example", " a.example ")).toBe(true);
  });
});

describe("the token", () => {
  const UNAUTHORIZED = { status: 401, text: '{"error":"unauthorized"}' };

  it("no header, a wrong scheme, a malformed, an unknown and a revoked token are the same 401", async () => {
    revokeApiToken(tokenId);
    const answers = await Promise.all([
      send({ token: null }).then(bodyOf),
      send({ auth: "Basic dXNlcjpwYXNz" }).then(bodyOf),
      send({ auth: "Bearer" }).then(bodyOf),
      send({ auth: "Bearer not-a-token" }).then(bodyOf),
      send({ auth: `Bearer  ${token}` }).then(bodyOf),
      send({ token: "fcm_" + "A".repeat(43) }).then(bodyOf),
      send({ token }).then(bodyOf),
    ]);
    for (const a of answers) expect(a).toEqual(UNAUTHORIZED);
    expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
  });

  it("a token of the old prefix fil_ that is still stored is the same 401, is not looked up, and its last use is not written", async () => {
    const legacy = "fil_" + "Qz9_-".repeat(8) + "Qz9";
    getSqlite()
      .prepare("INSERT INTO api_tokens (name, prefix, hash) VALUES (?, ?, ?)")
      .run("agent-legacy", legacy.slice(0, 12), hashToken(legacy));
    vi.mocked(authenticateToken).mockClear();
    const answer = await send({ token: legacy }).then(bodyOf);
    expect(answer).toEqual(UNAUTHORIZED);
    // the shape check refuses it before the store is asked, so the stored hash cannot let it in
    expect(authenticateToken).not.toHaveBeenCalled();
    expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
    const row = getSqlite().prepare("SELECT last_used_at AS used FROM api_tokens WHERE name = 'agent-legacy'").get() as {
      used: string | null;
    };
    expect(row.used).toBeNull();
    // the new prefix with the same body is just an unknown token: the same answer to the byte
    expect(await send({ token: "fcm_" + legacy.slice(4) }).then(bodyOf)).toEqual(answer);
  });

  it("the 401 names the scheme and is never cached", async () => {
    const r = await send({ token: null });
    expect(r.headers.get("www-authenticate")).toBe('Bearer realm="filament-catalog"');
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("a revoked token stops at the next request; the other token keeps working", async () => {
    const other = createApiToken("agent-b");
    expect((await send({ token })).status).toBe(200);
    revokeApiToken(tokenId);
    expect((await send({ token })).status).toBe(401);
    expect((await send({ token: other.token })).status).toBe(200);
  });

  it("an unauthorised request is refused before its body is read", async () => {
    const r = await send({ token: null, body: "x".repeat(MCP_MAX_BODY_BYTES + 10) });
    expect(r.status).toBe(401);
  });
});

describe("the body", () => {
  it("one byte over the cap is 413 (by the stream, whatever the declared length), the cap itself is read", async () => {
    const pad = (n: number) => rpc("ping") + " ".repeat(n - rpc("ping").length);
    expect((await send({ token, body: pad(MCP_MAX_BODY_BYTES) })).status).toBe(200);
    const over = await send({ token, body: pad(MCP_MAX_BODY_BYTES + 1) });
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ error: "payload_too_large" });
  });

  it("the cap is 1 MiB written out, and a declared length of exactly the cap is read", async () => {
    expect(MCP_MAX_BODY_BYTES).toBe(1048576);
    const body = rpc("ping");
    const r = await handleMcpRequest(
      new Request(URL_, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}`, "content-length": String(MCP_MAX_BODY_BYTES) },
        body,
      }),
    );
    expect(r.status).toBe(200);
  });

  it("a declared length over the cap is refused without reading", async () => {
    const r = await handleMcpRequest(
      new Request(URL_, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}`, "content-length": String(MCP_MAX_BODY_BYTES + 1) },
        body: rpc("ping"),
      }),
    );
    expect(r.status).toBe(413);
  });

  it("text that is not JSON is a JSON-RPC parse error with a null id (400)", async () => {
    const r = await send({ token, body: "{ not json" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } });
  });

  it("an empty body is the same parse error", async () => {
    const r = await send({ token, body: "" });
    expect(r.status).toBe(400);
  });
});

describe("a call that goes through", () => {
  it("answers a request with JSON, never cached, and no CORS header", async () => {
    const r = await send({ token, body: rpc("tools/list", 7) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^application\/json/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect([...r.headers.keys()].filter((h) => h.startsWith("access-control-"))).toEqual([]);
    const body = (await r.json()) as { id: number; result: { tools: { name: string }[] } };
    expect(body.id).toBe(7);
    expect(body.result.tools.length).toBeGreaterThan(0);
  });

  it("hands the protocol the token's NAME as the actor, its id, and the exposed set (reads and the daily writes)", async () => {
    await send({ token, body: rpc("tools/list") });
    const ctx = vi.mocked(protocol.handleMcpMessage).mock.calls[0]![1];
    expect(ctx.source).toBe("mcp");
    expect(ctx.actor).toBe("agent-a");
    expect(typeof ctx.tokenId).toBe("number");
    expect(JSON.stringify(ctx)).not.toContain(token);
    expect(ctx.tools.length).toBeGreaterThan(0);
    expect(ctx.tools.filter((c) => c.kind !== "read").map((c) => c.name)).toEqual([
      ...protocol.EXPOSED_WRITE_TOOLS,
      ...protocol.EXPOSED_DESTRUCTIVE_TOOLS,
    ]);
    expect(ctx.tools.map((c) => c.name)).toEqual(protocol.exposedTools().map((c) => c.name));
  });

  it("lists the destructive tools, and refuses a tool that is not exposed like an unknown name", async () => {
    const list = (await (await send({ token, body: rpc("tools/list") })).json()) as { result: { tools: { name: string }[] } };
    const names = list.result.tools.map((t) => t.name);
    for (const w of ["filament_data_import", "filament_purchase_delete"]) expect(names).toContain(w);
    expect(names).toContain("filament_profile_create");
    // the one capability that stays on the interface is neither listed nor callable
    expect(names).not.toContain("filament_settings_catalog_save");
    const hit = (await (
      await send({
        token,
        body: rpc("tools/call", 2, {
          name: "filament_settings_catalog_save",
          arguments: { catalog_address: "https://catalog.example", catalog_enabled: true },
        }),
      })
    ).json()) as {
      error: { code: number };
    };
    const miss = (await (await send({ token, body: rpc("tools/call", 2, { name: "filament_no_such_tool", arguments: {} }) })).json()) as {
      error: { code: number };
    };
    expect(hit).toEqual(miss);
  });

  it("a notification gets 202 and no body", async () => {
    const r = await send({ token, body: rpc("notifications/initialized", null) });
    expect(r.status).toBe(202);
    expect(await r.text()).toBe("");
  });

  it("a read tool call runs and returns its result", async () => {
    const r = (await (await send({ token, body: rpc("tools/call", 3, { name: "filament_equipment_get", arguments: {} }) })).json()) as {
      result: { isError: boolean };
    };
    expect(r.result.isError).toBe(false);
  });
});

describe("a write through the endpoint is logged as the token that made it", () => {
  const rowsAfter = (id: number) =>
    getSqlite().prepare("SELECT entity, action, source, actor FROM audit_events WHERE id > ?").all(id) as {
      entity: string;
      action: string;
      source: string;
      actor: string | null;
    }[];
  const lastId = () => (getSqlite().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM audit_events").get() as { id: number }).id;
  const callTool = (tok: string, name: string, args: unknown) =>
    send({ token: tok, body: rpc("tools/call", 1, { name: `filament_${name}`, arguments: args }) }).then(async (r) => ({
      status: r.status,
      body: (await r.json()) as { result: { isError: boolean } },
    }));

  it("source is mcp and the actor is the NAME of the token, for each of two tokens", async () => {
    const other = createApiToken("agent-b");
    const spool = newSpool();
    for (const [tok, name] of [
      [token, "agent-a"],
      [other.token, "agent-b"],
    ] as const) {
      const before = lastId();
      const r = await callTool(tok, "spool_event_add", { spool_code: spool.code, type: "note", note: `by ${name}` });
      expect(r.status).toBe(200);
      expect(r.body.result.isError).toBe(false);
      const rows = rowsAfter(before);
      expect(rows.length).toBeGreaterThanOrEqual(1);
      for (const row of rows) expect(row).toMatchObject({ source: "mcp", actor: name });
    }
  });

  describe("a client_ref belongs to the authenticated token", () => {
    const printCount = () => (getSqlite().prepare("SELECT COUNT(*) AS n FROM prints").get() as { n: number }).n;
    const printArgs = (spoolCode: string, clientRef: string, name = "Bracket") => ({
      name,
      at: "2026-01-02",
      lines: [{ spool_code: spoolCode, used_g: 5 }],
      client_ref: clientRef,
    });

    it("two tokens with the SAME client_ref and the same input each write once, and neither is answered from the other's store", async () => {
      const other = createApiToken("agent-b");
      const spool = newSpool();
      const start = printCount();
      const args = printArgs(spool.code, "shared-ref");
      const a = await callTool(token, "print_add", args);
      expect(a.body.result.isError).toBe(false);
      expect(printCount()).toBe(start + 1);
      // the second token's call is its own first call: it writes, it is not a replay of the first token's answer
      const b = await callTool(other.token, "print_add", args);
      expect(b.body.result.isError).toBe(false);
      expect(printCount()).toBe(start + 2);
      expect(JSON.stringify(b.body)).not.toBe(JSON.stringify(a.body));
    });

    it("the same client_ref with another input is a conflict only for the token that used it first", async () => {
      const other = createApiToken("agent-b");
      const spool = newSpool();
      expect((await callTool(token, "print_add", printArgs(spool.code, "ref-conflict-own"))).body.result.isError).toBe(false);
      // the other token has never used this reference: a different input is just its first call
      expect((await callTool(other.token, "print_add", printArgs(spool.code, "ref-conflict-own", "Other"))).body.result.isError).toBe(
        false,
      );
      // the first token with another input under the same reference is refused
      expect((await callTool(token, "print_add", printArgs(spool.code, "ref-conflict-own", "Changed"))).body.result.isError).toBe(true);
    });

    it("the same token repeating its call writes nothing more and gets the first answer", async () => {
      const spool = newSpool();
      const args = printArgs(spool.code, "own-ref");
      const first = await callTool(token, "print_add", args);
      const mark = printCount();
      const again = await callTool(token, "print_add", args);
      expect(printCount()).toBe(mark);
      expect(again.body).toEqual(first.body);
    });
  });

  it("a write that is not exposed writes no row at all", async () => {
    // settings_catalog_save is the one write that stays on the interface (NOT_EXPOSED_TOOLS): the call is an unknown name
    const before = lastId();
    const r = await callTool(token, "settings_catalog_save", { catalog_address: "https://catalog.example", catalog_enabled: true });
    expect(r.status).toBe(200);
    expect(r.body).toHaveProperty("error");
    expect(rowsAfter(before)).toHaveLength(0);
  });
});

describe("a fault of the server never reaches the client", () => {
  const SECRET = "SQLITE_BUSY in /data/secret-path/filament.db";
  const faultBody = { jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error." } };

  it("a fault of the token lookup is a logged 500 with no cause in the answer, not a 401 and not an unhandled throw", async () => {
    const logged = vi.spyOn(log, "error").mockImplementation(() => undefined);
    vi.mocked(authenticateToken).mockImplementationOnce(() => {
      throw new Error(SECRET);
    });
    const r = await send({ token });
    const { status, text } = await bodyOf(r);
    expect(status).toBe(500);
    expect(JSON.parse(text)).toEqual(faultBody);
    expect(text).not.toContain("SQLITE_BUSY");
    expect(text).not.toContain("secret-path");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]![0]).toBe("mcp.endpoint");
    expect(JSON.stringify(logged.mock.calls[0]![1])).toContain("SQLITE_BUSY");
    expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("a fault of reading the switch is the same logged 500, with nothing of the cause in the answer or in the log, for every method", async () => {
    const logged = vi.spyOn(log, "error").mockImplementation(() => undefined);
    for (const o of [{ token }, { token: null }, { method: "GET", token }] as Opts[]) {
      logged.mockClear();
      vi.mocked(getMcpEnabled).mockImplementationOnce(() => {
        throw new Error(SECRET);
      });
      const r = await send(o);
      const { status, text } = await bodyOf(r);
      expect(status).toBe(500);
      expect(JSON.parse(text)).toEqual(faultBody);
      expect(text).not.toContain("SQLITE_BUSY");
      expect(text).not.toContain("secret-path");
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![0]).toBe("mcp.endpoint");
      const line = JSON.stringify(logged.mock.calls[0]![1]);
      expect(line).toContain("Error");
      expect(line).not.toContain("SQLITE_BUSY");
      expect(line).not.toContain("secret-path");
      expect(authenticateToken).not.toHaveBeenCalled();
      expect(protocol.handleMcpMessage).not.toHaveBeenCalled();
      vi.mocked(authenticateToken).mockClear();
    }
    // and the next request is answered normally
    expect((await send({ token })).status).toBe(200);
    logged.mockRestore();
  });

  it("the request after the fault is answered normally", async () => {
    vi.spyOn(log, "error").mockImplementation(() => undefined);
    vi.mocked(authenticateToken).mockImplementationOnce(() => {
      throw new Error(SECRET);
    });
    expect((await send({ token })).status).toBe(500);
    expect((await send({ token })).status).toBe(200);
    vi.mocked(log.error).mockRestore();
  });

  it("a fault of the protocol core is the same logged 500", async () => {
    const logged = vi.spyOn(log, "error").mockImplementation(() => undefined);
    vi.mocked(protocol.handleMcpMessage).mockRejectedValueOnce(new Error(SECRET));
    const { status, text } = await bodyOf(await send({ token }));
    expect(status).toBe(500);
    expect(JSON.parse(text)).toEqual(faultBody);
    expect(text).not.toContain("SQLITE_BUSY");
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]![0]).toBe("mcp.endpoint");
    logged.mockRestore();
  });
});

describe("the token never leaves", () => {
  it("is in no answer and in no audit row, whatever the request was", async () => {
    const answers = [
      await send({ token }),
      await send({ token, body: "{ not json" }),
      await send({ token, origin: "https://evil.example" }),
      await send({ token, method: "GET" }),
    ];
    for (const a of answers) expect(await a.text()).not.toContain(token.slice(4));
    const audit = JSON.stringify(getSqlite().prepare("SELECT * FROM audit_events").all());
    expect(audit).not.toContain(token.slice(4));
  });
});
