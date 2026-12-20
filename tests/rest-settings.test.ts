import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { MCP_ENABLED_KEY, REST_ENABLED_KEY, parseRestEnabled } from "@/lib/app-settings";
import { getMcpEnabled, getRestEnabled, saveMcpEnabled, saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES } from "@/server/capabilities";

// The REST switch (`rest_enabled`): off by default, on only for the stored value "1", its own audit line, independent of the MCP switch,
// and never reachable by an agent (no capability writes a `*_enabled` setting, so a token cannot switch its own access on).

const restAudit = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.action, "rest")).all();
const put = (key: string, v: string) => getSqlite().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, v);

describe("the REST switch", () => {
  it("is off by default and on only for the stored value 1", () => {
    expect(getRestEnabled()).toBe(false);
    for (const v of ["0", "", "true", "on", "2", " 1", "1 "]) {
      put(REST_ENABLED_KEY, v);
      expect(getRestEnabled(), JSON.stringify(v)).toBe(false);
    }
    put(REST_ENABLED_KEY, "1");
    expect(getRestEnabled()).toBe(true);
    expect(parseRestEnabled(null)).toBe(false);
    expect(parseRestEnabled(undefined)).toBe(false);
  });

  it("turns on and off, with one audit row per change and none for a repeat, and the row says the state", () => {
    saveRestEnabled(false);
    const start = restAudit().length;
    saveRestEnabled(true);
    expect(getRestEnabled()).toBe(true);
    saveRestEnabled(true);
    expect(restAudit()).toHaveLength(start + 1);
    saveRestEnabled(false);
    expect(getRestEnabled()).toBe(false);
    saveRestEnabled(false);
    const rows = restAudit().slice(start);
    expect(rows).toHaveLength(2);
    expect(rows.every((a) => a.entity === "settings" && a.source === "ui" && a.actor === null)).toBe(true);
    expect(rows[0]!.summary).toMatch(/REST/);
    expect(rows[0]!.summary).not.toBe(rows[1]!.summary);
  });

  it("is independent of the MCP switch: each one reads its own key and writes its own audit line", () => {
    saveMcpEnabled(false);
    saveRestEnabled(false);
    const mcpRows = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.action, "mcp")).all().length;
    const mcpBefore = mcpRows();
    saveRestEnabled(true);
    expect(getRestEnabled()).toBe(true);
    expect(getMcpEnabled()).toBe(false);
    expect(mcpRows()).toBe(mcpBefore);
    saveMcpEnabled(true);
    saveRestEnabled(false);
    expect(getMcpEnabled()).toBe(true);
    expect(getRestEnabled()).toBe(false);
    put(MCP_ENABLED_KEY, "0");
    expect(getRestEnabled()).toBe(false);
  });
});

describe("an agent cannot switch its own access", () => {
  it("no capability carries the actions that write an access switch, and none of their source touches one", () => {
    const actions = CAPABILITIES.flatMap((c) => c.actions);
    for (const a of ["saveMcpEnabledAction", "saveRestEnabledAction"]) expect(actions).not.toContain(a);
    const dir = path.resolve(import.meta.dirname, "../src/server/capabilities");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const text = fs.readFileSync(path.join(dir, file), "utf8");
      expect(text, file).not.toMatch(/saveMcpEnabled|saveRestEnabled|MCP_ENABLED_KEY|REST_ENABLED_KEY|_enabled["'`]/);
    }
  });
});
