import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { DEFAULT_LOCALE, LANG_COOKIE } from "@/i18n/core";
import { getLocale, getT, savedLanguage } from "@/i18n/server";
import { setSetting } from "@/server/settings";

// The request cookie store is a variable the cells set; the saved language is a row in the settings table.
let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieValue === undefined || name !== LANG_COOKIE ? undefined : { value: cookieValue }),
    set: () => undefined,
  }),
}));

beforeEach(() => {
  cookieValue = undefined;
  getDb().delete(schema.settings).run();
});

describe("getLocale: the language of this request", () => {
  it("takes the cookie first, then the saved setting, then the default", async () => {
    setSetting("language", "hu");
    cookieValue = "en";
    expect(await getLocale()).toBe("en");
  });

  it("falls back to the saved setting when there is no cookie", async () => {
    setSetting("language", "en");
    cookieValue = undefined;
    expect(await getLocale()).toBe("en");
  });

  it("falls back to the default when there is neither a cookie nor a saved setting", async () => {
    setSetting("language", "");
    cookieValue = undefined;
    expect(await getLocale()).toBe(DEFAULT_LOCALE);
  });

  it("ignores a cookie value that is not a known locale", async () => {
    setSetting("language", "en");
    cookieValue = "klingon";
    expect(await getLocale()).toBe("en");
  });
});

describe("savedLanguage and getT", () => {
  it("reads the saved language only when it is a known locale", () => {
    setSetting("language", "en");
    expect(savedLanguage()).toBe("en");
    setSetting("language", "klingon");
    expect(savedLanguage()).toBeNull();
  });

  it("returns a translator for the request's language with the locale", async () => {
    cookieValue = "en";
    const { t, locale } = await getT();
    expect(locale).toBe("en");
    expect(typeof t("profile.saved")).toBe("string");
    expect(t("profile.saved")).not.toBe("profile.saved");
  });
});
