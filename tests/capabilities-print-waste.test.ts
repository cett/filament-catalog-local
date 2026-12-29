import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { queryToInput } from "@/server/capabilities/query";
import { setSetting } from "@/server/settings";
import { newSpool } from "./capabilities-helpers";

// Waste grams and failure reason through the capabilities (MCP and REST run these entries): the write calls pass them to the
// same rules as the forms, the reads give them back, and a preview and its apply agree on them.

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const call = (name: string, input: unknown) => execute(getCapability(name)!, input, ctx);
const ok = async (name: string, input: unknown) => {
  const r = await call(name, input);
  expect(r).toMatchObject({ ok: true });
  return (r as { ok: true; value: unknown }).value as Record<string, unknown>;
};
const code = async (name: string, input: unknown) => {
  const r = await call(name, input);
  expect(r).toMatchObject({ ok: false });
  return (r as { ok: false; error: { code: string } }).error.code;
};

const row = (id: number) => getDb().select().from(schema.prints).where(eq(schema.prints.id, id)).get()!;
const facts = (id: number) => ({ wasteG: row(id).wasteG, failReason: row(id).failReason });
const counts = () => [getDb().select().from(schema.prints).all().length, getDb().select().from(schema.spoolEvents).all().length];

async function add(over: Record<string, unknown> = {}) {
  const spool = newSpool();
  const added = await ok("print_add", {
    name: "Part",
    at: "2026-08-01",
    lines: [{ spool_code: spool.code, used_g: 40 }],
    ...over,
  });
  return { id: added.id as number, spool };
}

describe("print_add and print_update", () => {
  it("store what they are given, and refuse what does not fit without writing", async () => {
    expect(facts((await add({ waste_g: 5 })).id)).toEqual({ wasteG: 5, failReason: null });
    expect(facts((await add({ failed: true, fail_reason: "clog" })).id)).toEqual({ wasteG: null, failReason: "clog" });

    const spool = newSpool();
    const input = { name: "Part", at: "2026-08-01", lines: [{ spool_code: spool.code, used_g: 40 }] };
    const before = counts();
    expect(await code("print_add", { ...input, waste_g: 41 })).toBe("rule_violation");
    expect(await code("print_add", { ...input, waste_g: -1 })).toBe("invalid_input");
    expect(await code("print_add", { ...input, waste_g: 1, failed: true })).toBe("invalid_input");
    expect(await code("print_add", { ...input, fail_reason: "clog" })).toBe("invalid_input");
    expect(await code("print_add", { ...input, fail_reason: "gremlins", failed: true })).toBe("invalid_input");
    expect(counts()).toEqual(before);
  });

  it("print_update keeps what it is not given and clears on null", async () => {
    const { id } = await add({ waste_g: 5 });
    const base = { print_id: id, name: "Part", note: null, failed: false };
    await ok("print_update", base);
    expect(facts(id)).toEqual({ wasteG: 5, failReason: null });
    await ok("print_update", { ...base, waste_g: null });
    expect(facts(id)).toEqual({ wasteG: null, failReason: null });
    await ok("print_update", { ...base, failed: true, fail_reason: "stopped" });
    await ok("print_update", { ...base, failed: true });
    expect(facts(id)).toEqual({ wasteG: null, failReason: "stopped" });
    await ok("print_update", base);
    expect(facts(id)).toEqual({ wasteG: null, failReason: null });
  });

  it("print_get and print_list give the stored values", async () => {
    const { id, spool } = await add({ waste_g: 5 });
    expect(await ok("print_get", { print_id: id })).toMatchObject({ wasteG: 5, failReason: null });
    const list = await ok("print_list", { spool_code: spool.code });
    expect(list.items).toEqual([expect.objectContaining({ id, wasteG: 5, failReason: null })]);
  });
});

describe("the spool event calls", () => {
  const event = (over: Record<string, unknown>) => ({ type: "print_use", at: "2026-08-01", used_g: 40, note: "Part", ...over });
  const printsOfSpool = (spoolId: number) =>
    getDb()
      .select()
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, spoolId))
      .orderBy(schema.spoolEvents.id)
      .all()
      .map((e) => facts(e.printId!));

  it("spool_event_add stores them on the print it creates", async () => {
    const spool = newSpool();
    await ok("spool_event_add", { spool_code: spool.code, ...event({ print_waste_g: 3 }) });
    await ok("spool_event_add", { spool_code: spool.code, ...event({ print_failed: true, print_fail_reason: "design" }) });
    expect(printsOfSpool(spool.id)).toEqual([
      { wasteG: 3, failReason: null },
      { wasteG: null, failReason: "design" },
    ]);
  });

  it("a preview read from a query string is applied with the same input, and refused with another figure", async () => {
    const spool = newSpool();
    await ok("spool_event_add", { spool_code: spool.code, ...event({ at: "2026-08-10" }) });
    const change = { spool_code: spool.code, change: "add", ...event({ print_waste_g: 7.5 }) };
    const query = new URLSearchParams(Object.entries(change).map(([k, v]) => [k, String(v)]));
    const typed = queryToInput(getCapability("spool_event_preview")!, query);
    expect(typed).toEqual({ ok: true, input: change });
    const plan = await ok("spool_event_preview", (typed as { input: unknown }).input);
    const fingerprint = plan.fingerprint;

    expect(await code("spool_event_apply", { ...change, print_waste_g: 8, fingerprint })).toBe("preview_stale");
    await ok("spool_event_apply", { ...change, fingerprint });
    expect(printsOfSpool(spool.id).map((f) => f.wasteG)).toEqual([null, 7.5]);
  });
});
