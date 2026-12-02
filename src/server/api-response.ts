import { NextResponse } from "next/server";

// One place for the JSON responses of the route handlers under src/app/api. It unifies the error body and the cache
// header constant; it does NOT change what any route answers today.
//
// Documented exceptions, on purpose:
// - /api/health keeps its own bodies ({status,db}): the Windows launcher polls it and the end-to-end smoke test asserts it.
// - /api/quit keeps its own bodies ({enabled}, {ok}): the launcher calls it.
//   Both only use json(), for the shared header constant.
// - src/proxy.ts answers a plain-text 403 from the middleware; it is not a route handler and stays as it is.
// - `runtime` and `dynamic` stay literal `export const` lines in every route file: Next.js reads the route segment config
//   statically, so it cannot be re-exported from a shared module.

/** The Cache-Control value of every response that must never be stored. */
export const CACHE_NO_STORE = "no-store";

export type JsonInit = {
  /** HTTP status, 200 when absent. */
  status?: number;
  /**
   * Adds `Cache-Control: no-store`. The cache policy is an explicit choice of each response: today some answers of a
   * route carry it and others of the same route do not, so there is NO default and nothing is added unless asked for.
   */
  noStore?: boolean;
  /** Further headers, e.g. a different Cache-Control; they win over noStore when both name the same header. */
  headers?: Record<string, string>;
};

/** A JSON response with exactly the status and headers asked for (and none by default). */
export function json(body: unknown, init: JsonInit = {}): NextResponse {
  const headers: Record<string, string> = {};
  if (init.noStore) headers["Cache-Control"] = CACHE_NO_STORE;
  Object.assign(headers, init.headers);
  return NextResponse.json(body, { status: init.status, headers });
}

/** The error body of a route: `{ error: code }`, plus a `message` when one is given. No cache header. */
export function jsonError(code: string, status: number, message?: string): NextResponse {
  return json(message === undefined ? { error: code } : { error: code, message }, { status });
}
