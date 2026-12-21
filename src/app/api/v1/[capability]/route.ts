import { handleRestRequest } from "@/server/rest/endpoint";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET|POST /api/v1/<capability>: the REST projection of the capability registry. Every method of the path is handed to the same
// function: with the switch off the answer is the same 404 whatever the method, and a method the framework would answer on its own
// (HEAD from GET, OPTIONS) is exported here so it cannot say that the path exists. This holds for the names that reach the function:
// the framework answers first for a trailing-slash address (308 to the one without) and for a path this route does not match
// (its own 404 page). The rules are in src/server/rest/endpoint.ts.
type Ctx = { params: Promise<{ capability: string }> };
const handle = async (req: Request, ctx: Ctx) => handleRestRequest(req, (await ctx.params).capability);

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
