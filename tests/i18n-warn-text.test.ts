// The missing-translation warning of the i18n core goes through the logging helper (log.raw) but must stay what it was: the same
// text, byte for byte, as the one argument of one console.warn call, only in development, once per message, and nothing on
// console.error. tests/i18n-warn.test.ts pins when it fires; these cells pin what it says and how.
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "@/i18n/core";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the missing-translation warning: its exact text and channel", () => {
  it("a key that exists nowhere: the Hungarian sentence, framed by a blank line, as one string", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "development");
    makeT("en")("exact.text.nowhere");
    expect(warn.mock.calls).toEqual([
      ['\n[i18n] ⚠⚠⚠ Hiányzó kulcs: "exact.text.nowhere" – vedd fel a src/i18n/hu.json és en.json fájlba.\n'],
    ]);
    expect(error).not.toHaveBeenCalled();
  });

  it("a key with only the Hungarian text: the translation sentence with the locale, as one string", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "development");
    makeT("en", {}, { "exact.text.hu": "csak magyar" })("exact.text.hu");
    expect(warn.mock.calls).toEqual([['\n[i18n] ⚠⚠⚠ Hiányzó en fordítás, a magyar szöveg látszik: "exact.text.hu"\n']]);
  });

  it("is not a JSON line: it does not start with a brace and carries no level or time", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "development");
    makeT("en")("exact.text.shape");
    const line = String(warn.mock.calls[0][0]);
    expect(line.startsWith("\n[i18n] ")).toBe(true);
    expect(line).not.toContain('"level"');
    expect(line).not.toContain('"ts"');
  });

  it.each(["production", "test"])("writes nothing in NODE_ENV=%s", (env) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", env);
    makeT("en")(`exact.text.silent.${env}`);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
