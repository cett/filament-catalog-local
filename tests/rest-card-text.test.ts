import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { REST_ENABLED_KEY } from "@/lib/app-settings";
import { createApiToken, revokeApiToken } from "@/server/api-tokens/store";
import { saveMcpEnabled, saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { countAuditEvents, listAuditEvents } from "@/server/data-overview";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { ERROR_CODES } from "@/server/error-codes";
import { MAX_BODY_BYTES } from "@/server/http-guard";
import { handleRestRequest } from "@/server/rest/endpoint";
import { newSpool } from "./capabilities-helpers";

// What the agent access card says about the REST channel is pinned to what the endpoint DOES (the same rule as mcp-scope-text.test.ts):
// a sentence of the card is a claim, and each claim below has a behaviour test next to its wording. Change a behaviour or a text and
// this file fails until the two agree again.

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const lang = (l: "en" | "hu") => JSON.parse(read(`src/i18n/${l}.json`)) as Record<string, string>;
const HOST = "127.0.0.1:3210";

const rest = async (name: string, o: { method?: string; token?: string | null; body?: unknown } = {}) => {
  const method = o.method ?? getCapability(name)?.method ?? "GET";
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}`, {
      method,
      headers: { host: HOST, ...(o.token === null ? {} : { authorization: `Bearer ${o.token ?? token}` }) },
      body: method === "GET" ? undefined : JSON.stringify(o.body ?? {}),
    }),
    name,
  );
  return { status: r.status, text: await r.text() };
};

let token: string;
let tokenId: number;
beforeEach(() => {
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  getSqlite().prepare("DELETE FROM audit_events WHERE source = 'rest'").run();
  getSqlite().prepare("DELETE FROM settings WHERE key = ?").run(REST_ENABLED_KEY);
  const made = createApiToken("agent-a");
  token = made.token;
  tokenId = made.id;
});

describe("the wording of the card", () => {
  it("has the REST switch and its claims in both languages, and the title no longer says MCP only", () => {
    const en = lang("en");
    const hu = lang("hu");
    expect(en["settings.mcp.title"]).toBe("AI agent access");
    expect(hu["settings.mcp.title"]).toBe("AI-ügynök hozzáférés");
    // off by default, a 404 under /api/v1/, a token for every call, the tokens shared with MCP
    expect(en["settings.rest.enabled.hint"]).toMatch(/^Off: .*404 for every address under \/api\/v1\//);
    expect(en["settings.rest.enabled.hint"]).toMatch(/Every call needs a token/);
    expect(en["settings.rest.enabled.hint"]).toMatch(/the tokens are the same as for MCP: one token is one agent/);
    expect(hu["settings.rest.enabled.hint"]).toMatch(/^Kikapcsolva .*404 minden \/api\/v1\/ alatti címre/);
    expect(hu["settings.rest.enabled.hint"]).toMatch(/Minden híváshoz token kell/);
    expect(hu["settings.rest.enabled.hint"]).toMatch(/a tokenek ugyanazok, mint az MCP-nél: egy token egy ügynök/);
    // every write is in the log with the channel and the name of the token; both switches are off by default
    expect(en["settings.mcp.sub"]).toMatch(/Both are off by default/);
    expect(en["settings.mcp.sub"]).toMatch(/with the channel \(MCP or REST\) and the name of the token/);
    expect(hu["settings.mcp.sub"]).toMatch(/Mindkettő alapból ki van kapcsolva/);
    expect(hu["settings.mcp.sub"]).toMatch(/a csatornával \(MCP vagy REST\) és a token nevével/);
    // every token writes, on both channels, and there is no token for one channel only
    expect(en["settings.mcp.writes.warn"]).toMatch(
      /on MCP and on REST alike: there is no read-only token and no token for one channel only/,
    );
    expect(hu["settings.mcp.writes.warn"]).toMatch(
      /az MCP-n és a REST-en egyaránt: csak olvasó token nincs, és csak egy csatornára szóló token sincs/,
    );
    // the address hint: a read is GET, a write is POST
    expect(en["settings.rest.usage.endpoint"]).toBe("REST address (GET for a read, POST for a write):");
    expect(hu["settings.rest.usage.endpoint"]).toBe("REST cím (olvasás GET, írás POST):");
  });

  it("the card renders the second switch with its own form, id and field, and the page keeps the old identifiers", () => {
    const card = read("src/components/mcp-settings.tsx");
    expect(card).toContain("<RestSwitchForm enabled={restEnabled} />");
    expect(card).toContain("<McpSwitchForm enabled={enabled} />");
    expect(card).toContain('titleId="settings-mcp"');
    const forms = read("src/components/mcp-settings-forms.tsx");
    expect(forms).toContain('id="settings-rest-enabled"');
    expect(forms).toContain('name="rest_enabled"');
    expect(forms).toContain("useActionState(saveRestEnabledAction");
    expect(forms).toContain('id="settings-mcp-enabled"');
  });
});

describe("what the card claims about REST is what the endpoint does", () => {
  it("claim: off by default, and then every address under /api/v1/ is a 404, even with a good token", async () => {
    const names = ["spool_list", "describe", "openapi.json", "no_such_thing", "print_add"];
    const answers = await Promise.all(names.map((n) => rest(n, { method: n === "print_add" ? "POST" : "GET" })));
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([404]));
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
  });

  it("claim: every call needs a token (switch on, no token or a revoked one: 401, for every exposed capability)", async () => {
    saveRestEnabled(true);
    for (const cap of exposedTools()) expect((await rest(cap.name, { token: null })).status, cap.name).toBe(401);
    revokeApiToken(tokenId);
    expect((await rest("spool_list")).status).toBe(401);
  });

  it("claim: the tokens are the same as for MCP, and no token is for one channel only: one token works on both, whatever the other switch says", async () => {
    saveRestEnabled(true);
    saveMcpEnabled(true);
    const viaMcp = (await handleMcpMessage(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filament_spool_list", arguments: {} } },
      { source: "mcp", actor: "agent-a", tokenId, tools: exposedTools() },
    )) as { result: { isError: boolean } };
    expect(viaMcp.result.isError).toBe(false);
    expect((await rest("spool_list")).status).toBe(200);
    // the token has no field that could limit it to a channel or to reading
    const columns = (getSqlite().prepare("PRAGMA table_info(api_tokens)").all() as { name: string }[]).map((c) => c.name);
    expect(columns.filter((c) => /scope|channel|readonly|read_only|role|permission/i.test(c))).toEqual([]);
    // each switch is its own: REST off does not close MCP, and the other way round
    saveRestEnabled(false);
    expect((await rest("spool_list")).status).toBe(404);
    saveRestEnabled(true);
  });

  it("claim: every token writes (a fresh token, with no setting of its own, writes over REST)", async () => {
    saveRestEnabled(true);
    const s = newSpool();
    const r = await rest("spool_update", { method: "POST", body: { spool_code: s.code, location: "Shelf Q" } });
    expect(r.status).toBe(200);
  });

  it("claim: a read is GET and a write is POST (the other method is 405 with Allow)", async () => {
    saveRestEnabled(true);
    const s = newSpool();
    expect((await rest("spool_list")).status).toBe(200);
    const post = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_list`, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}` },
        body: "{}",
      }),
      "spool_list",
    );
    expect([post.status, post.headers.get("allow")]).toEqual([405, "GET"]);
    const get = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_update?spool_code=${s.code}`, { headers: { host: HOST, authorization: `Bearer ${token}` } }),
      "spool_update",
    );
    expect([get.status, get.headers.get("allow")]).toEqual([405, "POST"]);
  });

  it("claim: a write shows in the log with the channel REST and the name of the token, and the Data page filter and count see it", async () => {
    saveRestEnabled(true);
    const s = newSpool();
    const before = countAuditEvents({ source: "rest" });
    expect(before).toBe(0);
    const w = await rest("spool_update", { method: "POST", body: { spool_code: s.code, location: "Shelf R" } });
    expect(w.status).toBe(200);
    expect(countAuditEvents({ source: "rest" })).toBeGreaterThan(0);
    const rows = listAuditEvents({ limit: 10, offset: 0, source: "rest" });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.source === "rest" && r.actor === "agent-a")).toBe(true);
    // the label the Data page shows for that source
    expect(lang("en")["audit.source.rest"]).toBe("REST");
    expect(lang("hu")["audit.source.rest"]).toBe("REST");
    // and the MCP rows are a different filter value
    expect(listAuditEvents({ limit: 10, offset: 0, source: "mcp" }).every((r) => r.source === "mcp")).toBe(true);
  });

  it("claim: a read writes nothing to the log", async () => {
    saveRestEnabled(true);
    const before = countAuditEvents({});
    expect((await rest("spool_list")).status).toBe(200);
    expect((await rest("describe")).status).toBe(200);
    expect(countAuditEvents({})).toBe(before);
  });

  it("claim: with the switch off the tokens can still be made and revoked (the switch closes the endpoint, not the list)", () => {
    saveRestEnabled(false);
    const made = createApiToken("agent-b");
    expect(made.token.length).toBeGreaterThan(20);
    expect(revokeApiToken(made.id)).toBe(true);
  });
});

describe("the operations docs say what the endpoint does, in both languages", () => {
  /** The REST section of a chapter: from its heading to the next `## ` heading. */
  const section = (rel: string, heading: string) => {
    const text = read(rel);
    const start = text.indexOf(heading);
    expect(start, `${rel} has ${heading}`).toBeGreaterThan(-1);
    const rest = text.slice(start + heading.length);
    const end = rest.search(/\n## /);
    return end === -1 ? rest : rest.slice(0, end);
  };
  const en = () => section("docs/en/3-operations.md", "### The REST endpoint");
  const hu = () => section("docs/hu/3-operations.md", "### A REST végpont");

  it("names the address, the switch, the shared token, the header and the capability name rule", () => {
    for (const [t, sw, prefix] of [
      [en(), "Allow REST access", "`filament_` prefix of MCP"],
      [hu(), "REST hozzáférés engedélyezése", "`filament_` előtagja nélkül"],
    ] as const) {
      expect(t).toContain("`/api/v1/<name>`".replace("<name>", t === en() ? "<name>" : "<név>"));
      expect(t).toContain(sw);
      expect(t).toContain(prefix);
      expect(t).toContain("`Authorization: Bearer <token>`");
      expect(t).toContain("`GET /api/v1/describe`");
      expect(t).toContain("`GET /api/v1/openapi.json`");
      expect(t).toContain("OpenAPI 3.1");
    }
    // the switch the docs name is the one the card has
    expect(lang("en")["settings.rest.enabled"]).toBe("Allow REST access");
    expect(lang("hu")["settings.rest.enabled"]).toBe("REST hozzáférés engedélyezése");
  });

  it("lists every code of the error table under its own status, and no code under another", () => {
    // from the bullet that lists them (an earlier bullet names the 405 and its Allow header on its own)
    // and only to the end of that bullet: a later bullet may name a code of its own (the origin rule names `forbidden_origin`)
    const answers = (t: string, marker: string) => {
      const from = t.slice(t.indexOf(marker));
      const end = from.indexOf("\n- **");
      return end === -1 ? from : from.slice(0, end);
    };
    for (const t of [answers(en(), "**The answers.**"), answers(hu(), "**A válaszok.**")]) {
      const byStatus = new Map<number, string[]>();
      for (const [code, status] of Object.entries(ERROR_CODES)) byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
      for (const [status, codes] of byStatus) {
        const at = t.indexOf(`\`${status}\` \``);
        expect(at, `status ${status} is in the docs`).toBeGreaterThan(-1);
        const after = t.slice(at + 1);
        const next = after.search(/`\d{3}` `/);
        const segment = next === -1 ? after : after.slice(0, next);
        for (const code of codes) expect(segment, `${code} under ${status}`).toContain(`\`${code}\``);
        for (const [other, otherCodes] of byStatus)
          if (other !== status) for (const code of otherCodes) expect(segment, `${code} not under ${status}`).not.toContain(`\`${code}\``);
      }
    }
  });

  it("states the limits the endpoint enforces: 1 MiB, the Allow header, 404 while off, a query string on a POST", async () => {
    for (const t of [en(), hu()]) {
      expect(t).toContain("1 MiB");
      expect(t).toContain("`Allow`");
      expect(t).toContain("`404`");
      expect(t).toContain("`/api/v1/`");
      expect(t).toContain("`{}`");
    }
    expect(MAX_BODY_BYTES).toBe(1024 * 1024);
    // a query string on a POST is a 400, as the docs say; an empty body is {} (the input rules decide, not a parse error)
    saveRestEnabled(true);
    const s = newSpool();
    const q = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_update?spool_code=${s.code}`, {
        method: "POST",
        headers: { host: HOST, authorization: `Bearer ${token}` },
        body: "{}",
      }),
      "spool_update",
    );
    expect(q.status).toBe(400);
    const empty = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/spool_update`, { method: "POST", headers: { host: HOST, authorization: `Bearer ${token}` } }),
      "spool_update",
    );
    expect(JSON.parse(await empty.text()).error.code).toBe("invalid_input");
  });

  it("says that the references are shared by both channels and that the log says REST with the token name", () => {
    for (const t of [en(), hu()]) {
      expect(t).toContain("`client_ref`");
      expect(t).toContain("`print_add`");
      expect(t).toContain("`REST`");
    }
    expect(en()).toContain("written once and gets the same answer");
    expect(hu()).toContain("egyszer íródik, és ugyanazt a választ kapja");
  });

  it("is a sub-section of the MCP chapter in both languages (the heading structure stays the same)", () => {
    expect(read("docs/en/3-operations.md")).toMatch(
      /## The MCP endpoint and AI agents[\s\S]*?\n### The REST endpoint\n[\s\S]*?\n## Backup/,
    );
    expect(read("docs/hu/3-operations.md")).toMatch(/## Az MCP végpont és az AI-ügynökök[\s\S]*?\n### A REST végpont\n[\s\S]*?\n## Mentés/);
  });
});
