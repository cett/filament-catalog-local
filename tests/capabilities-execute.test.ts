import { z } from "zod";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { createApiToken } from "@/server/api-tokens/store";
import { describeCapabilities, execute, getCapability } from "@/server/capabilities";
import { defineCapability, type CapabilityContext } from "@/server/capabilities/types";
import { newSpool } from "./capabilities-helpers";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The shared executor: validation, the confirm gate, and the mapping of a thrown value to a stable code. Synthetic capabilities
// drive each branch; the last block runs real ones against the database.

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };

/** A capability whose run is a spy, so a test can see whether it was reached and with what. */
function probe(
  over: { kind?: "write" | "destructive"; run?: (input: { n: number; label?: string }, ctx: CapabilityContext) => unknown } = {},
) {
  const run = vi.fn(over.run ?? (() => ({ done: true })));
  const cap = defineCapability({
    name: "probe_run",
    description: "A probe capability for the executor tests.",
    kind: over.kind ?? "write",
    actions: [],
    input: z.object({ n: z.number(), label: z.string().optional() }),
    confirmText: () => "Deletes the probe rows.",
    run,
  });
  return { cap, run };
}

afterEach(() => vi.restoreAllMocks());

describe("the input is checked before anything runs", () => {
  it("a missing or mistyped field is invalid_input with the field path, and the domain function is not reached", async () => {
    const { cap, run } = probe();
    for (const bad of [{}, { n: "3" }, { n: 3, label: 5 }, null, undefined, "text", []]) {
      const r = await execute(cap, bad, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("invalid_input");
    }
    expect(run).not.toHaveBeenCalled();
    const r = await execute(cap, { n: "3" }, ctx);
    expect(!r.ok && r.error.details).toEqual([{ path: "n", message: expect.any(String) }]);
  });

  it("an unknown field is refused, not dropped (a misspelt field must not look like a success)", async () => {
    const { cap, run } = probe();
    const r = await execute(cap, { n: 1, lable: "x" }, ctx);
    expect(!r.ok && r.error.code).toBe("invalid_input");
    expect(run).not.toHaveBeenCalled();
  });

  it("a valid input reaches run with exactly the parsed fields and the context as given", async () => {
    const { cap, run } = probe();
    const r = await execute(cap, { n: 2, label: "x" }, ctx);
    expect(r).toEqual({ ok: true, value: { done: true } });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith({ n: 2, label: "x" }, ctx);
  });

  it("a read-style call with no input at all is checked as an empty object", async () => {
    const cap = defineCapability({
      name: "probe_read",
      description: "A read probe for the executor tests.",
      kind: "read",
      actions: [],
      input: z.object({}),
      run: () => 7,
    });
    expect(await execute(cap, undefined, ctx)).toEqual({ ok: true, value: 7 });
  });
});

describe("the JSON Schema is advisory: the full rules run on every call", () => {
  it("a call that fits the JSON Schema but breaks a refinement is refused (the schema cannot express the refinement)", async () => {
    const run = vi.fn(() => "done");
    const cap = defineCapability({
      name: "probe_even",
      description: "A probe with a rule JSON Schema cannot say.",
      kind: "write",
      actions: [],
      input: z.object({ n: z.number().refine((v) => v % 2 === 0, "must be even") }),
      run,
    });
    // the converted schema says only "a number": an odd one fits it
    const advertised = describeCapabilities([cap], "1.0").capabilities[0].input_schema.properties as Record<string, { type: string }>;
    expect(advertised.n.type).toBe("number");
    const odd = await execute(cap, { n: 3 }, ctx);
    expect(!odd.ok && odd.error.code).toBe("invalid_input");
    expect(!odd.ok && odd.error.details).toEqual([{ path: "n", message: "must be even" }]);
    expect(run).not.toHaveBeenCalled();
    expect((await execute(cap, { n: 4 }, ctx)).ok).toBe(true);
  });
});

describe("the confirm gate of a destructive capability", () => {
  it("is refused without confirm, and with confirm false: confirm_required, the text says what it would remove, nothing ran", async () => {
    const { cap, run } = probe({ kind: "destructive" });
    for (const input of [{ n: 1 }, { n: 1, confirm: false }]) {
      const r = await execute(cap, input, ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.code).toBe("confirm_required");
        expect(r.error.message).toContain("Deletes the probe rows.");
        expect(r.error.message).toContain("confirm: true");
      }
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("runs with confirm true, and the confirm flag is not passed on to the domain call", async () => {
    const { cap, run } = probe({ kind: "destructive" });
    const r = await execute(cap, { n: 1, confirm: true }, ctx);
    expect(r.ok).toBe(true);
    expect(run).toHaveBeenCalledWith({ n: 1 }, ctx);
  });

  it("a confirm that is not a boolean is an invalid input, not a confirmation", async () => {
    const { cap, run } = probe({ kind: "destructive" });
    const r = await execute(cap, { n: 1, confirm: "true" }, ctx);
    expect(!r.ok && r.error.code).toBe("invalid_input");
    expect(run).not.toHaveBeenCalled();
  });

  it("a write capability does not ask for confirm, and does not accept the field either", async () => {
    const { cap } = probe();
    expect(await execute(cap, { n: 1 }, ctx)).toEqual({ ok: true, value: { done: true } });
    const r = await execute(cap, { n: 1, confirm: true }, ctx);
    expect(!r.ok && r.error.code).toBe("invalid_input");
  });
});

describe("what run throws becomes a code", () => {
  it("an AppError is answered with the code of its key, an English message and the key as detail", async () => {
    const { cap } = probe({
      run: () => {
        throw new AppError("stock.error.spoolNotFound");
      },
    });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(r).toEqual({
      ok: false,
      error: { code: "not_found", message: "Spool not found", details: { key: "stock.error.spoolNotFound" } },
    });
  });

  it("the message is English whatever language the app is set to, with the parameters filled in", async () => {
    const { cap } = probe({
      run: () => {
        throw new AppError("validation.min", { field: "x", min: 3 });
      },
    });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(!r.ok && r.error.message).toMatch(/3/);
  });

  it("an asynchronous throw is mapped the same way", async () => {
    const { cap } = probe({ run: async () => Promise.reject(new AppError("stock.error.planChanged")) });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(!r.ok && r.error.code).toBe("preview_stale");
  });

  it("a ZodError from the domain is invalid_input with its field messages", async () => {
    const { cap } = probe({
      run: () => {
        throw new z.ZodError([{ code: "custom", message: appMsg("validation.needUsed"), path: ["usedG"], input: null }]);
      },
    });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(!r.ok && r.error.code).toBe("invalid_input");
    expect(!r.ok && r.error.details).toEqual([{ path: "usedG", message: expect.stringMatching(/\w+/) }]);
  });

  it("anything else is internal: a fixed message that does not carry the cause, and the cause is logged", async () => {
    const out = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { cap } = probe({
      run: () => {
        throw new Error("SQLITE_CORRUPT secret detail");
      },
    });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(r).toEqual({ ok: false, error: { code: "internal", message: "The server could not carry out the call." } });
    expect(JSON.stringify(r)).not.toContain("SQLITE");
    expect(out).toHaveBeenCalledTimes(1);
    expect(String(out.mock.calls[0][0])).toContain("capability.internal");
  });

  it("an AppError whose key has no row in the table is internal, not a guessed code", async () => {
    const { cap } = probe({
      run: () => {
        throw new AppError("no.such.key");
      },
    });
    const r = await execute(cap, { n: 1 }, ctx);
    expect(!r.ok && r.error.code).toBe("internal");
  });
});

describe("against the real registry and database", () => {
  const pid = createProfile(profile({ sku: "EXEC-1" }));
  const spoolCode = () => newSpool({}, pid).code;
  const spoolRows = (code: string) =>
    getDb()
      .select()
      .from(schema.spools)
      .all()
      .filter((s) => s.code === code);

  it("spool_delete without confirm leaves the spool, with confirm removes it", async () => {
    const code = spoolCode();
    const cap = getCapability("spool_delete")!;
    const refused = await execute(cap, { spool_code: code }, ctx);
    expect(!refused.ok && refused.error.code).toBe("confirm_required");
    expect(!refused.ok && refused.error.message).toContain(code);
    expect(spoolRows(code)).toHaveLength(1);
    expect((await execute(cap, { spool_code: code, confirm: true }, ctx)).ok).toBe(true);
    expect(spoolRows(code)).toHaveLength(0);
  });

  it("an unknown spool code is not_found and a malformed input is invalid_input, with nothing written", async () => {
    const before = getDb().select().from(schema.spools).all().length;
    const missing = await execute(getCapability("spool_delete")!, { spool_code: "FC-9999", confirm: true }, ctx);
    expect(!missing.ok && missing.error.code).toBe("not_found");
    const bad = await execute(getCapability("spool_add")!, { profile_id: pid, initial_weight_g: "heavy" }, ctx);
    expect(!bad.ok && bad.error.code).toBe("invalid_input");
    const range = await execute(getCapability("spool_add")!, { profile_id: pid, initial_weight_g: -5 }, ctx);
    expect(!range.ok && range.error.code).toBe("invalid_input");
    expect(getDb().select().from(schema.spools).all().length).toBe(before);
  });

  it("an unknown profile on spool_add is a refusal with a code, never an internal fault", async () => {
    const r = await execute(getCapability("spool_add")!, { profile_id: 987654 }, ctx);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe("not_found");
  });
});

describe("client_ref: an idempotent write per access token", () => {
  // The write leaves one audit row each time it really runs, so "it ran" and "it wrote" are the same visible fact.
  const marks = () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entity, "exec-ref-test")).all();
  function refProbe(run?: (input: { n: number }) => unknown) {
    const spy = vi.fn(
      run ??
        ((input: { n: number }) => {
          getDb()
            .insert(schema.auditEvents)
            .values({ entity: "exec-ref-test", action: "x", summary: `n=${input.n}`, source: "mcp", actor: "agent-a" })
            .run();
          return { n: input.n, rows: marks().length };
        }),
    );
    const cap = defineCapability({
      name: "ref_probe",
      description: "A probe capability that takes a client_ref.",
      kind: "write",
      actions: [],
      clientRef: true,
      input: z.object({ n: z.number() }),
      run: spy,
    });
    return { cap, spy };
  }
  const tokens = { a: createApiToken("agent-a").id, b: createApiToken("agent-b").id };
  const as = (tokenId: number): CapabilityContext => ({ source: "mcp", actor: "agent-a", tokenId });

  it("a repeated reference gives the stored answer, runs nothing and writes no audit row", async () => {
    const { cap, spy } = refProbe();
    const first = await execute(cap, { n: 1, client_ref: "r-1" }, as(tokens.a));
    const rows = marks().length;
    const again = await execute(cap, { n: 1, client_ref: "r-1" }, as(tokens.a));
    expect(first.ok && again.ok).toBe(true);
    expect(again).toEqual(first);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(marks().length).toBe(rows);
  });

  it("the domain call gets the input without client_ref and confirm", async () => {
    const { cap, spy } = refProbe();
    await execute(cap, { n: 2, client_ref: "r-shape" }, as(tokens.a));
    expect(spy.mock.calls[0]?.[0]).toEqual({ n: 2 });
  });

  it("the same reference with another input is client_ref_conflict and writes nothing", async () => {
    const { cap, spy } = refProbe();
    await execute(cap, { n: 3, client_ref: "r-conflict" }, as(tokens.a));
    const rows = marks().length;
    const r = await execute(cap, { n: 4, client_ref: "r-conflict" }, as(tokens.a));
    expect(!r.ok && r.error.code).toBe("client_ref_conflict");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(marks().length).toBe(rows);
  });

  it("the same reference and input on another capability is client_ref_conflict", async () => {
    const one = refProbe();
    const two = refProbe();
    const other = defineCapability({ ...two.cap, name: "ref_probe_other", input: z.object({ n: z.number() }), run: two.spy });
    await execute(one.cap, { n: 10, client_ref: "r-cap" }, as(tokens.a));
    const r = await execute(other, { n: 10, client_ref: "r-cap" }, as(tokens.a));
    expect(!r.ok && r.error.code).toBe("client_ref_conflict");
    expect(two.spy).not.toHaveBeenCalled();
  });

  it("two tokens do not share a reference", async () => {
    const { cap, spy } = refProbe();
    await execute(cap, { n: 5, client_ref: "r-shared" }, as(tokens.a));
    const r = await execute(cap, { n: 5, client_ref: "r-shared" }, as(tokens.b));
    expect(r.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("a call without a reference runs every time", async () => {
    const { cap, spy } = refProbe();
    await execute(cap, { n: 6 }, as(tokens.a));
    await execute(cap, { n: 6 }, as(tokens.a));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("a call with no token (the interface) is refused when it carries a reference, and nothing runs", async () => {
    const { cap, spy } = refProbe();
    for (const noToken of [ctx, { ...ctx, tokenId: null }]) {
      const r = await execute(cap, { n: 7, client_ref: "r-ui" }, noToken);
      expect(!r.ok && r.error.code).toBe("invalid_input");
      expect(!r.ok && r.error.message).toContain("access token");
    }
    expect(spy).not.toHaveBeenCalled();
    // and the same call without a reference still works for it
    expect((await execute(cap, { n: 7 }, ctx)).ok).toBe(true);
  });

  it("a write that fails leaves no reference behind: the same call can be repeated", async () => {
    let fail = true;
    const { cap, spy } = refProbe((input) => {
      if (fail) throw new AppError("stock.error.spoolNotFound");
      return { n: input.n };
    });
    const bad = await execute(cap, { n: 8, client_ref: "r-fail" }, as(tokens.a));
    expect(bad.ok).toBe(false);
    fail = false;
    const good = await execute(cap, { n: 8, client_ref: "r-fail" }, as(tokens.a));
    expect(good).toEqual({ ok: true, value: { n: 8 } });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("an asynchronous write is an internal fault, not a stored promise", async () => {
    const { cap } = refProbe(async (input) => ({ n: input.n }));
    const r = await execute(cap, { n: 9, client_ref: "r-async" }, as(tokens.a));
    expect(!r.ok && r.error.code).toBe("internal");
  });
});
