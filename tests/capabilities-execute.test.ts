import { z } from "zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { describeCapabilities, execute, getCapability } from "@/server/capabilities";
import { defineCapability, type CapabilityContext } from "@/server/capabilities/types";
import { newSpool } from "./capabilities-helpers";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The shared executor: validation, the confirm gate, and the mapping of a thrown value to a stable code. Synthetic capabilities
// drive each branch; the last block runs real ones against the database.

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a", clientRef: "ref-1" };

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
