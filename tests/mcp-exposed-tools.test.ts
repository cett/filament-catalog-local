import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { CAPABILITIES } from "@/server/capabilities";
import {
  EXPOSED_DESTRUCTIVE_TOOLS,
  EXPOSED_WRITE_TOOLS,
  exposedTools,
  handleMcpMessage,
  readTools,
  type McpContext,
} from "@/server/mcp/protocol";
import { addSpoolEvent } from "@/server/stock";
import { dump } from "./capabilities-read-helpers";
import { newSpool } from "./capabilities-helpers";

// What the MCP endpoint exposes: every read and exactly the listed writes. The list is pinned here by name, so a write cannot join it
// without a commit that changes this test. A capability that is not exposed is not there at all: it answers like an unknown name
// and writes nothing. A write that IS exposed reaches the executor with the token that makes the call (the idempotency needs it).

const EXPOSED = [
  "print_add",
  "print_update",
  "print_set_project",
  "spool_event_add",
  "spool_event_apply",
  "profile_update",
  "spool_update",
  "spool_dry_batch",
  "spool_add",
  "profile_create",
  "profile_create_from_catalog",
  "profile_note_add",
  "profile_source_add",
  "profile_print_profile_add",
  "profile_print_profile_update",
  "purchase_create",
  "purchase_update_apply",
  "print_cost_recalc_apply",
  "equipment_printer_save",
  "equipment_dryer_save",
  "equipment_dryer_add",
  "equipment_dryer_update",
  "equipment_drying_thresholds_save",
  "settings_low_stock_save",
  "settings_system_currency_save",
  "settings_advanced_save",
  "settings_label_base_url_save",
  "document_upload",
  "demo_load",
  "backup_create",
  "location_save",
  "location_move",
  "spool_move",
  "location_convert_apply",
  "location_bag_create",
];

// the 15 destructive tools, each takes `confirm: true` (destructive-tools.test.ts runs every one of them on both channels)
const EXPOSED_DESTRUCTIVE = [
  "document_delete",
  "data_import",
  "demo_remove",
  "print_merge",
  "profile_delete",
  "profile_note_delete",
  "profile_source_delete",
  "profile_print_profile_delete",
  "purchase_delete",
  "spool_delete",
  "equipment_printer_clear",
  "equipment_dryer_clear",
  "equipment_dryer_delete",
  "equipment_drying_thresholds_reset",
  "location_delete",
  "location_bag_open",
];

const token = createApiToken("agent-a");
const ctx: McpContext = { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() };
const call = (name: string, args: unknown = {}, id = 1) =>
  handleMcpMessage({ jsonrpc: "2.0", id, method: "tools/call", params: { name: `filament_${name}`, arguments: args } }, ctx);

const rpcError = (r: Awaited<ReturnType<typeof call>>) => {
  if (!r || !("error" in r)) throw new Error("expected an error");
  return r.error;
};
const resultOf = (r: Awaited<ReturnType<typeof call>>) => {
  if (!r || !("result" in r)) throw new Error("expected a result");
  const res = r.result as { content: { text: string }[]; isError: boolean };
  return { isError: res.isError, body: JSON.parse(res.content[0]!.text) as Record<string, unknown> };
};

describe("the exposed set", () => {
  it("is every read, exactly the listed writes and exactly the listed destructive tools, by name", () => {
    expect([...EXPOSED_WRITE_TOOLS]).toEqual(EXPOSED);
    expect([...EXPOSED_DESTRUCTIVE_TOOLS]).toEqual(EXPOSED_DESTRUCTIVE);
    const names = exposedTools().map((c) => c.name);
    expect(names).toEqual([...readTools().map((c) => c.name), ...EXPOSED, ...EXPOSED_DESTRUCTIVE]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("a destructive capability is exposed only from its own list, and no capability outside the two lists is exposed as a writer", () => {
    for (const c of exposedTools()) {
      if (c.kind === "destructive") expect(EXPOSED_DESTRUCTIVE).toContain(c.name);
      if (c.kind === "write") expect(EXPOSED).toContain(c.name);
    }
    // a name on the wrong list is refused at load, not silently skipped
    expect(() => exposedTools()).not.toThrow();
  });

  it("the writers say what they are: not read-only, not destructive, idempotent only where a repeat leaves the same state", () => {
    for (const name of EXPOSED) {
      const cap = exposedTools().find((c) => c.name === name)!;
      expect(cap.annotations.readOnlyHint).toBe(false);
      expect(cap.annotations.destructiveHint).toBe(false);
      // a client_ref makes a repeat harmless; an update to a given value is idempotent by itself; nothing else is
      expect(cap.annotations.idempotentHint).toBe(cap.clientRef === true || cap.idempotent === true);
    }
    // at least one of each kind is on the list, so the assertion above is not vacuous
    expect(exposedTools().some((c) => c.kind === "write" && c.clientRef)).toBe(true);
    expect(exposedTools().some((c) => c.kind === "write" && !c.clientRef && c.annotations.idempotentHint)).toBe(true);
  });

  it("tools/list shows exactly the exposed set, with the tool prefix", async () => {
    const r = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx);
    const tools = ((r as { result: { tools: { name: string }[] } }).result.tools ?? []).map((t) => t.name);
    expect(tools).toEqual(exposedTools().map((c) => `filament_${c.name}`));
  });

  it("describe lists the same set, so an agent never reads about a tool it cannot call", async () => {
    const body = resultOf(await call("describe")).body as { capabilities: { name: string }[] };
    expect(body.capabilities.map((c) => c.name).sort()).toEqual(
      exposedTools()
        .map((c) => c.name)
        .sort(),
    );
  });
});

describe("a capability that is not exposed", () => {
  it("answers like an unknown name, for every writer outside the list, and the database stays as it was", async () => {
    const unknown = rpcError(await call("no_such_tool"));
    const outside = CAPABILITIES.filter((c) => c.kind !== "read" && !EXPOSED.includes(c.name) && !EXPOSED_DESTRUCTIVE.includes(c.name));
    // the one write that stays on the interface is outside (NOT_EXPOSED_TOOLS), and nothing else is
    expect(outside.map((c) => c.name)).toEqual(["settings_catalog_save"]);
    const before = dump();
    for (const cap of outside) {
      const r = rpcError(await call(cap.name, { confirm: true }));
      expect(r).toEqual(unknown);
      expect(r.code).toBe(-32602);
    }
    expect(dump()).toBe(before);
  });
});

describe("spool_event_apply with change=delete: the fingerprint of a preview is the confirmation", () => {
  const events = (spoolId: number) =>
    getDb()
      .select()
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, spoolId))
      .all()
      .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  const remainingOf = (spoolId: number) => getDb().select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get()!.remainingG;
  const setup = () => {
    const s = newSpool({ initialWeightG: 1000 });
    for (const [at, g] of [
      ["2026-04-01", 900],
      ["2026-04-10", 700],
    ] as const)
      addSpoolEvent(s.id, {
        type: "measure",
        at,
        remainingG: g,
        usedG: null,
        isEstimate: false,
        dryTempC: null,
        dryHours: null,
        newStatus: null,
        note: null,
        printNote: null,
        printFailed: false,
      } as never);
    const [first, last] = events(s.id);
    return { ...s, first: first!, last: last! };
  };
  const preview = async (code: string, eventId: number) =>
    (resultOf(await call("spool_event_preview", { spool_code: code, change: "delete", event_id: eventId })).body as { fingerprint: string })
      .fingerprint;
  const apply = async (code: string, eventId: number, fingerprint: string) =>
    resultOf(await call("spool_event_apply", { spool_code: code, change: "delete", event_id: eventId, fingerprint }));

  it("the description says that a delete removes the event and the spool is recalculated from the rest", () => {
    const d = exposedTools().find((c) => c.name === "spool_event_apply")!.description;
    expect(d).toMatch(/DELETED/);
    expect(d).toMatch(/recalculated from the events that remain/);
    expect(d).toMatch(/fingerprint/);
  });

  it("a false, an empty and a missing fingerprint are refused, and nothing is written (the whole database is as it was)", async () => {
    const s = setup();
    const before = dump();
    const wrong = await apply(s.code, s.last.id, "0".repeat(64));
    expect(wrong.isError).toBe(true);
    expect((wrong.body.error as { code: string }).code).toBe("preview_stale");
    const empty = await apply(s.code, s.last.id, "");
    expect((empty.body.error as { code: string }).code).toBe("invalid_input");
    const missing = resultOf(await call("spool_event_apply", { spool_code: s.code, change: "delete", event_id: s.last.id }));
    expect((missing.body.error as { code: string }).code).toBe("invalid_input");
    expect(dump()).toBe(before);
  });

  it("the fingerprint of a plan the data has moved away from is refused, and nothing is written", async () => {
    const s = setup();
    const stale = await preview(s.code, s.last.id);
    // the data changes after the preview: an event is added
    resultOf(await call("spool_event_add", { spool_code: s.code, type: "note", note: "moved on", at: "2026-04-12" }, 2));
    const before = dump();
    const r = await apply(s.code, s.last.id, stale);
    expect((r.body.error as { code: string }).code).toBe("preview_stale");
    expect(dump()).toBe(before);
  });

  it("a fingerprint of the preview of ANOTHER event does not delete this one", async () => {
    const s = setup();
    const other = await preview(s.code, s.first.id);
    const before = dump();
    const r = await apply(s.code, s.last.id, other);
    expect(r.isError).toBe(true);
    expect(dump()).toBe(before);
  });

  it("with the fingerprint of its own preview it deletes the event, recalculates the spool, and the log says mcp and the token", async () => {
    const s = setup();
    expect(remainingOf(s.id)).toBe(700);
    const fp = await preview(s.code, s.last.id);
    const mark = getDb().select().from(schema.auditEvents).all().length;
    const r = await apply(s.code, s.last.id, fp);
    expect(r.isError).toBe(false);
    expect(events(s.id).map((e) => e.id)).toEqual([s.first.id]);
    expect(remainingOf(s.id)).toBe(900);
    const rows = getDb().select().from(schema.auditEvents).all().slice(mark);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const row of rows) expect(row).toMatchObject({ source: "mcp", actor: "agent-a" });
    // the same fingerprint again changes nothing: the event is gone
    const before = dump();
    expect((await apply(s.code, s.last.id, fp)).isError).toBe(true);
    expect(dump()).toBe(before);
  });
});

describe("an exposed write", () => {
  const line = (code: string) => ({ spool_code: code, used_g: 5 });
  const printCount = () => getDb().select().from(schema.prints).all().length;

  it("reaches the executor with the token: a repeated client_ref writes the print once", async () => {
    const s = newSpool();
    const args = { name: "Bracket", at: "2026-01-02", lines: [line(s.code)], client_ref: "ref-protocol" };
    const before = printCount();
    const first = resultOf(await call("print_add", args));
    expect(first.isError).toBe(false);
    expect(printCount()).toBe(before + 1);
    const again = resultOf(await call("print_add", args, 2));
    expect(again).toEqual(first);
    expect(printCount()).toBe(before + 1);
  });

  it("the same client_ref with another input is client_ref_conflict and writes nothing", async () => {
    const s = newSpool();
    await call("print_add", { name: "One", at: "2026-01-02", lines: [line(s.code)], client_ref: "ref-conflict" });
    const before = dump();
    const r = resultOf(await call("print_add", { name: "Two", at: "2026-01-02", lines: [line(s.code)], client_ref: "ref-conflict" }, 2));
    expect(r.isError).toBe(true);
    expect((r.body.error as { code: string }).code).toBe("client_ref_conflict");
    expect(dump()).toBe(before);
  });

  it("without a token in the context a client_ref is refused: the interface has no references", async () => {
    const s = newSpool();
    const noToken: McpContext = { source: "mcp", actor: "agent-a", tools: exposedTools() };
    const r = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "filament_print_add", arguments: { name: "X", at: "2026-01-02", lines: [line(s.code)], client_ref: "ref-none" } },
      },
      noToken,
    );
    const res = resultOf(r);
    expect(res.isError).toBe(true);
    expect((res.body.error as { code: string }).code).toBe("invalid_input");
  });
});

describe("spool_update and spool_dry_batch over the protocol", () => {
  it("spool_update changes the one field and answers with the state; it takes no client_ref (it is idempotent by itself)", async () => {
    const s = newSpool({ initialWeightG: 1000 });
    const r = resultOf(await call("spool_update", { spool_code: s.code, location: "Shelf Q" }));
    expect(r.isError).toBe(false);
    expect(r.body).toMatchObject({ code: s.code, location: "Shelf Q" });
    const ref = resultOf(await call("spool_update", { spool_code: s.code, location: "Shelf R", client_ref: "no-ref-here" }));
    expect(ref.isError).toBe(true);
    expect((ref.body.error as { code: string }).code).toBe("invalid_input");
    expect(resultOf(await call("spool_get", { spool_code: s.code })).body).toMatchObject({ location: "Shelf Q" });
  });

  it("spool_dry_batch dries every spool once, and a repeated client_ref answers from the store without a second drying", async () => {
    const [a, b] = [newSpool(), newSpool()];
    const args = { spool_codes: [a.code, b.code], dry_temp_c: 50, dry_hours: 4, at: "2026-04-01", client_ref: "dry-batch-1" };
    const first = resultOf(await call("spool_dry_batch", args));
    expect(first.isError).toBe(false);
    expect((first.body.spools as { code: string }[]).map((s) => s.code)).toEqual([a.code, b.code]);
    const mark = dump();
    expect(resultOf(await call("spool_dry_batch", args)).body).toEqual(first.body);
    expect(dump()).toBe(mark);
  });
});
