import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import PrintsPage from "@/app/prints/page";
import { getSqlite } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { setSetting } from "@/server/settings";
import { renderPage } from "./render-page";

// The print list with no prints: the one "New print" action is the page header button, and the empty box only explains the
// state. A second button in the box would give two links to the same form, so this pins the count of links to /prints/new.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const t = tFor("en");
const NEW_PRINT_LINK = 'href="/prints/new"';

beforeAll(() => setSetting("language", "en"));
beforeEach(() => {
  getSqlite().prepare("delete from prints").run();
});

const render = async (q?: string) =>
  renderPage(<I18nProvider locale="en">{await PrintsPage({ searchParams: Promise.resolve(q ? { q } : {}) })}</I18nProvider>);
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("the empty print list has one New print button", () => {
  it("with no prints yet: one link to the form, in the header, and the empty copy", async () => {
    const html = await render();
    expect(count(html, NEW_PRINT_LINK)).toBe(1);
    expect(count(html, `>${t("prints.new.button")}<`)).toBe(1);
    expect(html).toContain(t("prints.empty"));
  });

  it("with a search that matches nothing: still one link, and the no-match copy", async () => {
    const html = await render("no-such-print-zz");
    expect(count(html, NEW_PRINT_LINK)).toBe(1);
    expect(html).toContain(t("prints.none"));
    expect(html).not.toContain(t("prints.empty"));
  });
});
