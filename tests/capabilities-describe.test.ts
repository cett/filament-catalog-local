import { describe, expect, it } from "vitest";
import { CAPABILITIES, SCHEMA_VERSION } from "@/server/capabilities";
import { handleMcpMessage, readTools, type McpContext } from "@/server/mcp/protocol";

// The `describe` capability (src/server/capabilities/meta.ts): one read that returns the whole machine description. It is listed
// and callable on the MCP endpoint (it is a read), it lists itself, and its answer holds no secret: no token, no environment
// value, no path.

const ctx: McpContext = { source: "mcp", actor: "agent-a", clientRef: null, tools: readTools() };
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

  it("one call returns the whole description, which lists every capability including itself", async () => {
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
    expect(catalog.capabilities).toHaveLength(CAPABILITIES.length);
    expect(catalog.capabilities.map((c) => c.name)).toContain("describe");
    expect(Object.keys(catalog.error_codes)).toContain("invalid_input");
    const self = catalog.capabilities.find((c) => c.name === "describe")!;
    expect(self.input_schema.properties).toEqual({});
  });

  it("the answer holds no secret: no token, no environment value and no path", async () => {
    const r = await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "filament_describe" } });
    const text = (r as { result: { content: { text: string }[] } }).result.content[0]!.text;
    expect(text).not.toMatch(/fil_[A-Za-z0-9_-]{43}/);
    expect(text).not.toMatch(/Bearer /i);
    expect(text).not.toMatch(/process\.env|\/Users\/|\/home\//);
  });
});
