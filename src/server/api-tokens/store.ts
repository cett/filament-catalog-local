import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { audit } from "@/server/audit";
import { storedT } from "@/server/settings";
import { generateToken, hashToken, verifyToken } from "./token";

// The access tokens of the MCP endpoint, on the database. The token core (token.ts) is pure; this is the only module that reads or
// writes the table. The raw token exists in exactly one place: the return value of createApiToken, for the caller to show once.
// It is never stored, never logged and never written to an audit row (the rows carry the NAME of the token only).

export const TOKEN_NAME_MAX = 64;

/** How often a token's last-use time is written: a busy client does not turn every call into a database write. */
export const LAST_USED_THROTTLE_MS = 60_000;

export type ApiTokenRow = {
  id: number;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

/** The name as it is stored: trimmed, 1 to 64 characters. AppError("settings.mcp.tokenName.invalid") for anything else. */
export function parseTokenName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (name.length < 1 || name.length > TOKEN_NAME_MAX) throw new AppError("settings.mcp.tokenName.invalid", { max: TOKEN_NAME_MAX });
  return name;
}

/**
 * Makes a token. The result carries the RAW token once; only its hash and a short prefix are stored. A name that is taken (by a
 * live or a revoked token) is AppError("settings.mcp.tokenName.taken"), and nothing is written then.
 */
export function createApiToken(nameInput: unknown, db: DBX = getDb()): { id: number; name: string; prefix: string; token: string } {
  const name = parseTokenName(nameInput);
  const run = (tx: DBX) => {
    if (tx.select({ id: schema.apiTokens.id }).from(schema.apiTokens).where(eq(schema.apiTokens.name, name)).get())
      throw new AppError("settings.mcp.tokenName.taken");
    const { token, prefix, hash } = generateToken();
    const row = tx.insert(schema.apiTokens).values({ name, prefix, hash }).returning({ id: schema.apiTokens.id }).get();
    audit("token", row.id, "token-create", storedT(tx)("audit.token.create", { name }), tx);
    return { id: row.id, name, prefix, token };
  };
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}

/** Every token, newest first. The hash never leaves this module. */
export function listApiTokens(db: DBX = getDb()): ApiTokenRow[] {
  const t = schema.apiTokens;
  return db
    .select({ id: t.id, name: t.name, prefix: t.prefix, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, revokedAt: t.revokedAt })
    .from(t)
    .orderBy(desc(t.id))
    .all();
}

/** Revokes a token: it stops working at once. Returns whether a live token was revoked (an unknown or an already revoked one is false and writes nothing). */
export function revokeApiToken(id: number, db: DBX = getDb()): boolean {
  const run = (tx: DBX) => {
    const t = schema.apiTokens;
    const row = tx
      .select({ name: t.name })
      .from(t)
      .where(and(eq(t.id, id), isNull(t.revokedAt)))
      .get();
    if (!row) return false;
    tx.update(t).set({ revokedAt: new Date().toISOString() }).where(eq(t.id, id)).run();
    audit("token", id, "token-revoke", storedT(tx)("audit.token.revoke", { name: row.name }), tx);
    return true;
  };
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}

/**
 * The live token that a presented value belongs to, or null (unknown, revoked and malformed are the same answer). The stored hash
 * is found by the hash of the presented value and then compared in constant time, so a row is never trusted on the index alone.
 * A success refreshes `last_used_at` at most once in LAST_USED_THROTTLE_MS.
 */
export function authenticateToken(presented: string, db: DBX = getDb(), nowMs: number = Date.now()): { id: number; name: string } | null {
  const t = schema.apiTokens;
  const row = db
    .select({ id: t.id, name: t.name, hash: t.hash, revokedAt: t.revokedAt, lastUsedAt: t.lastUsedAt })
    .from(t)
    .where(eq(t.hash, hashToken(presented)))
    .get();
  if (!row || row.revokedAt !== null || !verifyToken(presented, row.hash)) return null;
  const last = row.lastUsedAt === null ? Number.NaN : Date.parse(row.lastUsedAt);
  if (Number.isNaN(last) || nowMs - last >= LAST_USED_THROTTLE_MS)
    db.update(t)
      .set({ lastUsedAt: new Date(nowMs).toISOString() })
      .where(eq(t.id, row.id))
      .run();
  return { id: row.id, name: row.name };
}
