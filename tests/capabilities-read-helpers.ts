import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { getDb } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";

// Shared by the tests of the read capabilities: a call through the executor as an agent would make it, the answer or the error code,
// and a dump of every table, so a test can prove that a read leaves the database as it found it.

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };

/** Calls a registered capability by name; the answer is the executor's own (ok with a value, or not ok with an error). */
export const read = (name: string, input: unknown = {}) => execute(getCapability(name)!, input, ctx);

/** The value of a read that must succeed. */
export async function okOf<T = Record<string, unknown>>(name: string, input: unknown = {}): Promise<T> {
  const r = await read(name, input);
  if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
  return r.value as T;
}

/** The stable error code of a read that must be refused. */
export async function codeOf(name: string, input: unknown): Promise<string> {
  const r = await read(name, input);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

/** The i18n key of the domain error a read was refused with (a not_found names which thing was not found). */
export async function keyOf(name: string, input: unknown): Promise<unknown> {
  const r = await read(name, input);
  expect(r.ok).toBe(false);
  return ((r as { ok: false; error: { details?: { key?: string } } }).error.details ?? {}).key;
}

/** Every table of the database, as JSON: the state the reads must leave alone. */
export function dump(): string {
  const db = getDb();
  const names = db
    .all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`)
    .map((r) => r.name);
  return JSON.stringify(names.map((n) => [n, db.all(sql.raw(`select * from "${n}"`))]));
}
