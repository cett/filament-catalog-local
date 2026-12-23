import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { CLIENT_REF_MAX } from "@/server/api-tokens/client-refs";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { newSpool } from "./capabilities-helpers";

// The `Idempotency-Key` header of a REST POST is the same `client_ref` as the one of the body: the same length, the same per-token
// store, the same answer. A capability that takes no reference refuses the header (a repeat would write twice), a GET ignores it,
// and the header and the body cannot name two references.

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

type Sent = { status: number; text: string; json: () => { error?: { code: string; details?: { path: string; message: string }[] } } };
const post = async (name: string, body: unknown, key: string | null, t: string = token): Promise<Sent> => {
  const headers: Record<string, string> = { host: HOST, authorization: `Bearer ${t}` };
  if (key !== null) headers["idempotency-key"] = key;
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}`, { method: "POST", headers, body: JSON.stringify(body) }),
    name,
  );
  const text = await r.text();
  return { status: r.status, text, json: () => JSON.parse(text) };
};

let rpcId = 0;
const viaMcp = async (name: string, args: Record<string, unknown>) => {
  const r = (await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    { source: "mcp", actor: "agent-a", tokenId, tools: exposedTools() },
  )) as { result: { content: { text: string }[]; isError: boolean } };
  return { isError: r.result.isError, text: r.result.content[0]!.text };
};

const count = (table: string) => (getSqlite().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const printArgs = (code: string, extra: Record<string, unknown> = {}) => ({
  name: "benchy",
  at: "2026-03-01",
  lines: [{ spool_code: code, used_g: 12 }],
  ...extra,
});
const paths = (r: Sent) => r.json().error?.details?.map((d) => d.path);

describe("Idempotency-Key on a REST POST", () => {
  it("a repeat with the same header and the same input is one write and the same answer", async () => {
    const s = newSpool();
    const first = await post("print_add", printArgs(s.code), "key-1");
    expect(first.status).toBe(200);
    const before = count("prints");
    const second = await post("print_add", printArgs(s.code), "key-1");
    expect(second.status).toBe(200);
    expect(second.text).toBe(first.text);
    expect(count("prints")).toBe(before);
  });

  it("without the header (and without a client_ref) every call is a write", async () => {
    const s = newSpool();
    await post("print_add", printArgs(s.code), null);
    const before = count("prints");
    expect((await post("print_add", printArgs(s.code), null)).status).toBe(200);
    expect(count("prints")).toBe(before + 1);
  });

  it("the header and the client_ref of the body are one store: the header repeats a body reference and the other way round", async () => {
    const s = newSpool();
    const byBody = await post("print_add", printArgs(s.code, { client_ref: "key-2" }), null);
    expect(byBody.status).toBe(200);
    const before = count("prints");
    const byHeader = await post("print_add", printArgs(s.code), "key-2");
    expect(byHeader.text).toBe(byBody.text);
    const both = await post("print_add", printArgs(s.code, { client_ref: "key-2" }), "key-2");
    expect(both.text).toBe(byBody.text);
    expect(count("prints")).toBe(before);

    const fresh = await post("print_add", printArgs(s.code), "key-3");
    const afterwards = count("prints");
    const repeatByBody = await post("print_add", printArgs(s.code, { client_ref: "key-3" }), null);
    expect(repeatByBody.text).toBe(fresh.text);
    expect(count("prints")).toBe(afterwards);
  });

  it("a header and another client_ref in the body are refused on the header, and nothing is written", async () => {
    const s = newSpool();
    const before = count("prints");
    const r = await post("print_add", printArgs(s.code, { client_ref: "body-ref" }), "header-ref");
    expect(r.status).toBe(400);
    expect(r.json().error?.code).toBe("invalid_input");
    expect(paths(r)).toEqual(["Idempotency-Key"]);
    expect(count("prints")).toBe(before);
    // neither reference was stored: both are free
    expect(count("api_client_refs")).toBe(0);
  });

  it("a client_ref in the body that is not a string is the executor's input error, not a header error", async () => {
    const s = newSpool();
    const r = await post("print_add", printArgs(s.code, { client_ref: 5 }), "header-ref");
    expect(r.status).toBe(400);
    expect(paths(r)).toEqual(["client_ref"]);
  });

  it("a capability that takes no reference refuses the header, and does not run", async () => {
    expect(getCapability("demo_load")!.clientRef).toBeFalsy();
    expect(getCapability("document_upload")!.clientRef).toBeFalsy();
    const before = count("material_profiles");
    const demo = await post("demo_load", {}, "key-4");
    expect(demo.status).toBe(400);
    expect(demo.json().error?.code).toBe("invalid_input");
    expect(paths(demo)).toEqual(["Idempotency-Key"]);
    expect(demo.json().error?.details?.[0]?.message).toMatch(/does not take a reference/);
    expect(count("material_profiles")).toBe(before);
    expect(count("api_client_refs")).toBe(0);

    const s = newSpool();
    const file = await post(
      "document_upload",
      { profile_id: s.pid, kind: "other", file_name: "a.txt", content_base64: Buffer.from("x").toString("base64") },
      "key-5",
    );
    expect(file.status).toBe(400);
    expect(paths(file)).toEqual(["Idempotency-Key"]);
    // the same call without the header is not refused for the header
    expect(paths(await post("demo_load", {}, null)) ?? []).not.toContain("Idempotency-Key");
  });

  it("the header is checked before the body is read: a body over the cap of a capability that takes no reference is the 400 of the header", async () => {
    const big = "x".repeat(2 * 1024 * 1024);
    const r = await post("demo_load", { pad: big }, "key-6");
    expect(r.status).toBe(400);
    expect(paths(r)).toEqual(["Idempotency-Key"]);
  });

  it("the same header with another input is a 409 client_ref_conflict, and the first write stays", async () => {
    const s = newSpool();
    await post("print_add", printArgs(s.code), "key-7");
    const before = count("prints");
    const r = await post("print_add", printArgs(s.code, { name: "another" }), "key-7");
    expect(r.status).toBe(409);
    expect(r.json().error?.code).toBe("client_ref_conflict");
    expect(count("prints")).toBe(before);
  });

  it("the reference is kept per token: two tokens with the same header write twice", async () => {
    const s = newSpool();
    const other = createApiToken("agent-b");
    await post("print_add", printArgs(s.code), "shared-key");
    const before = count("prints");
    const r = await post("print_add", printArgs(s.code), "shared-key", other.token);
    expect(r.status).toBe(200);
    expect(count("prints")).toBe(before + 1);
    // and each token still repeats its own
    const again = await post("print_add", printArgs(s.code), "shared-key", other.token);
    expect(again.text).toBe(r.text);
    expect(count("prints")).toBe(before + 1);
  });

  it("the store is shared with the MCP channel: a header write repeated there, and the other way round, is one write", async () => {
    const s = newSpool();
    const first = await post("print_add", printArgs(s.code), "key-8");
    const before = count("prints");
    const viaMcpRepeat = await viaMcp("print_add", printArgs(s.code, { client_ref: "key-8" }));
    expect(viaMcpRepeat.isError).toBe(false);
    expect(viaMcpRepeat.text).toBe(first.text);
    expect(count("prints")).toBe(before);

    const mcpFirst = await viaMcp("print_add", printArgs(s.code, { client_ref: "key-9" }));
    const mid = count("prints");
    const restRepeat = await post("print_add", printArgs(s.code), "key-9");
    expect(restRepeat.text).toBe(mcpFirst.text);
    expect(count("prints")).toBe(mid);
  });

  it("a value that is empty, too long or not printable ASCII is refused, and nothing is written", async () => {
    const s = newSpool();
    const before = count("prints");
    for (const bad of ["", "x".repeat(CLIENT_REF_MAX + 1), "caf\u00e9", "a b"]) {
      const r = await post("print_add", printArgs(s.code), bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect(paths(r)).toEqual(["Idempotency-Key"]);
      // the value itself is not quoted back
      expect(r.text).not.toContain("caf");
    }
    expect(count("prints")).toBe(before);
    // the longest reference is fine
    expect((await post("print_add", printArgs(s.code), "x".repeat(CLIENT_REF_MAX))).status).toBe(200);
  });

  it("one rule for every place: a client_ref of the body with a space, a control character or a character outside ASCII is refused on both channels", async () => {
    const s = newSpool();
    const before = count("prints");
    const bad = ["a b", " ab", "ab ", "caf\u00e9", "a\tb", "a\u0000b", "\u00fc", "x".repeat(CLIENT_REF_MAX + 1), ""];
    for (const ref of bad) {
      const rest = await post("print_add", printArgs(s.code, { client_ref: ref }), null);
      expect(rest.status, `REST ${JSON.stringify(ref)}`).toBe(400);
      expect(rest.json().error?.code).toBe("invalid_input");
      // (an empty text breaks two rules of the same field)
      expect([...new Set(paths(rest))]).toEqual(["client_ref"]);
      const mcp = await viaMcp("print_add", printArgs(s.code, { client_ref: ref }));
      expect(mcp.isError, `MCP ${JSON.stringify(ref)}`).toBe(true);
      expect(mcp.text).toContain("invalid_input");
    }
    expect(count("prints")).toBe(before);
    expect(count("api_client_refs")).toBe(0);
    // the visible ASCII range is the whole rule: every printable character but the space is a valid reference, on both channels
    const visible = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)).join("");
    expect((await post("print_add", printArgs(s.code, { client_ref: visible.slice(0, CLIENT_REF_MAX) }), null)).status).toBe(200);
    expect((await viaMcp("print_add", printArgs(s.code, { client_ref: visible.slice(0, 30) }))).isError).toBe(false);
    expect((await post("print_add", printArgs(s.code), visible.slice(5, 40))).status).toBe(200);
  });

  it("a GET ignores the header, whatever it holds", async () => {
    for (const key of ["", "x".repeat(200), "key-10"]) {
      const r = await handleRestRequest(
        new Request(`http://${HOST}/api/v1/spool_list`, {
          method: "GET",
          headers: { host: HOST, authorization: `Bearer ${token}`, "idempotency-key": key },
        }),
        "spool_list",
      );
      expect(r.status, JSON.stringify(key)).toBe(200);
    }
    expect(count("api_client_refs")).toBe(0);
  });
});
