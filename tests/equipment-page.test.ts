// Reference slice: see docs/reference-slice.md

import { beforeAll, describe, expect, it, vi } from "vitest";
import EquipmentPage, { generateMetadata } from "@/app/equipment/page";
import { tFor } from "@/i18n/core";
import { setSetting } from "@/server/settings";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The equipment page: the reference slice (docs/reference-slice.md) lists this file next to the server and action tests.
// The page itself is a thin server component: it reads the stored equipment and hands it to the form component. The
// default export was already rendered in pages-other.test.ts; the metadata export is a separate export that a render
// never reaches, so it is tested here, together with the page body in both languages.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

describe.each(["en", "hu"] as const)("the equipment page, language %s", (lang) => {
  const t = tFor(lang);

  beforeAll(() => {
    setSetting("language", lang);
  });

  it("the metadata title is the translated nav label", async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBe(t("nav.equipment"));
  });

  it("the body carries the heading, the reason for the section and exactly three forms (printer, dryer, drying thresholds)", async () => {
    const html = await renderPage(await EquipmentPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(t("nav.equipment"));
    expect(html).toContain(t("equipment.why.title"));
    // the form component is a client component: without a provider it labels in the default language, so count the forms
    expect(html.match(/<form/g)).toHaveLength(3);
  });
});
