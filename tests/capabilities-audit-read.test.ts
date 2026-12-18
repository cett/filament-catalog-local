import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, type CapabilityContext } from "@/server/capabilities";
import { auditReadCapabilities } from "@/server/capabilities/audit-read";
import { isFlatInput } from "@/server/capabilities/json-schema";

// The audit read: a page of the audit trail with the Data page's filters, the total, and has_more. The rows are seeded directly
// (three from the REST surface by agent-a, one from MCP by agent-b, one from the interface), so every count is exact. The read
// must leave the database as it found it, and a limit above the cap is refused, not clipped.

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const list = (input: unknown = {}) => execute(auditReadCapabilities[0], input, ctx);

async function okOf(input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await list(input);
  if (!r.ok) throw new Error(`audit_list refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}
async function codeOf(input: unknown): Promise<string> {
  const r = await list(input);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

type Item = { at: string; source: string; actor: string | null; entity: string; entityId: number | null; action: string; summary: string };
const itemsOf = (v: Record<string, unknown>) => v.items as Item[];

/** Every table of the database, as JSON: the state the read must leave alone. */
function dump(): string {
  const db = getDb();
  const names = db
    .all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`)
    .map((r) => r.name);
  return JSON.stringify(names.map((n) => [n, db.all(sql.raw(`select * from "${n}"`))]));
}

// The seeded rows, oldest first (the order they are inserted in is the order the list shows them reversed).
const SEED = [
  { entity: "print", entityId: 1, action: "create", summary: "seed one", at: "2020-01-01T10:00:00Z", source: "rest", actor: "agent-a" },
  { entity: "print", entityId: 2, action: "create", summary: "seed two", at: "2020-01-02T10:00:00Z", source: "rest", actor: "agent-a" },
  { entity: "spool", entityId: null, action: "update", summary: "seed three", at: "2020-01-03T10:00:00Z", source: "mcp", actor: "agent-b" },
  { entity: "spool", entityId: 7, action: "update", summary: "seed four", at: "2020-01-04T10:00:00Z", source: "rest", actor: "agent-a" },
  { entity: "profile", entityId: 3, action: "delete", summary: "seed five", at: "2020-01-05T10:00:00Z", source: "ui", actor: null },
] as const;

beforeAll(() => {
  getDb()
    .insert(schema.auditEvents)
    .values([...SEED])
    .run();
});

describe("audit_list is registered as a flat read", () => {
  it("a GET read with a flat input and no write", () => {
    const c = auditReadCapabilities[0];
    expect(c.name).toBe("audit_list");
    expect(c.kind).toBe("read");
    expect(c.method).toBe("GET");
    expect(isFlatInput(c.input)).toBe(true);
  });
});

describe("the page of the trail", () => {
  it("the default page is all five rows, newest first, with the total and no more rows", async () => {
    const v = await okOf();
    expect(v).toMatchObject({ total: 5, offset: 0, limit: 50, has_more: false });
    expect(itemsOf(v).map((i) => i.summary)).toEqual(["seed five", "seed four", "seed three", "seed two", "seed one"]);
  });

  it("a page of two, then the next, then the last one: has_more follows the total", async () => {
    const first = await okOf({ limit: 2 });
    expect(first).toMatchObject({ total: 5, has_more: true });
    expect(itemsOf(first).map((i) => i.summary)).toEqual(["seed five", "seed four"]);
    const second = await okOf({ limit: 2, offset: 2 });
    expect(second).toMatchObject({ total: 5, has_more: true });
    expect(itemsOf(second).map((i) => i.summary)).toEqual(["seed three", "seed two"]);
    const last = await okOf({ limit: 2, offset: 4 });
    expect(last).toMatchObject({ total: 5, has_more: false });
    expect(itemsOf(last).map((i) => i.summary)).toEqual(["seed one"]);
  });

  it("an offset past the end is an empty page, not an error", async () => {
    const v = await okOf({ offset: 50 });
    expect(v).toMatchObject({ total: 5, has_more: false });
    expect(itemsOf(v)).toEqual([]);
  });
});

describe("the filters are the Data page's filters", () => {
  it("a surface and a token name narrow the rows and the total together", async () => {
    expect(await okOf({ source: "rest" })).toMatchObject({ total: 3 });
    expect(itemsOf(await okOf({ source: "rest", limit: 1 }))[0].summary).toBe("seed four");
    expect(await okOf({ actor: "agent-b" })).toMatchObject({ total: 1, has_more: false });
    expect(itemsOf(await okOf({ source: "ui" }))[0]).toMatchObject({ source: "ui", actor: null });
    expect(await okOf({ source: "mcp", actor: "agent-a" })).toMatchObject({ total: 0 });
  });
});

describe("the row carries the columns the page shows, and nothing else", () => {
  it("the keys of an item are the page's columns; the row id is not one of them", async () => {
    const item = itemsOf(await okOf({ limit: 1 }))[0];
    expect(Object.keys(item).sort()).toEqual(["action", "actor", "at", "entity", "entityId", "source", "summary"]);
    expect(item).toEqual({
      at: "2020-01-05T10:00:00Z",
      source: "ui",
      actor: null,
      entity: "profile",
      entityId: 3,
      action: "delete",
      summary: "seed five",
    });
  });

  it("the value is plain JSON", async () => {
    const v = await okOf({ limit: 5 });
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });
});

describe("a bad input is refused, not clipped", () => {
  it("a limit above 200, below 1, a negative offset, an unknown surface, an empty token name", async () => {
    expect(await codeOf({ limit: 201 })).toBe("invalid_input");
    expect(await codeOf({ limit: 0 })).toBe("invalid_input");
    expect(await codeOf({ offset: -1 })).toBe("invalid_input");
    expect(await codeOf({ source: "cli" })).toBe("invalid_input");
    expect(await codeOf({ actor: "   " })).toBe("invalid_input");
    expect(await codeOf({ bogus: 1 })).toBe("invalid_input");
  });

  it("the cap itself is allowed: 200 is a valid limit", async () => {
    expect(await okOf({ limit: 200 })).toMatchObject({ limit: 200, total: 5 });
  });
});

describe("the read writes nothing", () => {
  it("the database is the same after every call, and no audit row is added", async () => {
    const before = dump();
    for (const input of [{}, { limit: 1, offset: 2 }, { source: "rest" }, { actor: "agent-b" }]) await list(input);
    expect(dump()).toBe(before);
  });
});
