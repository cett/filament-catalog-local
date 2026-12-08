// A tiny logging helper: a level, an event name and a few flat fields, as one line.
//
// In production (and in tests) one line of JSON: {"level","event","ts",...fields}, in that key order. The Windows launcher already
// sends the server's stdout and stderr to the log file in the data folder, so a line written here ends up there with no new
// transport, file or setting. In `next dev` the same call prints a readable line: `[warn] event key=value`.
//
// Isomorphic on purpose (src/i18n/core.ts reaches client bundles): no Node import and no `process` access of its own; the only
// environment question goes through isDevelopment() of the env module.
//
// This is the one file in src that may call console.*; the lint rule `no-console` allows it here and nowhere else.
//
// PRIVACY: a field never carries user data: no file name, no file text, no profile or spool value, no path. The message of a
// thrown Error is allowed (it is ours or a library's) and is cut to 300 characters, with no stack (errFields); where the message
// can quote user data or a path, the call site uses errKind instead, which logs the error's name and string code, never the message.

import { isDevelopment } from "@/config/env";

export type LogLevel = "warn" | "error";
type FieldValue = string | number | boolean | null;
/** A flat record of primitives. The three keys the line owns cannot be passed (a type guard; the helper also drops them at run time). */
export type LogFields = Record<string, FieldValue> & { level?: never; event?: never; ts?: never };

/** The longest error text one line carries. */
export const MAX_ERR_LENGTH = 300;

/**
 * The field for a caught value: `{ err: "<name>: <message>" }`, cut to MAX_ERR_LENGTH characters, never a stack.
 * An Error without a message gives its name alone; any other thrown value gives its string form (an object gives its
 * `[object X]` tag, because String() of an object without a prototype throws, and a logger must not).
 */
export function errFields(e: unknown): { err: string } {
  let text: string;
  if (e instanceof Error) text = e.message ? `${e.name}: ${e.message}` : e.name;
  else if (typeof e === "object" && e !== null) text = Object.prototype.toString.call(e);
  else text = String(e);
  return { err: text.slice(0, MAX_ERR_LENGTH) };
}

/**
 * The field for a caught value when its MESSAGE must stay out of the log (it may quote user data, a file's first characters
 * or a path): `{ err: "<name>" }`, plus `code` when the value carries a string `code` (a Node system error: "ENOENT"). Never the
 * message, never a stack. A thrown value that is not an Error gives `{ err: "non-error" }`, whatever it holds. Both fields are cut
 * to MAX_ERR_LENGTH characters.
 */
export function errKind(e: unknown): { err: string; code?: string } {
  if (!(e instanceof Error)) return { err: "non-error" };
  const code = (e as { code?: unknown }).code;
  const kind: { err: string; code?: string } = { err: e.name.slice(0, MAX_ERR_LENGTH) };
  if (typeof code === "string") kind.code = code.slice(0, MAX_ERR_LENGTH);
  return kind;
}

const OWNED_KEYS = new Set(["level", "event", "ts"]);

function emit(level: LogLevel, event: string, fields?: LogFields) {
  const sink = level === "error" ? console.error : console.warn;
  // the caller's fields without the keys the line owns, so a cast can never overwrite level, event or ts
  const own = Object.entries(fields ?? {}).filter(([key]) => !OWNED_KEYS.has(key));
  if (isDevelopment()) {
    sink(`[${level}] ${event}${own.map(([key, value]) => ` ${key}=${value}`).join("")}`);
    return;
  }
  sink(JSON.stringify({ level, event, ts: new Date().toISOString(), ...Object.fromEntries(own) }));
}

export const log = {
  /** Something went wrong or was refused, and the program carries on. `event` is a short stable English identifier. */
  warn: (event: string, fields?: LogFields) => emit("warn", event, fields),
  /** A request or an operation failed. */
  error: (event: string, fields?: LogFields) => emit("error", event, fields),
  /** The text as given, in one console call, with no JSON and no prefix: for a message that already has its own fixed shape. */
  raw: (level: LogLevel, text: string) => (level === "error" ? console.error(text) : console.warn(text)),
};
