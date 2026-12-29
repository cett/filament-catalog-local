import { errFields, log } from "@/lib/log";
import { CAPABILITIES, SCHEMA_VERSION, execute } from "../capabilities";
import { inputJsonSchema } from "../capabilities/describe";
import type { Capability, CapabilityContext } from "../capabilities/types";

// The MCP protocol core: one pure function that takes a parsed JSON-RPC 2.0 message and answers it. It carries no transport (no HTTP,
// no stdin), no session and no database of its own. A later slice wires it to the route handler and the stdio entry; the tool calls
// go through the shared executor (execute.ts), so a tool has the same validation, confirm gate and error codes as the other transports.
// No SDK: the protocol surface is small (initialize, ping, tools/list, tools/call), so there is no new dependency.

/** The protocol version this server speaks. The client may ask for another; the answer always names this one. */
export const MCP_PROTOCOL_VERSION = "2025-06-18";

/** Every tool is a capability with this prefix (the registry name has none). */
export const TOOL_PREFIX = "filament_";

/** The JSON-RPC 2.0 error codes used here. */
export const RPC_ERROR = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

/**
 * Where a call came in. `source` is always "mcp"; `actor` is the agent that holds the token, `tokenId` the token that makes the call.
 * `tools` is the set of capabilities this endpoint EXPOSES: the list and the calls work only from it. A capability outside it is
 * not there at all: it is not listed, and a call to it gets the same answer as a name that does not exist.
 */
export type McpContext = Omit<CapabilityContext, "source"> & { source: "mcp"; tools: readonly Capability[] };

/** The read capabilities of the registry. */
export const readTools = (): readonly Capability[] => CAPABILITIES.filter((c) => c.kind === "read");

/**
 * The writes an agent may do, by capability name: the ONE list of what the endpoint exposes besides the reads. A write is added here
 * only by a commit that also changes the test that pins this list.
 * `spool_event_apply`, `purchase_update_apply` and `print_cost_recalc_apply` are on it although the first can delete one event and
 * the second can remove the spools of a line the owner shrinks. The fingerprint of a preview is a staleness guard, not a
 * confirmation of intent: with no preview there is no apply, and if the data changed since the preview it is refused, so the agent
 * only ever carries out a change it has just seen.
 * `purchase_update_apply` needs `confirm_removal: true` when its plan deletes spools. `purchase_create` takes a client_ref (a repeated
 * purchase would double the spools). `document_upload` takes none: a repeat stores the document again (its description and the docs say
 * so). The settings writers, `document_upload` and `demo_load` write only (a refused value stores nothing); none removes anything.
 * `backup_create` writes one file in the backups folder and, after the tenth copy, removes the oldest copy of its own (nothing else).
 */
export const EXPOSED_WRITE_TOOLS: readonly string[] = [
  "print_add",
  "print_update",
  "print_set_project",
  "spool_event_add",
  "spool_event_apply",
  "profile_update",
  "spool_update",
  "spool_dry_batch",
  "spool_add",
  "profile_create",
  "profile_create_from_catalog",
  "profile_note_add",
  "profile_source_add",
  "profile_print_profile_add",
  "profile_print_profile_update",
  "purchase_create",
  "purchase_update_apply",
  "print_cost_recalc_apply",
  "equipment_printer_save",
  "equipment_dryer_save",
  "equipment_dryer_add",
  "equipment_dryer_update",
  "equipment_drying_thresholds_save",
  "settings_low_stock_save",
  "settings_system_currency_save",
  "settings_advanced_save",
  "settings_label_base_url_save",
  "document_upload",
  "demo_load",
  "backup_create",
  "location_save",
  "location_move",
  "spool_move",
  "location_convert_apply",
  "location_bag_create",
];

/**
 * The destructive capabilities an agent may call, by name: all of them. Each takes `confirm: true`; without it (or with `confirm: false`)
 * the executor answers `confirm_required` with the text of what the call would remove (confirm-text.ts) and writes nothing, not even a
 * log row. The `*_clear` and `*_reset` ones set a profile back to its defaults and remove no entity, and stay `destructive` in the
 * registry all the same. A destructive capability is added here only by a commit that also changes the test that pins this list.
 */
export const EXPOSED_DESTRUCTIVE_TOOLS: readonly string[] = [
  "document_delete",
  "data_import",
  "demo_remove",
  "print_merge",
  "profile_delete",
  "profile_note_delete",
  "profile_source_delete",
  "profile_print_profile_delete",
  "purchase_delete",
  "spool_delete",
  "equipment_printer_clear",
  "equipment_dryer_clear",
  "equipment_dryer_delete",
  "equipment_drying_thresholds_reset",
  "location_delete",
  "location_bag_open",
];

/**
 * The capabilities that stay on the interface ONLY, by name, each with the reason. A capability that is neither exposed nor here is a
 * decision nobody made (the coverage test of the registry says so). An agent must not steer its own reach: what it could point the
 * SERVER at (a network address) or the switches of its own access belong to the owner.
 */
export const NOT_EXPOSED_TOOLS: Readonly<Record<string, string>> = {
  settings_catalog_save:
    "the catalogue address is the target of a request the SERVER makes (https to any host, no DNS check): a leaked token would aim the " +
    "server's network reach; the on/off switch is saved in the same action and stays with it",
};

/**
 * The capabilities the endpoint exposes: every read, the listed writes and the listed destructive ones, in that order. Anything else is
 * not there at all (-32602, nothing runs).
 */
export const exposedTools = (): readonly Capability[] => {
  const named = (list: readonly string[], listName: string, kind: "write" | "destructive") =>
    list.map((name) => {
      const cap = CAPABILITIES.find((c) => c.name === name);
      // a typo in a list must not silently expose nothing, and a capability on the wrong list must not skip its kind's rules
      if (!cap || cap.kind !== kind) throw new Error(`${listName} names "${name}", which is not a ${kind} capability`);
      return cap;
    });
  return [
    ...readTools(),
    ...named(EXPOSED_WRITE_TOOLS, "EXPOSED_WRITE_TOOLS", "write"),
    ...named(EXPOSED_DESTRUCTIVE_TOOLS, "EXPOSED_DESTRUCTIVE_TOOLS", "destructive"),
  ];
};

export type JsonRpcId = string | number | null;

export type JsonRpcResponse =
  { jsonrpc: "2.0"; id: JsonRpcId; result: unknown } | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

/** A protocol-level refusal: it becomes a JSON-RPC error object, never a tool result. */
class RpcFault extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isId = (v: unknown): v is JsonRpcId => v === null || typeof v === "string" || typeof v === "number";

const rpcError = (id: JsonRpcId, code: number, message: string): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

/** One registry entry as an MCP tool: the description, the input schema (advisory, the executor checks again) and the hints. */
const toolOf = (cap: Capability) => ({
  name: TOOL_PREFIX + cap.name,
  description: cap.description,
  inputSchema: inputJsonSchema(cap),
  annotations: { ...cap.annotations },
});

async function callTool(params: Record<string, unknown> | undefined, ctx: McpContext): Promise<unknown> {
  const name = params?.name;
  if (typeof name !== "string" || !name.startsWith(TOOL_PREFIX)) throw new RpcFault(RPC_ERROR.invalidParams, "Unknown tool.");
  const args = params?.arguments ?? {};
  if (!isPlainObject(args)) throw new RpcFault(RPC_ERROR.invalidParams, "The arguments must be an object.");
  // only an exposed tool is found: a registry entry outside ctx.tools answers exactly like a name that does not exist
  const cap = ctx.tools.find((c) => c.name === name.slice(TOOL_PREFIX.length));
  if (!cap) throw new RpcFault(RPC_ERROR.invalidParams, "Unknown tool.");

  // a tool that fails is an answer, not a protocol error: isError is set and the code travels in the text
  const r = await execute(cap, args, {
    source: "mcp",
    actor: ctx.actor,
    tokenId: ctx.tokenId ?? null,
    exposed: ctx.tools,
    toolPrefix: TOOL_PREFIX,
  });
  if (r.ok) return { content: [{ type: "text", text: JSON.stringify(r.value ?? null) }], isError: false };
  return { content: [{ type: "text", text: JSON.stringify({ error: r.error }) }], isError: true };
}

async function dispatch(method: string, params: Record<string, unknown> | undefined, ctx: McpContext): Promise<unknown> {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "filament-catalog", version: SCHEMA_VERSION },
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: ctx.tools.map(toolOf) };
    case "tools/call":
      return callTool(params, ctx);
    default:
      throw new RpcFault(RPC_ERROR.methodNotFound, "Method not found.");
  }
}

/**
 * Answers one parsed JSON-RPC 2.0 message. A request (it has an `id`) gets a response with the same id. A notification (no `id`)
 * gets `null`: nothing is sent back, whatever happened. A message that is not a valid request gets an invalid-request error with a
 * null id. A batch (an array) is refused: this server does not take one. Parsing the text is the transport's job (a parse error is -32700 there).
 */
export async function handleMcpMessage(msg: unknown, ctx: McpContext): Promise<JsonRpcResponse | null> {
  if (Array.isArray(msg)) return rpcError(null, RPC_ERROR.invalidRequest, "Batch requests are not supported.");
  if (!isPlainObject(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return rpcError(null, RPC_ERROR.invalidRequest, "The message is not a valid JSON-RPC 2.0 request.");

  const isNotification = !("id" in msg);
  if (!isNotification && !isId(msg.id)) return rpcError(null, RPC_ERROR.invalidRequest, "The id must be a string, a number or null.");
  const id: JsonRpcId = isNotification ? null : (msg.id as JsonRpcId);

  try {
    if (msg.params !== undefined && !isPlainObject(msg.params))
      throw new RpcFault(RPC_ERROR.invalidParams, "The params must be an object.");
    const result = await dispatch(msg.method, msg.params as Record<string, unknown> | undefined, ctx);
    return isNotification ? null : { jsonrpc: "2.0", id, result };
  } catch (e) {
    if (isNotification) return null;
    if (e instanceof RpcFault) return rpcError(id, e.code, e.message);
    // a fault of the server: logged, and the answer does not carry it
    log.error("mcp.internal", errFields(e));
    return rpcError(id, RPC_ERROR.internal, "Internal error.");
  }
}
