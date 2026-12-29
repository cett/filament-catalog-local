import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { desc, gt, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { audit } from "@/server/audit";
import { execute, getCapability } from "@/server/capabilities";
import { AUDIT_ENTITIES, auditEntityOf, targetOf } from "@/server/capabilities/execute";
import { defineCapability, type CapabilityContext } from "@/server/capabilities/types";
import { EXPOSED_WRITE_TOOLS } from "@/server/mcp/protocol";
import { newProfile, newSpool } from "./capabilities-helpers";

// The log is never blind to an agent's write: a write that finished and left no audit row gets one from the executor, with the surface
// and the token's name. A write that logs by itself gets no second row, a read gets none, a refused or failed write gets none, and a
// replay of a client_ref writes nothing at all. Every exposed writer leaves at least one row labelled `mcp`.

const token = createApiToken("agent-a");
const ctx: CapabilityContext = { source: "mcp", actor: "agent-a", tokenId: token.id };

const lastId = () => getDb().select().from(schema.auditEvents).orderBy(desc(schema.auditEvents.id)).limit(1).get()?.id ?? 0;
const rowsSince = (id: number) => getDb().select().from(schema.auditEvents).where(gt(schema.auditEvents.id, id)).all();

/** A synthetic write whose domain function does what the test says. */
const probe = (name: string, run: () => unknown, extra: { clientRef?: boolean; kind?: "read" | "write" } = {}) =>
  defineCapability({
    name,
    description: "A probe capability for the audit fallback tests.",
    kind: extra.kind ?? "write",
    actions: [],
    clientRef: extra.clientRef,
    input: z.object({}),
    run,
  });

describe("the fallback row", () => {
  it("a write that logs nothing gets one row: the surface, the token's name, the entity of its name, the capability as the summary", async () => {
    const before = lastId();
    const r = await execute(
      probe("spool_probe_quiet", () => ({ done: true })),
      {},
      ctx,
    );
    expect(r.ok).toBe(true);
    const rows = rowsSince(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: "spool", action: "call", summary: "spool_probe_quiet", source: "mcp", actor: "agent-a" });
  });

  it("a capability whose name has no label on the data page is logged under system", async () => {
    const before = lastId();
    await execute(
      probe("zzz_probe_quiet", () => null),
      {},
      ctx,
    );
    expect(rowsSince(before).map((r) => r.entity)).toEqual(["system"]);
  });

  it("a write that logs by itself gets no second row", async () => {
    const before = lastId();
    await execute(
      probe("print_probe_logs", () => audit("print", null, "print-create", "own row")),
      {},
      ctx,
    );
    const rows = rowsSince(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "print-create", source: "mcp", actor: "agent-a" });
  });

  it("an asynchronous write is covered too, once", async () => {
    const before = lastId();
    await execute(
      probe("spool_probe_async", async () => ({ done: true })),
      {},
      ctx,
    );
    expect(rowsSince(before)).toHaveLength(1);
  });

  it("a read writes no row, and a write that fails or is refused writes none", async () => {
    const before = lastId();
    await execute(
      probe("spool_probe_read", () => ({ n: 1 }), { kind: "read" }),
      {},
      ctx,
    );
    await execute(
      probe("spool_probe_fails", () => {
        throw new Error("boom");
      }),
      {},
      ctx,
    );
    await execute(
      probe("spool_probe_refused", () => null),
      { extra: 1 },
      ctx,
    );
    expect(rowsSince(before)).toHaveLength(0);
  });

  it("a replay of a client_ref writes no row, the first call writes one", async () => {
    const cap = probe("spool_probe_ref", () => ({ done: true }), { clientRef: true });
    const before = lastId();
    await execute(cap, { client_ref: "audit-ref-1" }, ctx);
    expect(rowsSince(before)).toHaveLength(1);
    const mid = lastId();
    const again = await execute(cap, { client_ref: "audit-ref-1" }, ctx);
    expect(again.ok).toBe(true);
    expect(rowsSince(mid)).toHaveLength(0);
  });

  it("the entity is always one the data page has a label for, in both languages", () => {
    const root = path.resolve(__dirname, "..");
    for (const lang of ["en", "hu"]) {
      const keys = JSON.parse(fs.readFileSync(path.join(root, "src/i18n", `${lang}.json`), "utf8")) as Record<string, string>;
      for (const e of AUDIT_ENTITIES) expect(keys[`audit.entity.${e}`], `${lang} ${e}`).toBeTruthy();
    }
    for (const name of EXPOSED_WRITE_TOOLS) expect(AUDIT_ENTITIES as readonly string[]).toContain(auditEntityOf(name));
    expect(auditEntityOf("no_such")).toBe("system");
    expect(auditEntityOf("")).toBe("system");
  });
});

describe("the fallback row names its target", () => {
  const fallbackRows = (since: number) => rowsSince(since).filter((r) => r.action === "call");

  it("spool_update says which spool; the fallback row carries no entity id", async () => {
    const a = newSpool();
    const mark = lastId();
    expect((await execute(getCapability("spool_update")!, { spool_code: a.code, location: "Shelf Z" }, ctx)).ok).toBe(true);
    const rows = fallbackRows(mark);
    expect(rows.map((r) => r.summary)).toEqual([`spool_update ${a.code}`]);
    // the row is about the spool entity by the first word of the name, and the executor puts no id into it
    expect(rows[0]).toMatchObject({ entity: "spool", entityId: null, source: "mcp", actor: "agent-a" });
  });

  it("a write with no target in its input keeps the bare capability name", async () => {
    const mark = lastId();
    await execute(
      probe("spool_probe_plain", () => null),
      {},
      ctx,
    );
    expect(fallbackRows(mark).map((r) => r.summary)).toEqual(["spool_probe_plain"]);
  });

  it("targetOf: nothing, one code, a list in order, a print id; a value of another type is ignored", () => {
    expect(targetOf({})).toBe("");
    expect(targetOf({ spool_code: "FC-0001" })).toBe("FC-0001");
    expect(targetOf({ spool_codes: ["FC-0002", "FC-0001"] })).toBe("FC-0002, FC-0001");
    expect(targetOf({ print_id: 12 })).toBe("12");
    expect(targetOf({ spool_code: 5, spool_codes: "FC-0001", print_id: "12" })).toBe("");
    expect(targetOf({ spool_codes: ["FC-0001", 7, null] })).toBe("FC-0001");
  });

  it("targetOf: a profile and a purchase are named by the number the agent gave, a value of another type is ignored", () => {
    expect(targetOf({ profile_id: 7 })).toBe("profile 7");
    expect(targetOf({ purchase_id: 12 })).toBe("purchase 12");
    expect(targetOf({ spool_code: "FC-0001", profile_id: 7 })).toBe("FC-0001, profile 7");
    expect(targetOf({ profile_id: "7", purchase_id: null })).toBe("");
  });

  it("a write on a profile says which profile in its fallback row, and the row carries no entity id", async () => {
    const profile_id = newProfile();
    const mark = lastId();
    // a probe that logs nothing itself, called with a profile number
    const cap = defineCapability({
      name: "profile_probe_quiet",
      description: "A probe capability for the audit fallback tests.",
      kind: "write",
      actions: [],
      input: z.object({ profile_id: z.number() }),
      run: () => null,
    });
    expect((await execute(cap, { profile_id }, ctx)).ok).toBe(true);
    expect(fallbackRows(mark).map((r) => r.summary)).toEqual([`profile_probe_quiet profile ${profile_id}`]);
    expect(fallbackRows(mark)[0]).toMatchObject({ entity: "profile", entityId: null });
  });

  it("targetOf: 20 codes are shown whole, the 21st and the rest become (+N)", () => {
    const codes = Array.from({ length: 50 }, (_, i) => `C${i}`);
    expect(targetOf({ spool_codes: codes.slice(0, 20) })).toBe(codes.slice(0, 20).join(", "));
    expect(targetOf({ spool_codes: codes.slice(0, 21) })).toBe(`${codes.slice(0, 20).join(", ")}, ... (+1)`);
    expect(targetOf({ spool_codes: codes })).toBe(`${codes.slice(0, 20).join(", ")}, ... (+30)`);
  });

  it("targetOf: a list longer than 200 characters is cut at a whole code, and a single huge code is cut to 200", () => {
    const long = Array.from({ length: 10 }, (_, i) => `${String(i).repeat(30)}`);
    const out = targetOf({ spool_codes: long });
    // 6 codes of 30 characters and 5 separators = 190; the 7th would pass 200
    expect(out).toBe(`${long.slice(0, 6).join(", ")}, ... (+4)`);
    expect(out.split(", ... ")[0]!.length).toBeLessThanOrEqual(200);
    const huge = targetOf({ spool_code: "X".repeat(5000) });
    expect(huge).toBe("X".repeat(200));
  });
});

describe("spool_dry_batch writes one log row per spool", () => {
  const batch = (spool_codes: string[], extra: Record<string, unknown> = {}) =>
    execute(getCapability("spool_dry_batch")!, { spool_codes, dry_temp_c: 50, dry_hours: 4, ...extra }, ctx);
  const eventsOf = (ids: number[]) =>
    getDb()
      .select()
      .from(schema.spoolEvents)
      .all()
      .filter((e) => ids.includes(e.spoolId));

  it("3 spools are 3 rows in the order of the codes, each naming its own spool, and no summary row besides them", async () => {
    const [a, b, c] = [newSpool(), newSpool(), newSpool()];
    const mark = lastId();
    expect((await batch([c.code, a.code, b.code])).ok).toBe(true);
    const rows = rowsSince(mark);
    expect(rows.map((r) => [r.entityId, r.summary])).toEqual([
      [c.id, `spool_dry_batch ${c.code}`],
      [a.id, `spool_dry_batch ${a.code}`],
      [b.id, `spool_dry_batch ${b.code}`],
    ]);
    for (const r of rows) expect(r).toMatchObject({ entity: "spool", action: "call", source: "mcp", actor: "agent-a" });
  });

  it("50 spools are 50 rows: no code is cut off the log", async () => {
    const codes = Array.from({ length: 50 }, () => newSpool().code);
    const mark = lastId();
    expect((await batch(codes)).ok).toBe(true);
    expect(rowsSince(mark).map((r) => r.summary)).toEqual(codes.map((code) => `spool_dry_batch ${code}`));
  });

  it("the agent reads the rows in audit_list without the database id of the spool", async () => {
    const s = newSpool();
    expect((await batch([s.code])).ok).toBe(true);
    const r = await execute(getCapability("audit_list")!, { limit: 1 }, ctx);
    expect(r).toMatchObject({ ok: true, value: { items: [{ entity: "spool", entityId: null, summary: `spool_dry_batch ${s.code}` }] } });
  });

  it("a replay of a client_ref adds no row", async () => {
    const [a, b] = [newSpool(), newSpool()];
    const mark = lastId();
    expect((await batch([a.code, b.code], { client_ref: "audit-dry-1" })).ok).toBe(true);
    expect(rowsSince(mark)).toHaveLength(2);
    expect((await batch([a.code, b.code], { client_ref: "audit-dry-1" })).ok).toBe(true);
    expect(rowsSince(mark)).toHaveLength(2);
  });

  it("a refused batch adds no row: an unknown code, and a later spool that already has a later event", async () => {
    const [a, b] = [newSpool(), newSpool()];
    expect((await batch([b.code], { at: "2026-04-10" })).ok).toBe(true);
    const mark = lastId();
    expect((await batch([a.code, "FC-9999"])).ok).toBe(false);
    // the first spool is written before the second one refuses: the whole transaction goes
    expect((await batch([a.code, b.code], { at: "2026-04-01" })).ok).toBe(false);
    expect(rowsSince(mark)).toHaveLength(0);
    expect(eventsOf([a.id])).toHaveLength(0);
  });

  it("the rows are in the transaction of the events: a row that cannot be written undoes the drying and the rows before it", async () => {
    const [a, b] = [newSpool(), newSpool()];
    const mark = lastId();
    getDb().run(
      sql.raw(
        `CREATE TEMP TRIGGER refuse_second_row BEFORE INSERT ON audit_events WHEN NEW.summary = 'spool_dry_batch ${b.code}' ` +
          "BEGIN SELECT RAISE(ABORT, 'refused'); END",
      ),
    );
    try {
      expect((await batch([a.code, b.code])).ok).toBe(false);
    } finally {
      getDb().run(sql.raw("DROP TRIGGER refuse_second_row"));
    }
    expect(rowsSince(mark)).toHaveLength(0);
    expect(eventsOf([a.id, b.id])).toHaveLength(0);
  });
});

describe("every exposed writer leaves at least one row, labelled mcp, with the token's name", () => {
  const run = async (name: string, input: unknown) => {
    const before = lastId();
    const r = await execute(getCapability(name)!, input, ctx);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const rows = rowsSince(before);
    expect(rows.length, name).toBeGreaterThanOrEqual(1);
    for (const row of rows) expect(row, name).toMatchObject({ source: "mcp", actor: "agent-a" });
    return r.ok ? r.value : null;
  };

  it("print_add and print_update", async () => {
    const s = newSpool();
    const added = (await run("print_add", { name: "Clip", at: "2026-01-02", lines: [{ spool_code: s.code, used_g: 3 }] })) as {
      id: number;
    };
    await run("print_update", { print_id: added.id, name: "Clip 2", note: null, failed: false });
  });

  it("spool_event_add", async () => {
    const s = newSpool();
    await run("spool_event_add", { spool_code: s.code, type: "note", note: "checked" });
  });

  it("profile_update", async () => {
    await run("profile_update", { profile_id: newProfile(), color_name: "Red" });
  });

  it("spool_update", async () => {
    const s = newSpool();
    await run("spool_update", { spool_code: s.code, location: "Shelf A" });
  });

  it("spool_dry_batch", async () => {
    const s = newSpool();
    await run("spool_dry_batch", { spool_codes: [s.code], dry_temp_c: 50, dry_hours: 4 });
  });

  it("the first seven of the list are covered by this block or the print and event blocks, the rest by mcp-remaining-writers.test.ts", () => {
    const here = ["print_add", "print_update", "profile_update", "spool_dry_batch", "spool_event_add", "spool_event_apply", "spool_update"];
    // the others are not named here: that file pins the complete list against the exposed one, and runs each of them with a token
    expect([...EXPOSED_WRITE_TOOLS].filter((n) => here.includes(n)).sort()).toEqual(here);
  });
});
