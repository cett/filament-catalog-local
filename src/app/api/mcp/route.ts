import { handleMcpRequest } from "@/server/mcp/endpoint";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/mcp: the MCP endpoint (stateless streamable HTTP, JSON answers only). Every method of the path is handed to the same
// function: with the switch off the answer is the same 404 whatever the method, and a method the framework would answer on its own
// (HEAD from GET, OPTIONS) is exported here so it cannot say that the path exists. The rules are in src/server/mcp/endpoint.ts.
export const POST = handleMcpRequest;
export const GET = handleMcpRequest;
export const PUT = handleMcpRequest;
export const PATCH = handleMcpRequest;
export const DELETE = handleMcpRequest;
export const HEAD = handleMcpRequest;
export const OPTIONS = handleMcpRequest;
