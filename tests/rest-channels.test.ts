import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { newSpool } from "./capabilities-helpers";

// What the two channels share and what the REST channel must never do: one store of `client_ref` for both (a write that came in on one
// channel and is repeated on the other is not written twice), reads that write nothing, and a token that appears in no answer, no log
// line and no audit row.

const HOST = "127.0.0.1:3210";
let token: string;
let tokenId: number;

beforeEach(() => {
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  saveRestEnabled(true);
  const made = createApiToken("agent-a");
  token = made.token;
  tokenId = made.id;
});

const viaRest = async (name: string, args: Record<string, unknown> = {}, t: string = token) => {
  const cap = getCapability(name)!;
  const get = cap.method === "GET";
  const query = get ? "?" + new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])).toString() : "";
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}${query}`, {
      method: cap.method,
      headers: { host: HOST, authorization: `Bearer ${t}` },
      body: get ? undefined : JSON.stringify(args),
    }),
    name,
  );
  return { status: r.status, text: await r.text() };
};

let rpcId = 0;
const viaMcp = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    { source: "mcp", actor: "agent-a", tokenId, tools: exposedTools() },
  )) as { result: { content: { text: string }[]; isError: boolean } };
  return { isError: r.result.isError, text: r.result.content[0]!.text };
};

const count = (table: string) => (getSqlite().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("client_ref across the channels", () => {
  const printArgs = (code: string, extra: Record<string, unknown> = {}) => ({
    name: "benchy",
    at: "2026-03-01",
    lines: [{ spool_code: code, used_g: 12 }],
    ...extra,
  });

  it("MCP first, then REST with the same token, reference and input: one print, the same answer", async () => {
    const s = newSpool();
    const first = await viaMcp("print_add", printArgs(s.code, { client_ref: "ref-1" }));
    expect(first.isError).toBe(false);
    const before = count("prints");
    const second = await viaRest("print_add", printArgs(s.code, { client_ref: "ref-1" }));
    expect(second.status).toBe(200);
    expect(second.text).toBe(first.text);
    expect(count("prints")).toBe(before);
  });

  it("REST first, then MCP: one print, the same answer", async () => {
    const s = newSpool();
    const first = await viaRest("print_add", printArgs(s.code, { client_ref: "ref-2" }));
    expect(first.status).toBe(200);
    const before = count("prints");
    const second = await viaMcp("print_add", printArgs(s.code, { client_ref: "ref-2" }));
    expect(second.isError).toBe(false);
    expect(second.text).toBe(first.text);
    expect(count("prints")).toBe(before);
  });

  it("the same reference with another input is 409 client_ref_conflict on the other channel, and writes nothing", async () => {
    const s = newSpool();
    await viaMcp("print_add", printArgs(s.code, { client_ref: "ref-3" }));
    const before = count("prints");
    const r = await viaRest("print_add", printArgs(s.code, { client_ref: "ref-3", name: "another" }));
    expect(r.status).toBe(409);
    expect(JSON.parse(r.text).error.code).toBe("client_ref_conflict");
    expect(count("prints")).toBe(before);
  });

  it("a reference belongs to its token: another token with the same reference writes again", async () => {
    const s = newSpool();
    const other = createApiToken("agent-b");
    await viaRest("print_add", printArgs(s.code, { client_ref: "ref-4" }));
    const before = count("prints");
    const r = await viaRest("print_add", printArgs(s.code, { client_ref: "ref-4" }), other.token);
    expect(r.status).toBe(200);
    expect(count("prints")).toBe(before + 1);
  });

  it("without a reference the same call writes twice (the reference is what makes it idempotent)", async () => {
    const s = newSpool();
    const before = count("prints");
    await viaRest("print_add", printArgs(s.code));
    await viaMcp("print_add", printArgs(s.code));
    expect(count("prints")).toBe(before + 2);
  });
});

describe("a read over REST writes nothing", () => {
  /** Every table but the ones an authenticated call itself touches (the token's last-used time, the stored references). */
  const dump = () => {
    const db = getSqlite();
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
        name: string;
      }[]
    )
      .map((t) => t.name)
      .filter((n) => n !== "api_tokens" && n !== "api_client_refs");
    return Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));
  };

  it("every exposed read, with and without a good input, leaves the database as it was (no audit row, no updated_at)", async () => {
    const s = newSpool();
    const reads = exposedTools().filter((c) => c.kind === "read");
    expect(reads.length).toBeGreaterThan(5);
    const args: Record<string, Record<string, unknown>> = { spool_get: { spool_code: s.code }, profile_get: { profile_id: s.pid } };
    const before = JSON.stringify(dump());
    for (const cap of reads) {
      const a = args[cap.name] ?? {};
      await viaRest(cap.name, a);
      await viaRest(cap.name, { nope: 1 });
      expect(JSON.stringify(dump()), cap.name).toBe(before);
    }
    // not blind: the same dump does see a write
    const w = await viaRest("print_add", { name: "p", at: "2026-03-01", lines: [{ spool_code: s.code, used_g: 1 }] });
    expect(w.status).toBe(200);
    expect(JSON.stringify(dump())).not.toBe(before);
  });
});

describe("the token never appears", () => {
  it("not in an answer, a log line or an audit row, over every exposed capability, good calls and refused ones", async () => {
    const lines: string[] = [];
    // the logger writes through the console, so every console method is listened to: nothing of the call may reach any of them
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void lines.push(JSON.stringify(a))),
    );
    const s = newSpool();
    const texts: string[] = [];
    for (const cap of exposedTools()) {
      const inputs: Record<string, unknown>[] = [{}, { access_token: token }, { spool_code: s.code, profile_id: s.pid }];
      for (const input of inputs) {
        const r = await viaRest(cap.name, input);
        texts.push(r.text);
      }
    }
    // the refused ways in: the token in the query, a foreign Origin, a wrong method
    texts.push((await viaRest("spool_list", { access_token: token })).text);
    const origin = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_list?access_token=${token}`, {
        headers: { host: HOST, origin: "https://other.example", authorization: `Bearer ${token}` },
      }),
      "spool_list",
    );
    texts.push(await origin.text());
    spies.forEach((s2) => s2.mockRestore());
    const audit = JSON.stringify(getSqlite().prepare("SELECT * FROM audit_events").all());
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter((t) => t.includes(token))).toEqual([]);
    expect(lines.filter((l) => l.includes(token))).toEqual([]);
    expect(audit).not.toContain(token);
    // the name of the token IS in the audit of a write, that is the point of the actor
    const w = await viaRest("print_add", { name: "p", at: "2026-03-01", lines: [{ spool_code: s.code, used_g: 1 }] });
    expect(w.status).toBe(200);
    const rows = JSON.stringify(getSqlite().prepare("SELECT * FROM audit_events WHERE source = 'rest'").all());
    expect(rows).toContain("agent-a");
    expect(rows).not.toContain(token);
  });
});
