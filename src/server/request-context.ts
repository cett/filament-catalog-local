import { AsyncLocalStorage } from "node:async_hooks";

// The request context: which surface a write comes from, and who made the call. The shared executor (capabilities/execute.ts)
// sets it around every capability call; `audit()` reads it, so every domain function that already writes an audit row is
// labelled without being touched. Outside a capability call (the server actions of the web interface) there is no context
// and the row is `ui`, with no actor: the interface has no login to name.

/** Where a write came from: the web interface, an MCP client or the REST API. The same three values the audit column accepts. */
export type AuditSource = "ui" | "mcp" | "rest";

export interface RequestContext {
  source: AuditSource;
  /** The name of the token that made the call, never the token itself; null for the interface. */
  actor: string | null;
}

/** What a write outside any capability call is: the interface, no named actor. */
export const UI_CONTEXT: RequestContext = Object.freeze({ source: "ui", actor: null });

// One store for the whole process: Next can load this module once per bundle, and a store per copy would hide the context set
// by the route from the domain code it calls. The symbol is registered globally, so every copy finds the same store.
const KEY = Symbol.for("filament.request-context");
type Holder = { [KEY]?: AsyncLocalStorage<RequestContext> };
const holder = globalThis as unknown as Holder;
const store = (holder[KEY] ??= new AsyncLocalStorage<RequestContext>());

/** Runs `fn` (and everything it awaits) with `ctx` as the request context. */
export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return store.run({ source: ctx.source, actor: ctx.actor }, fn);
}

/** The context of the call in progress, or the interface when there is none. */
export function currentRequestContext(): RequestContext {
  return store.getStore() ?? UI_CONTEXT;
}
