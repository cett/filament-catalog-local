import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { CAPABILITIES } from "@/server/capabilities";
import { MCP_PROTOCOL_VERSION, TOOL_PREFIX, handleMcpMessage, type McpContext } from "@/server/mcp/protocol";
import { newSpool } from "./capabilities-helpers";

// The MCP protocol core (src/server/mcp/protocol.ts): the JSON-RPC answers to initialize, ping, tools/list and tools/call, the
// notifications that get no answer, and the refusals of a bad message. A tool call goes through the shared executor, so a
// destructive tool without `confirm` is refused here as well, and the spool row is still there afterwards.

const ctx: McpContext = { source: "mcp", actor: "agent-a", clientRef: null };
const call = (msg: unknown) => handleMcpMessage(msg, ctx);

/** The JSON of the one text part of a tool result. */
const textOf = (r: Awaited<ReturnType<typeof call>>) => {
  if (!r || !("result" in r)) throw new Error("expected a result");
  const result = r.result as { content: { type: string; text: string }[]; isError: boolean };
  return { isError: result.isError, body: JSON.parse(result.content[0]!.text) as Record<string, unknown> };
};

const errorOf = (r: Awaited<ReturnType<typeof call>>) => {
  if (!r || !("error" in r)) throw new Error("expected an error");
  return r.error;
};

describe("initialize and ping", () => {
  it("initialize answers with this server's protocol version, the tools capability and its name", async () => {
    const r = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } });
    expect(r).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "filament-catalog", version: expect.any(String) },
      },
    });
  });

  it("a client that asks for another version is answered with this server's version", async () => {
    const r = await call({ jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(r && "result" in r && (r.result as { protocolVersion: string }).protocolVersion).toBe(MCP_PROTOCOL_VERSION);
  });

  it("ping answers an empty result, with the id echoed as sent (a number or a string)", async () => {
    expect(await call({ jsonrpc: "2.0", id: 7, method: "ping" })).toEqual({ jsonrpc: "2.0", id: 7, result: {} });
    expect(await call({ jsonrpc: "2.0", id: "abc", method: "ping" })).toEqual({ jsonrpc: "2.0", id: "abc", result: {} });
    expect(await call({ jsonrpc: "2.0", id: null, method: "ping" })).toEqual({ jsonrpc: "2.0", id: null, result: {} });
  });
});

describe("tools/list", () => {
  it("lists every capability once, as a filament_ tool with its description", async () => {
    const r = await call({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (r as { result: { tools: { name: string; description: string }[] } }).result.tools;
    expect(tools).toHaveLength(CAPABILITIES.length);
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
    for (const cap of CAPABILITIES) {
      const tool = tools.find((t) => t.name === TOOL_PREFIX + cap.name);
      expect(tool?.description).toBe(cap.description);
    }
  });

  it("the hints are the ones of the registry: a read is read-only, a destructive one is destructive, nothing is open-world", async () => {
    const r = await call({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const tools = (r as { result: { tools: { name: string; annotations: Record<string, unknown> }[] } }).result.tools;
    for (const cap of CAPABILITIES) {
      const tool = tools.find((t) => t.name === TOOL_PREFIX + cap.name)!;
      expect(tool.annotations).toEqual(cap.annotations);
      expect(tool.annotations.openWorldHint).toBe(false);
    }
    const preview = tools.find((t) => t.name === "filament_purchase_update_preview")!;
    expect(preview.annotations.readOnlyHint).toBe(true);
    expect(preview.annotations.destructiveHint).toBe(false);
    const del = tools.find((t) => t.name === "filament_spool_delete")!;
    expect(del.annotations.destructiveHint).toBe(true);
  });

  it("each input schema is an object schema, and a destructive tool lists its confirm field", async () => {
    const r = await call({ jsonrpc: "2.0", id: 4, method: "tools/list" });
    const tools = (r as { result: { tools: { name: string; inputSchema: { type: string; properties: Record<string, unknown> } }[] } })
      .result.tools;
    for (const t of tools) expect(t.inputSchema.type).toBe("object");
    const del = tools.find((t) => t.name === "filament_spool_delete")!;
    expect(del.inputSchema.properties).toHaveProperty("confirm");
    expect(del.inputSchema.properties).toHaveProperty("spool_code");
  });
});

describe("notifications get no answer", () => {
  it("a message without an id gets null, whether the method is known or not", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await call({ jsonrpc: "2.0", method: "ping" })).toBeNull();
    expect(await call({ jsonrpc: "2.0", method: "no_such_method" })).toBeNull();
  });
});

describe("an unknown method or bad params", () => {
  it("an unknown method with an id is method-not-found (-32601) with the same id", async () => {
    expect(errorOf(await call({ jsonrpc: "2.0", id: 3, method: "nope" }))).toEqual({ code: -32601, message: expect.any(String) });
    expect(await call({ jsonrpc: "2.0", id: "x", method: "nope" })).toMatchObject({ id: "x" });
  });

  it("a notification method sent WITH an id is not a notification: method-not-found", async () => {
    expect(errorOf(await call({ jsonrpc: "2.0", id: 5, method: "notifications/initialized" })).code).toBe(-32601);
  });

  it("params that are not an object are invalid params (-32602), with the id kept", async () => {
    const r = await call({ jsonrpc: "2.0", id: "x", method: "ping", params: [1] });
    expect(r).toMatchObject({ id: "x", error: { code: -32602 } });
  });
});

describe("an invalid request gets -32600 with a null id", () => {
  const bad: [string, unknown][] = [
    ["null", null],
    ["a number", 42],
    ["a string", "ping"],
    ["an empty batch", []],
    ["a batch", [{ jsonrpc: "2.0", id: 1, method: "ping" }]],
    ["jsonrpc 1.0", { jsonrpc: "1.0", id: 1, method: "ping" }],
    ["no jsonrpc", { id: 1, method: "ping" }],
    ["no method", { jsonrpc: "2.0", id: 1 }],
    ["a method that is not a string", { jsonrpc: "2.0", id: 1, method: 5 }],
    ["an object id", { jsonrpc: "2.0", id: {}, method: "ping" }],
    ["a boolean id", { jsonrpc: "2.0", id: true, method: "ping" }],
    ["a broken notification", { jsonrpc: "2.0", method: 5 }],
  ];
  for (const [label, msg] of bad) {
    it(`refuses ${label}`, async () => {
      const r = await call(msg);
      expect(r).toMatchObject({ jsonrpc: "2.0", id: null, error: { code: -32600 } });
    });
  }
});

describe("tools/call: the name and the arguments", () => {
  it("a missing name, a name without the prefix, an unknown tool and an array of arguments are invalid params", async () => {
    expect(errorOf(await call({ jsonrpc: "2.0", id: 1, method: "tools/call" })).code).toBe(-32602);
    expect(errorOf(await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "equipment_get" } })).code).toBe(-32602);
    expect(errorOf(await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filament_no_such_tool" } })).code).toBe(
      -32602,
    );
    expect(
      errorOf(await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filament_equipment_get", arguments: [] } })).code,
    ).toBe(-32602);
  });

  it("a tool with no input can be called with no arguments at all", async () => {
    const r = await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filament_equipment_get" } });
    const out = textOf(r);
    expect(out.isError).toBe(false);
    expect(out.body).toEqual(expect.any(Object));
  });
});

describe("tools/call: the answer of a tool", () => {
  it("a bad input is a tool error (isError) with the code invalid_input, not a protocol error", async () => {
    const r = await call({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "filament_settings_low_stock_save", arguments: { bogus: 1 } },
    });
    expect(r && "result" in r).toBe(true);
    const out = textOf(r);
    expect(out.isError).toBe(true);
    expect((out.body.error as { code: string }).code).toBe("invalid_input");
  });

  it("a destructive tool without confirm is refused with confirm_required, and the row is still there", async () => {
    const s = newSpool();
    const r = await call({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "filament_spool_delete", arguments: { spool_code: s.code } },
    });
    const out = textOf(r);
    expect(out.isError).toBe(true);
    expect((out.body.error as { code: string }).code).toBe("confirm_required");
    expect(getDb().select().from(schema.spools).where(eq(schema.spools.id, s.id)).all()).toHaveLength(1);
  });

  it("the same destructive tool with confirm true removes the spool and answers without an error", async () => {
    const s = newSpool();
    const r = await call({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "filament_spool_delete", arguments: { spool_code: s.code, confirm: true } },
    });
    expect(textOf(r).isError).toBe(false);
    expect(getDb().select().from(schema.spools).where(eq(schema.spools.id, s.id)).all()).toHaveLength(0);
  });
});
