import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { desc, gt } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { audit } from "@/server/audit";
import { execute, getCapability } from "@/server/capabilities";
import { AUDIT_ENTITIES, auditEntityOf } from "@/server/capabilities/execute";
import { defineCapability, type CapabilityContext } from "@/server/capabilities/types";
import { DAILY_WRITE_TOOLS } from "@/server/mcp/protocol";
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
    for (const name of DAILY_WRITE_TOOLS) expect(AUDIT_ENTITIES as readonly string[]).toContain(auditEntityOf(name));
    expect(auditEntityOf("no_such")).toBe("system");
    expect(auditEntityOf("")).toBe("system");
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

  it("the seven of the list are all covered by this block or the print and event blocks", () => {
    expect([...DAILY_WRITE_TOOLS].sort()).toEqual([
      "print_add",
      "print_update",
      "profile_update",
      "spool_dry_batch",
      "spool_event_add",
      "spool_event_apply",
      "spool_update",
    ]);
  });
});
