import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { queryToInput } from "@/server/capabilities/query";
import { setSetting } from "@/server/settings";
import { newSpool } from "./capabilities-helpers";

// The project through the capabilities (MCP and REST run these entries): the write calls pass it to the same rules as the
// forms, the reads give it back, the bulk set is all or nothing, and the cost lines follow the page's filters.

beforeAll(() => setSetting("language", "en"));
beforeEach(() => {
  getDb().delete(schema.spoolEvents).run();
  getDb().delete(schema.prints).run();
});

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

const project = (id: number) => getDb().select().from(schema.prints).where(eq(schema.prints.id, id)).get()!.project;

async function add(over: Record<string, unknown> = {}) {
  const spool = newSpool();
  const added = await ok("print_add", { name: "Part", at: "2026-08-01", lines: [{ spool_code: spool.code, used_g: 40 }], ...over });
  return { id: added.id as number, spool };
}

const base = (print_id: number) => ({ print_id, name: "Part", note: null, failed: false });
const event = (over: Record<string, unknown> = {}) => ({ type: "print_use", at: "2026-08-01", used_g: 5, note: "Part", ...over });
const items = async (name: string, input: unknown) => {
  const value = await ok(name, input);
  return (name === "costs_projects" ? (value.projects as { items: unknown[] }).items : value.items) as Record<string, unknown>[];
};

describe("print_add, print_update and the reads", () => {
  it("stores the project and gives it back", async () => {
    const { id } = await add({ project: "  Dollhouse " });
    expect(await ok("print_get", { print_id: id })).toMatchObject({ project: "Dollhouse" });
    expect(await items("print_list", {})).toMatchObject([{ id, project: "Dollhouse" }]);
    expect(await items("print_list", { project: "DOLLHOUSE" })).toHaveLength(1);
    expect(await items("print_list", { project: "Doll" })).toHaveLength(0);
  });

  it("print_update keeps the project when left out, clears it on null or blank, and refuses 201 characters", async () => {
    const { id } = await add({ project: "Dollhouse" });
    await ok("print_update", base(id));
    expect(project(id)).toBe("Dollhouse");
    await ok("print_update", { ...base(id), project: null });
    expect(project(id)).toBeNull();
    await ok("print_update", { ...base(id), project: "p".repeat(200) });
    expect(project(id)).toBe("p".repeat(200));
    expect(await code("print_update", { ...base(id), project: "p".repeat(201) })).toBe("invalid_input");
    expect(project(id)).toBe("p".repeat(200));
    await ok("print_update", { ...base(id), project: "  " });
    expect(project(id)).toBeNull();
  });
});

describe("spool events", () => {
  it("spool_event_add takes print_project for the new print", async () => {
    const spool = newSpool();
    await ok("spool_event_add", { spool_code: spool.code, ...event({ print_project: "Garage" }) });
    expect((await items("print_list", {})).map((p) => p.project)).toEqual(["Garage"]);
  });

  it("a preview applies with the same project and is stale with another, also from a query string", async () => {
    const spool = newSpool();
    await ok("spool_event_add", { spool_code: spool.code, ...event({ at: "2026-08-10" }) });
    const change = { spool_code: spool.code, change: "add", ...event({ print_project: "Garage" }) };
    // REST reads the preview as a GET: the query string goes through the same conversion as there
    const query = new URLSearchParams(Object.entries(change).map(([k, v]) => [k, String(v)]));
    const typed = queryToInput(getCapability("spool_event_preview")!, query);
    expect(typed).toEqual({ ok: true, input: change });
    const plan = await ok("spool_event_preview", (typed as { input: unknown }).input);
    const fingerprint = plan.fingerprint as string;
    expect(await code("spool_event_apply", { ...change, print_project: "Attic", fingerprint })).toBe("preview_stale");
    await ok("spool_event_apply", { ...change, fingerprint });
    expect((await items("print_list", { project: "garage" })).length).toBe(1);
  });
});

describe("the preview of a change that creates a print", () => {
  const preview = async (over: Record<string, unknown>, spool_code: string) =>
    (await ok("spool_event_preview", { spool_code, change: "add", ...event(over) })).print;

  it("gives the new print's facts as they will be stored", async () => {
    const spool = newSpool();
    await ok("spool_event_add", { spool_code: spool.code, ...event({ at: "2026-08-10" }) });
    expect(await preview({ print_project: " Garage ", print_waste_g: 2 }, spool.code)).toEqual({
      failed: false,
      wasteG: 2,
      failReason: null,
      project: "Garage",
    });
    expect(await preview({ print_failed: true, print_fail_reason: "clog" }, spool.code)).toEqual({
      failed: true,
      wasteG: null,
      failReason: "clog",
      project: null,
    });
  });

  it("is null for the edit and the delete of an existing print", async () => {
    const { spool } = await add({ project: "Garage" });
    const stored = getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.type, "print_use")).get()!;
    const of = async (change: Record<string, unknown>) =>
      (await ok("spool_event_preview", { spool_code: spool.code, event_id: stored.id, ...change })).print;
    expect(await of({ change: "edit", ...event({ used_g: 7 }) })).toBeNull();
    expect(await of({ change: "delete" })).toBeNull();
  });
});

describe("print_set_project", () => {
  const two = async () => [(await add()).id, (await add({ project: "Old" })).id] as const;

  it("sets, repeats and clears", async () => {
    const [a, b] = await two();
    await ok("print_set_project", { print_ids: [a, b, a], project: "Garage" });
    await ok("print_set_project", { print_ids: [a, b], project: "Garage" });
    expect([project(a), project(b)]).toEqual(["Garage", "Garage"]);
    await ok("print_set_project", { print_ids: [a], project: null });
    expect([project(a), project(b)]).toEqual([null, "Garage"]);
    const row = getDb().select().from(schema.auditEvents).all().at(-1)!;
    expect(row).toMatchObject({ action: "print-project", source: "mcp", actor: "agent-a" });
  });

  it("writes nothing for an unknown id, a blank text, a missing project, 0 or 201 ids, or a too long text", async () => {
    const [a, b] = await two();
    const many = Array.from({ length: 201 }, () => a);
    expect(await code("print_set_project", { print_ids: [a, 987654, b], project: "Garage" })).toBe("not_found");
    for (const input of [
      { print_ids: [a, b], project: "  " },
      { print_ids: [a, b] },
      { print_ids: [], project: "Garage" },
      { print_ids: many, project: "Garage" },
      { print_ids: [a, b], project: "p".repeat(201) },
    ])
      expect(await code("print_set_project", input)).toBe("invalid_input");
    expect([project(a), project(b)]).toEqual([null, "Old"]);
    // 200 ids are accepted, duplicates counted once
    await ok("print_set_project", { print_ids: many.slice(1), project: "Garage" });
    expect(project(a)).toBe("Garage");
  });
});

describe("costs_projects", () => {
  it("gives the lines of the page's filters, paged over all groups", async () => {
    await add({ project: "Garage", at: "2026-08-01" });
    await add({ name: "Vase", at: "2026-07-01" });
    await add({ name: "Lid", failed: true, at: "2026-06-01" });
    const window = { from: "2026-01-01", to: "2026-12-31" };
    const all = await ok("costs_projects", window);
    expect(all.projects).toMatchObject({ total: 3, has_more: false });
    const second = (await ok("costs_projects", { ...window, limit: 1, offset: 1 })).projects as { has_more: boolean; items: unknown[] };
    expect(second.items).toHaveLength(1);
    expect(second.has_more).toBe(true);
    expect(second.items[0]).toEqual((all.projects as { items: unknown[] }).items[1]);
    const names = async (filter: Record<string, unknown>) =>
      (await items("costs_projects", { ...window, ...filter })).map((l) => l.name).sort();
    expect(await names({ outcome: "failed" })).toEqual(["Lid"]);
    expect(await names({ outcome: "ok" })).toEqual(["Garage", "Vase"]);
    expect(await names({ from: "2026-07-01" })).toEqual(["Garage", "Vase"]);
    for (const filter of [
      { material: "none" },
      { maker: "none" },
      { color: "none" },
      { profile_id: 987654 },
      { printer_profile_id: 987654 },
    ])
      expect(await names(filter)).toEqual([]);
    expect(await code("costs_projects", { from: "2026-02-01", to: "2026-01-01" })).toBe("invalid_input");
  });

  it("leaves costs_summary as it was", async () => {
    await add({ project: "Garage" });
    expect(Object.keys(await ok("costs_summary", {}))).not.toContain("projects");
  });
});
