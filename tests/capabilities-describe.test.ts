import { describe, expect, it } from "vitest";
import { TOKEN_PREFIX } from "@/server/api-tokens/token";
import { CAPABILITIES, SCHEMA_VERSION, execute, getCapability } from "@/server/capabilities";
import { handleMcpMessage, readTools, type McpContext } from "@/server/mcp/protocol";

// The `describe` capability (src/server/capabilities/meta.ts): one read that returns the whole machine description. It is listed
// and callable on the MCP endpoint (it is a read), it lists itself, and its answer holds no secret: no token, no environment
// value, no path.

const ctx: McpContext = { source: "mcp", actor: "agent-a", tools: readTools() };
const call = (msg: unknown) => handleMcpMessage(msg, ctx);

describe("filament_describe", () => {
  it("is a read, so the endpoint lists it and calls it", async () => {
    const tools = (await call({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map((t) => t.name)).toContain("filament_describe");
    const cap = CAPABILITIES.find((c) => c.name === "describe")!;
    expect(cap.kind).toBe("read");
    expect(cap.method).toBe("GET");
    expect(cap.actions).toEqual([]);
  });

  it("one call returns the description of the exposed set, which lists itself", async () => {
    const r = await call({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "filament_describe" } });
    const result = (r as { result: { content: { text: string }[]; isError: boolean } }).result;
    expect(result.isError).toBe(false);
    const catalog = JSON.parse(result.content[0]!.text) as {
      schema_version: string;
      validation: string;
      capabilities: { name: string; input_schema: Record<string, unknown> }[];
      error_codes: Record<string, number>;
    };
    expect(catalog.schema_version).toBe(SCHEMA_VERSION);
    expect(catalog.validation).toBe("advisory");
    expect(catalog.capabilities).toHaveLength(readTools().length);
    expect(catalog.capabilities.map((c) => c.name)).toContain("describe");
    expect(Object.keys(catalog.error_codes)).toContain("invalid_input");
    const self = catalog.capabilities.find((c) => c.name === "describe")!;
    expect(self.input_schema.properties).toEqual({});
  });

  it("over MCP the answer carries the tool prefix, and prefix + name is the tools/list name set", async () => {
    const r = await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "filament_describe" } });
    const catalog = JSON.parse((r as { result: { content: { text: string }[] } }).result.content[0]!.text) as {
      tool_prefix: string;
      capabilities: { name: string }[];
    };
    expect(catalog.tool_prefix).toBe("filament_");
    const fromDescribe = catalog.capabilities.map((c) => catalog.tool_prefix + c.name).sort();
    const list = (await call({ jsonrpc: "2.0", id: 5, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    expect(fromDescribe).toEqual(list.result.tools.map((t) => t.name).sort());
  });

  it("with no prefix in the context (REST) the answer says so with an empty string", async () => {
    const r = await execute(getCapability("describe")!, {}, { source: "rest", actor: null });
    expect(r.ok && (r.value as { tool_prefix: string }).tool_prefix).toBe("");
  });

  it("the answer holds no secret: no token, no environment value and no path", async () => {
    const r = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "filament_describe" } });
    const text = (r as { result: { content: { text: string }[] } }).result.content[0]!.text;
    // built from the prefix the server really uses, so a renamed prefix cannot leave this check looking for the old one; the old
    // shape stays in the list, a token of it must not show either
    for (const prefix of [TOKEN_PREFIX, "fil_"]) expect(text).not.toMatch(new RegExp(`${prefix}[A-Za-z0-9_-]{43}`));
    expect(text).not.toMatch(/Bearer /i);
    expect(text).not.toMatch(/process\.env|\/Users\/|\/home\//);
  });
});

// The describe lists the EXPOSED set of the call (CapabilityContext.exposed), not the whole registry.
describe("describe lists what the endpoint exposes", () => {
  const describeOf = async (c: McpContext) => {
    const r = await handleMcpMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "filament_describe" } }, c);
    return JSON.parse((r as { result: { content: { text: string }[] } }).result.content[0]!.text) as {
      capabilities: { name: string; kind: string }[];
    };
  };
  const toolNames = async (c: McpContext) => {
    const r = (await handleMcpMessage({ jsonrpc: "2.0", id: 8, method: "tools/list" }, c)) as { result: { tools: { name: string }[] } };
    return r.result.tools.map((t) => t.name.replace(/^filament_/, "")).sort();
  };

  it("no write or destructive capability is listed over MCP", async () => {
    const names = (await describeOf(ctx)).capabilities.map((c) => c.name);
    expect(names).not.toContain("spool_delete");
    expect(names).not.toContain("settings_low_stock_save");
    expect(names).not.toContain("purchase_update_apply");
    expect((await describeOf(ctx)).capabilities.every((c) => c.kind === "read")).toBe(true);
  });

  it("the name set of tools/list and of describe is identical", async () => {
    const described = (await describeOf(ctx)).capabilities.map((c) => c.name).sort();
    expect(described).toEqual(await toolNames(ctx));
  });

  it("the exposed set of the call is the one describe lists (a set with one read gives one entry)", async () => {
    const one = getCapability("equipment_get")!;
    const r = await execute(getCapability("describe")!, {}, { source: "mcp", actor: null, exposed: [one] });
    expect(r.ok).toBe(true);
    const catalog = (r.ok ? r.value : {}) as { capabilities: { name: string }[] };
    expect(catalog.capabilities.map((c) => c.name)).toEqual(["equipment_get"]);
  });

  it("without an exposed set, describe gives the reads of the registry, never the writers", async () => {
    const r = await execute(getCapability("describe")!, {}, { source: "mcp", actor: null });
    expect(r.ok).toBe(true);
    const catalog = (r.ok ? r.value : {}) as { capabilities: { name: string; kind: string }[] };
    expect(catalog.capabilities.map((c) => c.name).sort()).toEqual(
      readTools()
        .map((c) => c.name)
        .sort(),
    );
    expect(catalog.capabilities.every((c) => c.kind === "read")).toBe(true);
  });
});
