import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "@/i18n/core";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// A missing key is answered with the key itself everywhere; only `next dev` also shouts about it, once per message.

describe("the missing-translation warning is a development aid only", () => {
  it("stays silent outside development, and the key is still the answer", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const env of ["test", "production"]) {
      vi.stubEnv("NODE_ENV", env);
      expect(makeT("en")(`missing.silent.${env}`)).toBe(`missing.silent.${env}`);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns in development, once for the same message", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "development");
    const t = makeT("en");
    expect(t("missing.loud.key")).toBe("missing.loud.key");
    expect(t("missing.loud.key")).toBe("missing.loud.key");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("missing.loud.key");
    t("missing.loud.other");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("warns in development about a key that has only the Hungarian text, and still shows that text", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "development");
    const t = makeT("en", {}, { "only.hu.key": "csak magyar" });
    expect(t("only.hu.key")).toBe("csak magyar");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("only.hu.key");
  });
});
