import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { CLIENT_REF_TTL_HOURS, inputHashOf, runWithClientRef } from "@/server/api-tokens/client-refs";
import { createApiToken } from "@/server/api-tokens/store";

// The 24-hour life of a stored answer. The clock is injected (`now`), and the stored rows get an explicit created_at, so every boundary
// is exact and no test waits for real time. The boundary is checked on both sides.

const BASE = Date.parse("2026-12-21T08:00:00.000Z");
const HOUR = 3_600_000;
const SECOND = 1000;
const iso = (ms: number) => new Date(ms).toISOString();
const input = { name: "Bolt" };

let tokenA = 0;
let tokenB = 0;
beforeAll(() => {
  tokenA = createApiToken("agent-a").id;
  tokenB = createApiToken("agent-b").id;
});
beforeEach(() => {
  getSqlite().prepare("DELETE FROM api_client_refs").run();
});

const marks = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entity, "client-ref-ttl")).all().length;
const allRows = () => getDb().select().from(schema.apiClientRefs).all();
const labelOf = (clientRef: string) => {
  const row = allRows().find((r) => r.clientRef === clientRef);
  return row ? (JSON.parse(row.resultJson) as { label: string }).label : undefined;
};

/** A write that leaves one visible row, and returns its label. */
function write(label: string) {
  getDb()
    .insert(schema.auditEvents)
    .values({ entity: "client-ref-ttl", action: "x", summary: label, source: "mcp", actor: "agent-a" })
    .run();
  return { label };
}

/** A stored answer with its own created_at (not the database clock), as if it was stored at `createdMs`. */
function store(tokenId: number, clientRef: string, args: unknown, createdMs: number, label: string) {
  getDb()
    .insert(schema.apiClientRefs)
    .values({
      tokenId,
      clientRef,
      capability: "print_add",
      inputHash: inputHashOf("print_add", args),
      resultJson: JSON.stringify({ label }),
      createdAt: iso(createdMs),
    })
    .run();
}

/** The call, at the injected time `nowMs`; the write returns `label`. */
const call = (tokenId: number, clientRef: string, args: unknown, nowMs: number, label: string) =>
  runWithClientRef({ tokenId, clientRef, capability: "print_add", input: args, run: () => write(label), now: new Date(nowMs) }) as {
    label: string;
  };

describe("the 24 hours of a stored answer", () => {
  it("the time to live is 24 hours (the docs point at this constant, so a test records it)", () => {
    expect(CLIENT_REF_TTL_HOURS).toBe(24);
  });

  it("23h 59m 59s old: the stored answer comes back, and nothing is written", () => {
    store(tokenA, "t-1", input, BASE, "stored");
    const before = marks();
    const r = call(tokenA, "t-1", input, BASE + 24 * HOUR - SECOND, "new");
    expect(r.label).toBe("stored");
    expect(marks()).toBe(before);
    expect(allRows()).toHaveLength(1);
  });

  it("exactly 24h old is still the stored answer (the expiry is strictly older than the time to live)", () => {
    store(tokenA, "t-2", input, BASE, "stored");
    const before = marks();
    const r = call(tokenA, "t-2", input, BASE + 24 * HOUR, "new");
    expect(r.label).toBe("stored");
    expect(marks()).toBe(before);
    expect(allRows()).toHaveLength(1);
  });

  it("24h 1s old is a new write, and the new answer replaces the expired row", () => {
    store(tokenA, "t-3", input, BASE, "stored");
    const before = marks();
    const r = call(tokenA, "t-3", input, BASE + 24 * HOUR + SECOND, "new");
    expect(r.label).toBe("new");
    expect(marks()).toBe(before + 1);
    expect(allRows().filter((row) => row.clientRef === "t-3")).toHaveLength(1);
    expect(labelOf("t-3")).toBe("new");
  });

  it("an expired answer with another input is a new write, not a conflict", () => {
    store(tokenA, "t-4", { name: "Hinge" }, BASE - 25 * HOUR, "old");
    const r = call(tokenA, "t-4", input, BASE, "new");
    expect(r.label).toBe("new");
    expect(labelOf("t-4")).toBe("new");
  });
});

describe("the removal of expired rows", () => {
  it("removes the expired rows of every token and keeps the fresh ones", () => {
    store(tokenA, "old-a", input, BASE - 25 * HOUR, "x");
    store(tokenB, "old-b", input, BASE - 30 * HOUR, "x");
    store(tokenA, "fresh-a", input, BASE - 1 * HOUR, "x");
    store(tokenB, "fresh-b", input, BASE - 23 * HOUR, "x");
    call(tokenA, "new-x", { name: "other" }, BASE, "new");
    expect(
      allRows()
        .map((r) => r.clientRef)
        .sort(),
    ).toEqual(["fresh-a", "fresh-b", "new-x"]);
  });

  it("a failed write rolls the removal back: the expired rows are still there", () => {
    store(tokenA, "exp-f", input, BASE - 25 * HOUR, "x");
    expect(() =>
      runWithClientRef({
        tokenId: tokenA,
        clientRef: "fail-f",
        capability: "print_add",
        input: { name: "other" },
        run: () => {
          throw new Error("the write failed");
        },
        now: new Date(BASE),
      }),
    ).toThrow("the write failed");
    expect(allRows().map((r) => r.clientRef)).toEqual(["exp-f"]);
  });

  it("a later call that succeeds does remove them", () => {
    store(tokenA, "exp-s", input, BASE - 25 * HOUR, "x");
    call(tokenA, "ok-s", { name: "other" }, BASE, "new");
    expect(allRows().map((r) => r.clientRef)).toEqual(["ok-s"]);
  });
});
