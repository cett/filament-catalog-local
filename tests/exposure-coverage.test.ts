import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { MCP_ENABLED_KEY, REST_ENABLED_KEY } from "@/lib/app-settings";
import { createApiToken } from "@/server/api-tokens/store";
import { saveMcpEnabled, saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, execute, getCapability } from "@/server/capabilities";
import { EXPOSED_DESTRUCTIVE_TOOLS, EXPOSED_WRITE_TOOLS, NOT_EXPOSED_TOOLS, exposedTools } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";

// The coverage guard of the registry: every capability is either EXPOSED to the agent or named in NOT_EXPOSED_TOOLS with the reason it
// stays on the interface. A new capability therefore forces a decision (a test fails until it is on one list), and the access of the
// agent to the app, which it must never steer itself (the two switches, the tokens, the end of the process, the language), is not a
// capability at all, and the REST path of the process end is a 404.

const ROOT = path.resolve(__dirname, "..");
const names = CAPABILITIES.map((c) => c.name);
const exposed = new Set(exposedTools().map((c) => c.name));

describe("every capability is exposed or named, with a reason", () => {
  it("the registry has no capability that is neither exposed nor on the not-exposed list, none on both, and the list has no stale name", () => {
    const decided = (n: string) => exposed.has(n) !== n in NOT_EXPOSED_TOOLS;
    expect(
      names.filter((n) => !decided(n)),
      "a capability nobody decided about (not exposed and not named), or exposed AND named",
    ).toEqual([]);
    expect(
      Object.keys(NOT_EXPOSED_TOOLS).filter((n) => !names.includes(n)),
      "named as not exposed but not in the registry",
    ).toEqual([]);
    // every name of the two exposed lists is a capability of the registry (exposedTools throws on a wrong one)
    for (const n of [...EXPOSED_WRITE_TOOLS, ...EXPOSED_DESTRUCTIVE_TOOLS]) expect(names, n).toContain(n);
    expect(new Set(names).size).toBe(names.length);
  });

  it("each not-exposed capability says why in a sentence, and is a write (a read is always exposed)", () => {
    for (const [name, why] of Object.entries(NOT_EXPOSED_TOOLS)) {
      expect(why.length, name).toBeGreaterThan(60);
      expect(getCapability(name)!.kind, name).toBe("write");
    }
    expect([...exposed].length + Object.keys(NOT_EXPOSED_TOOLS).length).toBe(names.length);
  });

  it("the list is the one the interface needs: only the catalogue address, which the SERVER requests", () => {
    expect(Object.keys(NOT_EXPOSED_TOOLS)).toEqual(["settings_catalog_save"]);
  });
});

describe("the access of the agent is not a capability", () => {
  const ACCESS = /token|mcp_enabled|rest_enabled|switch|quit|shutdown|locale|language|logout|session/i;
  // an `actions` entry names the server action a capability is the domain behaviour of: none of these four, which manage the access
  const ACCESS_ACTIONS = ["saveMcpEnabledAction", "saveRestEnabledAction", "createApiTokenAction", "revokeApiTokenAction"];

  it("no capability is named after the switches, the tokens, the end of the process or the language, and none is the behaviour of their actions", () => {
    expect(names.filter((n) => ACCESS.test(n))).toEqual([]);
    expect(CAPABILITIES.flatMap((c) => c.actions).filter((a) => ACCESS_ACTIONS.includes(a))).toEqual([]);
  });

  it("no source of the capabilities touches the switches, the token store or the end of the process", () => {
    const dir = path.join(ROOT, "src/server/capabilities");
    const FORBIDDEN =
      /saveMcpEnabled|saveRestEnabled|MCP_ENABLED_KEY|REST_ENABLED_KEY|api-tokens\/store|createApiToken|revokeApiToken|process\.exit|process\.kill|setLocale|LOCALE_COOKIE/;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const text = fs.readFileSync(path.join(dir, f), "utf8");
      expect(FORBIDDEN.test(text), `${f} names the switches, the token store or the end of the process`).toBe(false);
    }
  });

  it("the settings writers, called, leave both switches and the tokens as they were", async () => {
    saveMcpEnabled(true);
    saveRestEnabled(false);
    const made = createApiToken("agent-a");
    const state = () =>
      JSON.stringify([
        getSqlite().prepare("SELECT key, value FROM settings WHERE key IN (?, ?) ORDER BY key").all(MCP_ENABLED_KEY, REST_ENABLED_KEY),
        getSqlite().prepare("SELECT id, name, hash, revoked_at FROM api_tokens ORDER BY id").all(),
      ]);
    const before = state();
    const ctx = { source: "mcp", actor: "agent-a" } as const;
    const calls: [string, Record<string, unknown>][] = [
      ["settings_low_stock_save", { low_stock_g: "150" }],
      ["settings_system_currency_save", { system_currency: "EUR" }],
      ["settings_advanced_save", { cache_ttl_hours: "24", fit_reserve_c: "10", fit_hard_ease: "2", upload_max_mib: "10" }],
    ];
    for (const [name, input] of calls) {
      const r = await execute(getCapability(name)!, input, ctx);
      expect(r.ok, `${name}: ${JSON.stringify(r)}`).toBe(true);
    }
    expect(state()).toBe(before);
    expect(made.id).toBeGreaterThan(0);
  });
});

describe("the end of the process is not on the agent endpoints", () => {
  it("/api/v1/quit is the same 404 as any unknown name, with a good token, on GET and POST, and no tool of that name exists", async () => {
    const HOST = "127.0.0.1:3210";
    saveRestEnabled(true);
    const { token } = createApiToken("agent-b");
    const ask = async (name: string, method: string) => {
      const r = await handleRestRequest(
        new Request(`http://${HOST}/api/v1/${name}`, {
          method,
          headers: { host: HOST, authorization: `Bearer ${token}` },
          body: method === "GET" ? undefined : "{}",
        }),
        name,
      );
      return { status: r.status, text: await r.text() };
    };
    for (const method of ["GET", "POST"]) {
      const quit = await ask("quit", method);
      const unknown = await ask("no_such_thing", method);
      expect(quit.status).toBe(404);
      expect(quit).toEqual(unknown);
    }
    expect(names.filter((n) => /quit/i.test(n))).toEqual([]);
  });
});
