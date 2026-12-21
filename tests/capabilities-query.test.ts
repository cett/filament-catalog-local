import { describe, expect, it } from "vitest";
import { execute, getCapability } from "@/server/capabilities";
import { toInputJsonSchema } from "@/server/capabilities/json-schema";
import { queryToInput, queryTypeOf, type QueryType } from "@/server/capabilities/query";
import { exposedTools } from "@/server/mcp/protocol";

// The typing of the query parameters of a GET read: each text becomes the type the INPUT JSON Schema names, with strict rules, and a
// bad value, a repeated parameter or an empty value of a number or a flag is refused instead of guessed. The cases of the last block
// are generated from the schema of every exposed GET read, so a read with a new shape of field cannot slip through unseen.

const q = (s: string) => new URLSearchParams(s);
const cap = (name: string) => getCapability(name)!;
/** A text of each handled type with the value the typing must give it. */
const GOOD: Record<Exclude<QueryType, "unsupported">, [string, unknown]> = {
  integer: ["12", 12],
  number: ["1.5", 1.5],
  boolean: ["true", true],
  string: ["x", "x"],
};

describe("the typed value of one parameter", () => {
  // spool_list: limit (integer), hide_demo (boolean), location (string), status (enum); profile_list: nozzle_min (number)
  const parse = (name: string, query: string) => queryToInput(cap(name), q(query));

  it("an integer is exactly an optional minus and digits, and a safe integer", () => {
    for (const [text, value] of [
      ["0", 0],
      ["-5", -5],
      ["42", 42],
      ["007", 7],
    ] as const)
      expect(parse("spool_list", `limit=${text}`), text).toEqual({ ok: true, input: { limit: value } });
    for (const bad of ["1e3", "1.5", "%201", "1%20", "", "+1", "0x10", "abc", "9007199254740993", "-", "1_000", "%EF%BC%91"])
      expect(parse("spool_list", `limit=${bad}`), JSON.stringify(bad)).toMatchObject({ ok: false, details: [{ path: "limit" }] });
  });

  it("a number is digits with an optional fraction, no exponent, no space, no empty text", () => {
    for (const [text, value] of [
      ["1.5", 1.5],
      ["-0.25", -0.25],
      ["3", 3],
      ["200", 200],
    ] as const)
      expect(parse("profile_list", `nozzle_min=${text}`), text).toEqual({ ok: true, input: { nozzle_min: value } });
    for (const bad of ["1e3", ".5", "5.", "1,5", "%201", "", "NaN", "Infinity", "-", "1.2.3"])
      expect(parse("profile_list", `nozzle_min=${bad}`), JSON.stringify(bad)).toMatchObject({
        ok: false,
        details: [{ path: "nozzle_min" }],
      });
  });

  it("a flag is the word true or the word false, nothing else, and an empty value is not false", () => {
    expect(parse("spool_list", "hide_demo=true")).toEqual({ ok: true, input: { hide_demo: true } });
    expect(parse("spool_list", "hide_demo=false")).toEqual({ ok: true, input: { hide_demo: false } });
    for (const bad of ["TRUE", "True", "1", "0", "yes", "on", "", "%20true"])
      expect(parse("spool_list", `hide_demo=${bad}`), JSON.stringify(bad)).toMatchObject({ ok: false, details: [{ path: "hide_demo" }] });
  });

  it("a text and an enum value stay text, and an empty text reaches the executor as an empty text", () => {
    expect(parse("spool_list", "location=Shelf%20A&status=open")).toEqual({ ok: true, input: { location: "Shelf A", status: "open" } });
    expect(parse("spool_list", "location=")).toEqual({ ok: true, input: { location: "" } });
  });

  it("a parameter given twice is refused, even with the same value, and the others are still checked", () => {
    expect(parse("spool_list", "limit=1&limit=2")).toEqual({ ok: false, details: [{ path: "limit", message: expect.any(String) }] });
    expect(parse("spool_list", "limit=1&limit=1")).toMatchObject({ ok: false });
    const both = parse("spool_list", "limit=1&limit=2&hide_demo=maybe");
    expect(both).toMatchObject({ ok: false });
    expect(both.ok ? [] : both.details.map((d) => d.path).sort()).toEqual(["hide_demo", "limit"]);
  });

  it("no parameters is an empty input", () => {
    expect(parse("spool_list", "")).toEqual({ ok: true, input: {} });
  });
});

describe("what the typing leaves to the executor", () => {
  const run = async (name: string, query: string) => {
    const typedInput = queryToInput(cap(name), q(query));
    if (!typedInput.ok) return { typing: typedInput };
    return { result: await execute(cap(name), typedInput.input, { source: "rest", actor: "agent-a", tokenId: 0 }) };
  };

  it("an unknown parameter is passed on as text and refused by the strict input, a token in the query included", async () => {
    // Function level only: a name that reaches queryToInput is refused. What a running server does with a
    // `__proto__` key before the handler is the framework's business and is not asserted here.
    for (const name of ["access_token", "token", "api_key", "authorization", "nope", "constructor", "__proto__", "toString"]) {
      const r = await run("spool_list", `${name}=x`);
      expect(r.result, name).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
  });

  it("a typed value that is out of range or not in the enum is the executor's refusal, with the field named", async () => {
    const range = await run("spool_list", "limit=0");
    expect(range.result).toMatchObject({ ok: false, error: { code: "invalid_input", details: [{ path: "limit" }] } });
    const notEnum = await run("spool_list", "status=nonsense");
    expect(notEnum.result).toMatchObject({ ok: false, error: { code: "invalid_input", details: [{ path: "status" }] } });
  });

  it("a good query runs", async () => {
    const r = await run("spool_list", "limit=5&hide_demo=false");
    expect(r.result).toMatchObject({ ok: true });
  });
});

describe("generated from the schema of every exposed GET read", () => {
  const reads = exposedTools().filter((c) => c.method === "GET");

  it("there are reads, and every field of every one has a type the typing handles", () => {
    expect(reads.length).toBeGreaterThanOrEqual(10);
    for (const c of reads) {
      const props = (toInputJsonSchema(c.input).properties ?? {}) as Record<string, Record<string, unknown>>;
      for (const [key, prop] of Object.entries(props)) expect(queryTypeOf(prop), `${c.name}.${key}`).not.toBe("unsupported");
    }
  });

  it("each field takes a value of its type and refuses a value that is not one, with its own name in the details", () => {
    let numeric = 0;
    let flags = 0;
    for (const c of reads) {
      const props = (toInputJsonSchema(c.input).properties ?? {}) as Record<string, Record<string, unknown>>;
      for (const [key, prop] of Object.entries(props)) {
        const type = queryTypeOf(prop);
        const good = GOOD[type as keyof typeof GOOD];
        expect(queryToInput(c, q(`${key}=${good[0]}`)), `${c.name}.${key}`).toEqual({ ok: true, input: { [key]: good[1] } });
        if (type === "string") continue;
        if (type === "boolean") flags++;
        else numeric++;
        const bad = type === "boolean" ? "yes" : "12abc";
        for (const text of [bad, ""]) {
          const r = queryToInput(c, q(`${key}=${text}`));
          expect(r, `${c.name}.${key}=${JSON.stringify(text)}`).toMatchObject({ ok: false, details: [{ path: key }] });
        }
        expect(queryToInput(c, q(`${key}=${good[0]}&${key}=${good[0]}`))).toMatchObject({ ok: false, details: [{ path: key }] });
      }
    }
    // not vacuous: the reads have numbers and flags among their fields
    expect(numeric).toBeGreaterThan(10);
    expect(flags).toBeGreaterThan(2);
  });
});
