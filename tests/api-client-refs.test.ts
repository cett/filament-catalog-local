import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createApiToken } from "@/server/api-tokens/store";
import { CLIENT_REF_MAX, inputHashOf, runWithClientRef } from "@/server/api-tokens/client-refs";
import { errorCodeOf } from "@/server/error-codes";

// The idempotency store of the agent's writes: the same reference with the same call gives the stored answer and does not run the write
// again; another input or another capability under the same reference is a conflict; two tokens do not share references; a write that
// fails leaves no reference behind. The write here is a counter in a settings-free table (the audit log), so "the write ran" is a row.

let tokenA = 0;
let tokenB = 0;
beforeAll(() => {
  tokenA = createApiToken("agent-a").id;
  tokenB = createApiToken("agent-b").id;
});

/** A write that leaves one visible row each time it runs, and returns its number. */
const marks = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entity, "client-ref-test")).all();
function writeOnce(label: string) {
  getDb()
    .insert(schema.auditEvents)
    .values({ entity: "client-ref-test", action: "x", summary: label, source: "mcp", actor: "agent-a" })
    .run();
  return { label, n: marks().length };
}
const call = (tokenId: number, clientRef: string, capability: string, input: unknown, run: () => unknown) =>
  runWithClientRef({ tokenId, clientRef, capability, input, run });
const keyOf = (fn: () => unknown): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};

describe("a repeated call with the same reference", () => {
  it("gives the stored answer and does not write again", () => {
    const first = call(tokenA, "r-1", "print_add", { name: "Bolt" }, () => writeOnce("first")) as { n: number };
    const before = marks().length;
    const again = call(tokenA, "r-1", "print_add", { name: "Bolt" }, () => writeOnce("second"));
    expect(again).toEqual(first);
    expect(marks().length).toBe(before);
  });

  it("is the same call whatever the order of the keys in the input", () => {
    call(tokenA, "r-order", "print_add", { name: "Bolt", note: "x" }, () => writeOnce("order"));
    const before = marks().length;
    call(tokenA, "r-order", "print_add", { note: "x", name: "Bolt" }, () => writeOnce("order again"));
    expect(marks().length).toBe(before);
  });

  it("is a conflict for another input, and for another capability, and writes nothing", () => {
    call(tokenA, "r-conflict", "print_add", { name: "Bolt" }, () => writeOnce("c1"));
    const before = marks().length;
    const other = keyOf(() => call(tokenA, "r-conflict", "print_add", { name: "Hinge" }, () => writeOnce("c2")));
    const otherCap = keyOf(() => call(tokenA, "r-conflict", "print_update", { name: "Bolt" }, () => writeOnce("c3")));
    expect(other).toBe("clientRef.error.conflict");
    expect(otherCap).toBe("clientRef.error.conflict");
    expect(errorCodeOf(new AppError(other))).toBe("client_ref_conflict");
    expect(marks().length).toBe(before);
  });
});

describe("the reference belongs to its token", () => {
  it("two tokens may use the same text: each writes once", () => {
    const a = call(tokenA, "shared", "print_add", { name: "Bolt" }, () => writeOnce("a"));
    const b = call(tokenB, "shared", "print_add", { name: "Bolt" }, () => writeOnce("b"));
    expect((a as { label: string }).label).toBe("a");
    expect((b as { label: string }).label).toBe("b");
    expect(getDb().select().from(schema.apiClientRefs).where(eq(schema.apiClientRefs.clientRef, "shared")).all()).toHaveLength(2);
  });
});

describe("a write that does not complete leaves no reference", () => {
  it("a refused write is not remembered: the same call can be repeated and then writes", () => {
    const before = marks().length;
    expect(
      keyOf(() =>
        call(tokenA, "r-fail", "print_add", { name: "Bolt" }, () => {
          writeOnce("half");
          throw new AppError("prints.error.noLines");
        }),
      ),
    ).toBe("prints.error.noLines");
    // the half-done write is rolled back with the reference
    expect(marks().length).toBe(before);
    expect(getDb().select().from(schema.apiClientRefs).where(eq(schema.apiClientRefs.clientRef, "r-fail")).all()).toEqual([]);
    call(tokenA, "r-fail", "print_add", { name: "Bolt" }, () => writeOnce("ok"));
    expect(marks().length).toBe(before + 1);
  });

  it("an asynchronous write is refused and nothing is stored", () => {
    const before = getDb().select().from(schema.apiClientRefs).all().length;
    expect(() => call(tokenA, "r-async", "print_add", {}, () => Promise.resolve(1))).toThrow(/asynchronous/);
    expect(getDb().select().from(schema.apiClientRefs).all().length).toBe(before);
  });
});

describe("the hash and the table", () => {
  it("the hash moves with the capability and the input, not with the key order or an undefined field", () => {
    expect(inputHashOf("a", { x: 1, y: 2 })).toBe(inputHashOf("a", { y: 2, x: 1 }));
    expect(inputHashOf("a", { x: 1, y: undefined })).toBe(inputHashOf("a", { x: 1 }));
    expect(inputHashOf("a", { x: 1 })).not.toBe(inputHashOf("b", { x: 1 }));
    expect(inputHashOf("a", { x: 1 })).not.toBe(inputHashOf("a", { x: 2 }));
    expect(inputHashOf("a", { x: [1, 2] })).not.toBe(inputHashOf("a", { x: [2, 1] }));
  });

  it("the table refuses an empty reference and one over the cap, and a token that does not exist", () => {
    const row = (clientRef: string, tokenId = tokenA) =>
      getDb().insert(schema.apiClientRefs).values({ tokenId, clientRef, capability: "c", inputHash: "h", resultJson: "null" }).run();
    expect(() => row("")).toThrow();
    expect(() => row("x".repeat(CLIENT_REF_MAX + 1))).toThrow();
    expect(() => row("x".repeat(CLIENT_REF_MAX))).not.toThrow();
    expect(() => row("no-token", 999999)).toThrow();
  });
});
