// The logging helper: the production line (one JSON line, a fixed key order, a clock that is pinned here), the development line,
// the two levels and their console channels, the raw text, and errFields (the 300 character boundary, no stack, a thrown value that
// is not an Error). Nothing here touches the real console: every cell spies on it and asserts how often it was called.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ERR_LENGTH, errFields, errKind, log, type LogFields } from "@/lib/log";

const NOW = "2026-12-03T08:00:00.000Z";

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the production line", () => {
  it.each(["production", "test"])(
    "is one JSON line with the level, the event and the time first, then the fields, in NODE_ENV=%s",
    (env) => {
      vi.stubEnv("NODE_ENV", env);
      log.warn("import.unreadable", { a: 1, b: "text", c: true, d: null });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
      expect(warn.mock.calls[0]).toEqual([`{"level":"warn","event":"import.unreadable","ts":"${NOW}","a":1,"b":"text","c":true,"d":null}`]);
    },
  );

  it("keeps the key order level, event, ts and then the fields as given", () => {
    log.warn("x.y", { z: 1, a: 2 });
    expect(Object.keys(JSON.parse(String(warn.mock.calls[0][0])))).toEqual(["level", "event", "ts", "z", "a"]);
  });

  it("writes a line with no fields as just the three keys", () => {
    log.warn("x.y");
    expect(warn.mock.calls[0]).toEqual([`{"level":"warn","event":"x.y","ts":"${NOW}"}`]);
  });

  it("takes the time at the call, not at the import", () => {
    log.warn("first");
    vi.setSystemTime(new Date("2027-01-02T03:04:05.006Z"));
    log.warn("second");
    expect(JSON.parse(String(warn.mock.calls[0][0])).ts).toBe(NOW);
    expect(JSON.parse(String(warn.mock.calls[1][0])).ts).toBe("2027-01-02T03:04:05.006Z");
  });

  it("escapes what a field holds, so the line stays one line", () => {
    log.warn("x.y", { err: 'two\nlines and a "quote"' });
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line).err).toBe('two\nlines and a "quote"');
  });
});

describe("the levels and their channels", () => {
  it("warn goes to console.warn only", () => {
    log.warn("x.y");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(JSON.parse(String(warn.mock.calls[0][0])).level).toBe("warn");
  });

  it("error goes to console.error only", () => {
    log.error("x.y", { n: 2 });
    expect(error).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(error.mock.calls[0]).toEqual([`{"level":"error","event":"x.y","ts":"${NOW}","n":2}`]);
  });
});

describe("the fields the line owns", () => {
  it("cannot be overwritten, even through a cast: level, event and ts keep their values and place", () => {
    log.warn("real.event", { level: "error", event: "fake", ts: "never", kept: 1 } as unknown as LogFields);
    expect(warn.mock.calls[0]).toEqual([`{"level":"warn","event":"real.event","ts":"${NOW}","kept":1}`]);
  });

  it("are dropped from the development line too", () => {
    vi.stubEnv("NODE_ENV", "development");
    log.warn("real.event", { level: "error", kept: 1 } as unknown as LogFields);
    expect(warn.mock.calls[0]).toEqual(["[warn] real.event kept=1"]);
  });
});

describe("the development line", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it("is a readable line: [level] event key=value", () => {
    log.warn("import.unreadable", { a: 1, b: "text", c: false });
    expect(warn.mock.calls).toEqual([["[warn] import.unreadable a=1 b=text c=false"]]);
    expect(error).not.toHaveBeenCalled();
  });

  it("writes a null field as key=null, not as an empty value (and keeps false, 0 and the empty string apart)", () => {
    log.warn("x.y", { a: null, b: false, c: 0, d: "" });
    expect(warn.mock.calls).toEqual([["[warn] x.y a=null b=false c=0 d="]]);
  });

  it("has no time and no JSON, and no trailing space when there are no fields", () => {
    log.warn("x.y");
    expect(warn.mock.calls).toEqual([["[warn] x.y"]]);
  });

  it("uses console.error for the error level", () => {
    log.error("backup.failed", { err: "boom" });
    expect(error.mock.calls).toEqual([["[error] backup.failed err=boom"]]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("raw", () => {
  it("passes the text as given, as the only argument of one console.warn call, in any environment", () => {
    for (const env of ["production", "development", "test"]) {
      vi.stubEnv("NODE_ENV", env);
      warn.mockClear();
      log.raw("warn", '\n[i18n] text with {braces} and "quotes"\n');
      expect(warn.mock.calls).toEqual([['\n[i18n] text with {braces} and "quotes"\n']]);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it("uses console.error for the error level", () => {
    log.raw("error", "as is");
    expect(error.mock.calls).toEqual([["as is"]]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("errFields", () => {
  it("gives the name and the message of an Error", () => {
    expect(errFields(new TypeError("bad thing"))).toEqual({ err: "TypeError: bad thing" });
  });

  it("gives the name alone for an Error with an empty message", () => {
    expect(errFields(new Error(""))).toEqual({ err: "Error" });
  });

  it("uses the name a subclass sets", () => {
    class AppFailure extends Error {
      name = "AppFailure";
    }
    expect(errFields(new AppFailure("x"))).toEqual({ err: "AppFailure: x" });
  });

  it("never carries a stack", () => {
    const e = new Error("with a stack");
    expect(e.stack).toContain("at ");
    expect(errFields(e).err).toBe("Error: with a stack");
  });

  it("cuts at exactly 300 characters: 300 is kept whole, 301 loses its last character", () => {
    expect(MAX_ERR_LENGTH).toBe(300);
    const prefix = "Error: ";
    const at300 = errFields(new Error("a".repeat(300 - prefix.length))).err;
    expect(at300).toHaveLength(300);
    expect(at300.endsWith("a")).toBe(true);
    const at301 = errFields(new Error("b".repeat(301 - prefix.length) + "TAIL")).err;
    expect(at301).toHaveLength(300);
    expect(at301).not.toContain("TAIL");
    expect(errFields(new Error("c".repeat(299 - prefix.length))).err).toHaveLength(299);
  });

  it.each([
    ["a string", "boom", "boom"],
    ["a number", 42, "42"],
    ["null", null, "null"],
    ["undefined", undefined, "undefined"],
    ["a plain object", { secret: "value" }, "[object Object]"],
    ["an array", ["x"], "[object Array]"],
  ])("turns %s that was thrown into its string form (an object gives only its tag, never its content)", (_label, thrown, text) => {
    expect(errFields(thrown)).toEqual({ err: text });
  });

  it("does not throw for an object without a prototype, whose String() would", () => {
    const bare = Object.create(null) as object;
    expect(() => String(bare)).toThrow(TypeError);
    expect(errFields(bare)).toEqual({ err: "[object Object]" });
  });

  it("cuts a long thrown string the same way", () => {
    expect(errFields("x".repeat(500)).err).toHaveLength(300);
  });
});

describe("errKind: the kind of error, never its message", () => {
  it("gives the name of an Error and not its message", () => {
    expect(errKind(new SyntaxError("Unexpected token 'S', \"SECRET-CON\"... is not valid JSON"))).toEqual({ err: "SyntaxError" });
  });

  it("gives the name alone for an Error with an empty message, and the name a subclass sets", () => {
    expect(errKind(new Error(""))).toEqual({ err: "Error" });
    class AppFailure extends Error {
      name = "AppFailure";
    }
    expect(errKind(new AppFailure("x"))).toEqual({ err: "AppFailure" });
  });

  it("adds the string code of a system error, after the name, and still not the message", () => {
    const e = Object.assign(new Error("ENOENT: no such file or directory, open '/home/someone/secret.db'"), { code: "ENOENT" });
    const kind = errKind(e);
    expect(kind).toEqual({ err: "Error", code: "ENOENT" });
    expect(Object.keys(kind)).toEqual(["err", "code"]);
    expect(JSON.stringify(kind)).not.toContain("secret");
  });

  it.each([
    ["a number", 2],
    ["an object", { x: 1 }],
    ["null", null],
    ["undefined", undefined],
  ])("leaves the code out when it is %s, not a string", (_label, code) => {
    expect(errKind(Object.assign(new Error("m"), { code }))).toEqual({ err: "Error" });
  });

  it("keeps an empty string code (it is a string) and has no code key when there is none", () => {
    expect(errKind(Object.assign(new Error("m"), { code: "" }))).toEqual({ err: "Error", code: "" });
    expect("code" in errKind(new Error("m"))).toBe(false);
  });

  it.each([
    ["a string", "SECRET text"],
    ["a number", 42],
    ["null", null],
    ["undefined", undefined],
    ["a plain object with a name and a code", { name: "Fake", code: "X", message: "SECRET" }],
    ["an object without a prototype", Object.create(null) as object],
  ])("gives non-error for %s that was thrown, whatever it holds", (_label, thrown) => {
    expect(errKind(thrown)).toEqual({ err: "non-error" });
  });

  it("cuts a very long name and a very long code at 300 characters", () => {
    const e = Object.assign(new Error("m"), { code: "c".repeat(400) });
    e.name = "n".repeat(400);
    const kind = errKind(e);
    expect(kind.err).toHaveLength(MAX_ERR_LENGTH);
    expect(kind.code).toHaveLength(MAX_ERR_LENGTH);
    const at300 = Object.assign(new Error("m"), { code: "d".repeat(300) });
    at300.name = "e".repeat(300);
    expect(errKind(at300).err).toHaveLength(300);
    expect(errKind(at300).code).toHaveLength(300);
  });

  it("goes through the helper as a flat field record: one line, name and code, no message", () => {
    log.warn("x.y", errKind(Object.assign(new Error("a path /secret/x"), { code: "EACCES" })));
    expect(warn.mock.calls[0]).toEqual([`{"level":"warn","event":"x.y","ts":"${NOW}","err":"Error","code":"EACCES"}`]);
  });
});
