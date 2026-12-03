import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/tuttirial/page";
import { tFor } from "@/i18n/core";
import { setSetting } from "@/server/settings";

// The tutorial page: its default export is rendered in pages-other.test.ts; the metadata export is a separate export
// that a render never reaches, so the title is tested here, in both languages.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

describe.each(["en", "hu"] as const)("the tutorial page metadata, language %s", (lang) => {
  const t = tFor(lang);

  beforeAll(() => {
    setSetting("language", lang);
  });

  it("the title is the translated tutorial meta title", async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBe(t("tut.meta"));
  });
});
