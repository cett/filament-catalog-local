import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import EditFilamentPage from "@/app/filaments/[id]/edit/page";
import FilamentPage, { generateMetadata as filamentMetadata } from "@/app/filaments/[id]/page";
import NewFilamentPage from "@/app/filaments/new/page";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { ISO_COUNTRY_CODES } from "@/lib/profile-values";
import { loadDemo } from "@/server/demo";
import { setSetting } from "@/server/settings";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/filaments",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const t = tFor("en");
const idOf = (productName: string): number => {
  const row = getDb()
    .select({ id: schema.materialProfiles.id })
    .from(schema.materialProfiles)
    .where(eq(schema.materialProfiles.productName, productName))
    .get();
  if (!row) throw new Error(`no demo profile ${productName}`);
  return row.id;
};
/** The `<option ...>` tags of the country-of-origin select in a rendered page. */
const countrySelectOptions = (html: string): string[] => {
  const select = html.match(/<select[^>]*name="f\.countryOfOrigin"[^>]*>([\s\S]*?)<\/select>/);
  if (!select) throw new Error("no country select in the page");
  return select[1].match(/<option[^>]*>[^<]*<\/option>/g) ?? [];
};
const detail = (id: string, sp: Record<string, string> = {}) =>
  renderPage(FilamentPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) }));

describe("the filament page: unknown ids are not found", () => {
  it("a non-numeric id and a missing id both go to the not-found page", async () => {
    setSetting("language", "en");
    await expect(detail("abc")).rejects.toThrow("NOT_FOUND");
    await expect(detail("99999")).rejects.toThrow("NOT_FOUND");
  });
});

describe("the filament page with the demo data", () => {
  beforeAll(() => {
    setSetting("language", "en");
    loadDemo();
  });

  it("shows the manufacturer and the product name, and the section anchors the notes and sources link to", async () => {
    const html = await detail(String(idOf("DEMO PLA Basic")));
    expect(html).toContain("DEMO Polymers DEMO PLA Basic");
    expect(html).toContain('id="jegyzetek"');
    expect(html).toContain('id="dokumentumok"');
    expect(html).toContain('id="forrasok"');
  });

  it("the sources section lists the datasheet source that the demo profile carries", async () => {
    const html = await detail(String(idOf("DEMO PLA Basic")));
    expect(html).toContain("DEMO termékoldal");
    expect(html).toContain('href="https://example.com');
  });

  it("the stock summary counts the open spools together with the sealed ones", async () => {
    const spools = getDb().select().from(schema.spools).all();
    const open = spools.find((s) => s.status === "open");
    // the demo data holds one opened spool; if that ever changes this cell has to be given its own fixture
    expect(open, "the demo data has an open spool").toBeTruthy();
    const ofProfile = spools.filter((s) => s.profileId === open!.profileId);
    const sealed = ofProfile.filter((s) => s.status === "sealed").length;
    const active = ofProfile.filter((s) => s.status === "sealed" || s.status === "open").length;
    expect(active).toBeGreaterThan(sealed);
    const html = await detail(String(open!.profileId));
    const count = html.match(/(\d+) active spools?/);
    expect(count?.[1]).toBe(String(active));
  });

  it("a success message in the query is shown as a status on the filament page", async () => {
    const html = await detail(String(idOf("DEMO PETG")), { ok: "Note added" });
    expect(html).toContain('role="status"');
    expect(html).toContain("Note added");
  });

  it("an error message in the query is shown as an alert on the filament page", async () => {
    const html = await detail(String(idOf("DEMO PETG")), { err: "Could not save" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not save");
  });

  it("the metadata title names the filament", async () => {
    const meta = await filamentMetadata({ params: Promise.resolve({ id: String(idOf("DEMO ASA")) }) });
    expect(String(meta.title)).toContain("DEMO ASA");
  });

  it("the metadata for an unknown id still returns a title, the not-found one", async () => {
    const meta = await filamentMetadata({ params: Promise.resolve({ id: "99999" }) });
    expect(String(meta.title)).toBe(t("filament.notFoundTitle"));
  });
});

describe("the edit page: the form is filled from the stored profile", () => {
  it("prefills the manufacturer and product name of the demo profile", async () => {
    const id = String(idOf("DEMO TPU 95A"));
    const html = await renderPage(EditFilamentPage({ params: Promise.resolve({ id }) }));
    expect(html).toContain('value="DEMO TPU 95A"');
    expect(html).toContain('value="DEMO Flex Labs"');
  });

  it("the country select comes from the server's list, in the UI language (the form computes nothing itself)", async () => {
    const id = String(idOf("DEMO TPU 95A"));
    try {
      for (const locale of ["en", "hu"] as const) {
        setSetting("language", locale);
        const html = await renderPage(EditFilamentPage({ params: Promise.resolve({ id }) }));
        const options = countrySelectOptions(html);
        expect(options).toHaveLength(ISO_COUNTRY_CODES.length + 1); // + the empty choice
        expect(options).toContain(`<option value="HU">${locale === "hu" ? "Magyarország" : "Hungary"}</option>`);
      }
    } finally {
      setSetting("language", "en");
    }
  });

  it("an unknown or non-numeric id goes to the not-found page", async () => {
    await expect(EditFilamentPage({ params: Promise.resolve({ id: "x1" }) })).rejects.toThrow("NOT_FOUND");
    await expect(EditFilamentPage({ params: Promise.resolve({ id: "424242" }) })).rejects.toThrow("NOT_FOUND");
  });
});

describe("the new filament page", () => {
  it("without a source it starts from the default diameter and no copied values", async () => {
    const html = await renderPage(NewFilamentPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('value="1.75"');
    expect(html).not.toContain('value="DEMO Polymers"');
  });

  it("copying from an existing profile prefills its manufacturer and name", async () => {
    const from = String(idOf("DEMO ASA"));
    const html = await renderPage(NewFilamentPage({ searchParams: Promise.resolve({ from }) }));
    expect(html).toContain('value="DEMO Engineering Materials"');
    expect(html).toContain('value="DEMO ASA"');
  });

  it("the country select comes from the server's list, in the UI language (the form computes nothing itself)", async () => {
    try {
      for (const locale of ["en", "hu"] as const) {
        setSetting("language", locale);
        const html = await renderPage(NewFilamentPage({ searchParams: Promise.resolve({}) }));
        const options = countrySelectOptions(html);
        expect(options).toHaveLength(ISO_COUNTRY_CODES.length + 1);
        expect(options).toContain(`<option value="HU">${locale === "hu" ? "Magyarország" : "Hungary"}</option>`);
      }
    } finally {
      setSetting("language", "en");
    }
  });

  it("a non-numeric source is ignored and the page starts empty", async () => {
    const html = await renderPage(NewFilamentPage({ searchParams: Promise.resolve({ from: "abc" }) }));
    expect(html).not.toContain('value="DEMO Engineering Materials"');
  });
});
