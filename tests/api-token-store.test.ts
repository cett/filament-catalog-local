import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { getMcpEnabled, saveMcpEnabled } from "@/server/app-settings";
import {
  LAST_USED_THROTTLE_MS,
  authenticateToken,
  createApiToken,
  listApiTokens,
  parseTokenName,
  revokeApiToken,
} from "@/server/api-tokens/store";
import { hashToken } from "@/server/api-tokens/token";
import { MCP_ENABLED_KEY } from "@/lib/app-settings";
import { getSqlite } from "@/db/client";

// The access tokens on the database: the lifecycle (create, list, revoke, authenticate), what is stored (the hash and the prefix,
// never the token), what the audit carries (the name, never the token), the last-use throttle, and the MCP switch (off by default).

const db = () => getDb();
const keyOf = (fn: () => unknown): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};
const tokenAudit = () => db().select().from(schema.auditEvents).where(eq(schema.auditEvents.entity, "token")).all();

beforeEach(() => {
  getSqlite().prepare("DELETE FROM api_tokens").run();
  getSqlite().prepare("DELETE FROM audit_events WHERE entity IN ('token', 'settings')").run();
  getSqlite().prepare("DELETE FROM settings WHERE key = ?").run(MCP_ENABLED_KEY);
});

describe("createApiToken", () => {
  it("returns the raw token once and stores only its hash and prefix", () => {
    const made = createApiToken("agent-a");
    expect(made.token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    expect(made.prefix).toBe(made.token.slice(0, 12));
    const row = db().select().from(schema.apiTokens).where(eq(schema.apiTokens.id, made.id)).get()!;
    expect(row.hash).toBe(hashToken(made.token));
    expect(JSON.stringify(row)).not.toContain(made.token);
    expect(row.prefix).toBe(made.prefix);
    expect(row.lastUsedAt).toBeNull();
    expect(row.revokedAt).toBeNull();
  });

  it("trims the name, and refuses an empty, a blank and a 65 character one", () => {
    expect(createApiToken("  agent-a  ").name).toBe("agent-a");
    expect(keyOf(() => createApiToken(""))).toBe("settings.mcp.tokenName.invalid");
    expect(keyOf(() => createApiToken("   "))).toBe("settings.mcp.tokenName.invalid");
    expect(keyOf(() => createApiToken("x".repeat(65)))).toBe("settings.mcp.tokenName.invalid");
    expect(keyOf(() => createApiToken(undefined))).toBe("settings.mcp.tokenName.invalid");
    expect(keyOf(() => createApiToken(42))).toBe("settings.mcp.tokenName.invalid");
    expect(createApiToken("x".repeat(64)).name).toHaveLength(64);
    expect(parseTokenName(" a ")).toBe("a");
  });

  it("refuses a taken name, a revoked token's name too, and writes nothing then", () => {
    const first = createApiToken("agent-a");
    expect(keyOf(() => createApiToken("agent-a"))).toBe("settings.mcp.tokenName.taken");
    expect(keyOf(() => createApiToken(" agent-a "))).toBe("settings.mcp.tokenName.taken");
    revokeApiToken(first.id);
    expect(keyOf(() => createApiToken("agent-a"))).toBe("settings.mcp.tokenName.taken");
    expect(listApiTokens()).toHaveLength(1);
    expect(tokenAudit().filter((a) => a.action === "token-create")).toHaveLength(1);
  });

  it("writes one audit row with the name and never the token", () => {
    const made = createApiToken("agent-a");
    const rows = tokenAudit();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: "token", entityId: made.id, action: "token-create", source: "ui", actor: null });
    expect(rows[0]!.summary).toContain("agent-a");
    expect(JSON.stringify(rows)).not.toContain(made.token);
    expect(JSON.stringify(rows)).not.toContain(made.token.slice(4));
    expect(JSON.stringify(rows)).not.toContain(hashToken(made.token));
  });
});

describe("listApiTokens", () => {
  it("lists newest first, without the hash", () => {
    createApiToken("agent-a");
    const b = createApiToken("agent-b");
    const list = listApiTokens();
    expect(list.map((t) => t.name)).toEqual(["agent-b", "agent-a"]);
    expect(list[0]!.prefix).toBe(b.prefix);
    expect(Object.keys(list[0]!).sort()).toEqual(["createdAt", "id", "lastUsedAt", "name", "prefix", "revokedAt"]);
  });
});

describe("authenticateToken", () => {
  it("accepts the token it made and names it", () => {
    const made = createApiToken("agent-a");
    expect(authenticateToken(made.token)).toEqual({ id: made.id, name: "agent-a" });
  });

  it("answers null for an unknown token, a near miss, a prefix and an empty value", () => {
    const made = createApiToken("agent-a");
    expect(authenticateToken("fcm_" + "A".repeat(43))).toBeNull();
    expect(authenticateToken(made.token.slice(0, -1) + (made.token.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(authenticateToken(made.prefix)).toBeNull();
    expect(authenticateToken("")).toBeNull();
  });

  it("answers null for a revoked token at once, and the same for every other token still works", () => {
    const a = createApiToken("agent-a");
    const b = createApiToken("agent-b");
    expect(authenticateToken(a.token)).not.toBeNull();
    expect(revokeApiToken(a.id)).toBe(true);
    expect(authenticateToken(a.token)).toBeNull();
    expect(authenticateToken(b.token)).toEqual({ id: b.id, name: "agent-b" });
  });

  it("writes last_used_at on the first use, then at most once in the throttle window", () => {
    const made = createApiToken("agent-a");
    const lastUsed = () => db().select().from(schema.apiTokens).where(eq(schema.apiTokens.id, made.id)).get()!.lastUsedAt;
    const t0 = Date.parse("2026-12-01T10:00:00.000Z");
    expect(lastUsed()).toBeNull();
    authenticateToken(made.token, db(), t0);
    expect(lastUsed()).toBe("2026-12-01T10:00:00.000Z");
    authenticateToken(made.token, db(), t0 + LAST_USED_THROTTLE_MS - 1);
    expect(lastUsed()).toBe("2026-12-01T10:00:00.000Z");
    authenticateToken(made.token, db(), t0 + LAST_USED_THROTTLE_MS);
    expect(lastUsed()).toBe("2026-12-01T10:01:00.000Z");
  });

  it("does not touch last_used_at on a failed attempt", () => {
    const made = createApiToken("agent-a");
    revokeApiToken(made.id);
    authenticateToken(made.token, db(), Date.parse("2026-12-01T10:00:00.000Z"));
    expect(listApiTokens()[0]!.lastUsedAt).toBeNull();
  });
});

describe("revokeApiToken", () => {
  it("revokes once, with one audit row; an unknown or a repeated revoke is false and silent", () => {
    const made = createApiToken("agent-a");
    expect(revokeApiToken(made.id)).toBe(true);
    expect(listApiTokens()[0]!.revokedAt).not.toBeNull();
    expect(revokeApiToken(made.id)).toBe(false);
    expect(revokeApiToken(made.id + 999)).toBe(false);
    const rows = tokenAudit().filter((a) => a.action === "token-revoke");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entityId: made.id, source: "ui", actor: null });
    expect(rows[0]!.summary).toContain("agent-a");
  });
});

describe("the MCP switch", () => {
  const mcpAudit = () => db().select().from(schema.auditEvents).where(eq(schema.auditEvents.action, "mcp")).all();

  it("is off by default and on only for the stored value 1", () => {
    expect(getMcpEnabled()).toBe(false);
    const put = (v: string) => getSqlite().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(MCP_ENABLED_KEY, v);
    for (const v of ["0", "", "true", "on", "2", " 1", "1 "]) {
      put(v);
      expect(getMcpEnabled()).toBe(false);
    }
    put("1");
    expect(getMcpEnabled()).toBe(true);
  });

  it("turns on and off, with one audit row per change and none for a repeat", () => {
    saveMcpEnabled(true);
    expect(getMcpEnabled()).toBe(true);
    saveMcpEnabled(true);
    expect(mcpAudit()).toHaveLength(1);
    saveMcpEnabled(false);
    expect(getMcpEnabled()).toBe(false);
    saveMcpEnabled(false);
    expect(mcpAudit()).toHaveLength(2);
    expect(mcpAudit().every((a) => a.entity === "settings" && a.source === "ui")).toBe(true);
  });
});
