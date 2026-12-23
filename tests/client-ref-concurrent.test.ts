import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { runWithClientRef } from "@/server/api-tokens/client-refs";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { newSpool } from "./capabilities-helpers";

// Two calls that arrive at the same time, with the same token and the same reference, are one write. Each request awaits its own body
// before it reaches the store, so the two calls really overlap; the store's section (lookup, write, insert) has no await in it, so the
// second call always finds the first one's answer. Every case here starts both calls with Promise.all, not one after the other.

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

const viaRest = async (name: string, args: Record<string, unknown> = {}) => {
  const cap = getCapability(name)!;
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}`, {
      method: cap.method,
      headers: { host: HOST, authorization: `Bearer ${token}` },
      body: JSON.stringify(args),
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
const refsOf = (clientRef: string) =>
  getDb().select().from(schema.apiClientRefs).where(eq(schema.apiClientRefs.clientRef, clientRef)).all().length;

const printArgs = (code: string, extra: Record<string, unknown> = {}) => ({
  name: "benchy",
  at: "2026-03-01",
  lines: [{ spool_code: code, used_g: 12 }],
  ...extra,
});

describe("two calls at the same time with one reference", () => {
  it("two REST calls: one print, one stored reference, the same answer for both", async () => {
    const s = newSpool();
    const before = count("prints");
    const [a, b] = await Promise.all([
      viaRest("print_add", printArgs(s.code, { client_ref: "race-1" })),
      viaRest("print_add", printArgs(s.code, { client_ref: "race-1" })),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.text).toBe(a.text);
    expect(count("prints")).toBe(before + 1);
    expect(refsOf("race-1")).toBe(1);
  });

  it("a REST call and an MCP call: one print, one stored reference, the same answer on both channels", async () => {
    const s = newSpool();
    const before = count("prints");
    const [r, m] = await Promise.all([
      viaRest("print_add", printArgs(s.code, { client_ref: "race-2" })),
      viaMcp("print_add", printArgs(s.code, { client_ref: "race-2" })),
    ]);
    expect(r.status).toBe(200);
    expect(m.isError).toBe(false);
    expect(m.text).toBe(r.text);
    expect(count("prints")).toBe(before + 1);
    expect(refsOf("race-2")).toBe(1);
  });

  it("the same reference with another input: one 200 and one 409 client_ref_conflict, one write", async () => {
    const s = newSpool();
    const before = count("prints");
    const results = await Promise.all([
      viaRest("print_add", printArgs(s.code, { client_ref: "race-3" })),
      viaRest("print_add", printArgs(s.code, { client_ref: "race-3", name: "another" })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(JSON.parse(refused.text).error.code).toBe("client_ref_conflict");
    expect(count("prints")).toBe(before + 1);
    expect(refsOf("race-3")).toBe(1);
  });

  it("two refused calls at the same time: both refused the same way, and no reference is stored", async () => {
    const before = count("prints");
    const [a, b] = await Promise.all([
      viaRest("print_add", printArgs("", { client_ref: "race-4", lines: [] })),
      viaRest("print_add", printArgs("", { client_ref: "race-4", lines: [] })),
    ]);
    expect(a.status).not.toBe(200);
    expect(b.text).toBe(a.text);
    expect(count("prints")).toBe(before);
    expect(refsOf("race-4")).toBe(0);
  });
});

describe("the unique index is the last line of defence", () => {
  it("a second writer that lands inside the first write is refused by the index, and the whole call is rolled back", () => {
    const audit = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entity, "client-ref-race")).all().length;
    const writeOne = (label: string) => {
      getDb()
        .insert(schema.auditEvents)
        .values({ entity: "client-ref-race", action: "x", summary: label, source: "mcp", actor: "agent-a" })
        .run();
      return label;
    };
    // the inner call is the second writer: it runs while the outer one is between its lookup and its insert
    const outer = () =>
      runWithClientRef({
        tokenId,
        clientRef: "race-5",
        capability: "print_add",
        input: {},
        run: () => {
          runWithClientRef({ tokenId, clientRef: "race-5", capability: "print_add", input: {}, run: () => writeOne("inner") });
          return writeOne("outer");
        },
      });
    expect(outer).toThrow(/UNIQUE constraint failed/);
    expect(refsOf("race-5")).toBe(0);
    expect(audit()).toBe(0);
  });
});
