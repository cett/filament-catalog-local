import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import PrintsPage from "@/app/prints/page";
import { PrintEntryForm } from "@/components/print-entry-form";
import { getSqlite } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addPrintEntry } from "@/server/stock/print-entry";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";
import { renderPage } from "./render-page";

// The print list's empty states, rendered as the page renders them. The header holds the one "New print" link to
// /prints/new; the empty box only explains the state and carries no link of its own. Each cell pins the box's content, so
// a swapped branch (no prints shown as "no match", a match shown as "no prints") or a link added to the box fails.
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
  getSqlite().prepare("delete from spool_events").run();
  getSqlite().prepare("delete from prints").run();
});

// A print lists only with a spool event behind it, so a list fixture is a real print on a real spool.
let n = 0;
function addPrint(name: string): number {
  n += 1;
  const profileId = createProfile(profile({ sku: `LST-${n}` }));
  const spoolId = addSpool(profileId, {
    status: "sealed",
    initialWeightG: 1000,
    remainingG: null,
    remainingOrigin: null,
    receivedAt: null,
    openedAt: null,
    location: null,
    storageMethod: null,
    notes: null,
    moistureState: null,
  }).id;
  return addPrintEntry({ name, at: "2026-12-01", lines: [{ spoolId, usedG: 10 }] });
}

const render = async (q?: string) =>
  renderPage(<I18nProvider locale="en">{await PrintsPage({ searchParams: Promise.resolve(q ? { q } : {}) })}</I18nProvider>);
const count = (html: string, needle: string) => html.split(needle).length - 1;
/** The empty box that holds `text`: from its opening div to its closing div. */
function boxOf(html: string, text: string): string {
  const i = html.indexOf(text);
  expect(i, `box text "${text}" is on the page`).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf("<div", i), html.indexOf("</div>", i));
}

describe("the print list's empty states", () => {
  it("(1) no prints at all: the empty box with its copy, no link in the box, and one New print link in the header", async () => {
    const html = await render();
    const box = boxOf(html, t("prints.empty"));
    expect(box).not.toContain("href=");
    expect(count(html, NEW_PRINT_LINK)).toBe(1);
    expect(count(html, `>${t("prints.new.button")}<`)).toBe(1);
    expect(html).not.toContain(t("prints.none"));
  });

  it("(2) prints exist but the search removes them all: the no-match box without a link, the no-match copy, and no 'no prints' copy", async () => {
    addPrint("Keep");
    const html = await render("no-such-print-zz");
    const box = boxOf(html, t("prints.none"));
    expect(box).not.toContain("href=");
    expect(count(html, NEW_PRINT_LINK)).toBe(1);
    expect(html).not.toContain(t("prints.empty"));
  });

  it("with prints and no filter there is no empty box at all, only the list", async () => {
    addPrint("Keep");
    const html = await render();
    expect(html).not.toContain(t("prints.empty"));
    expect(html).not.toContain(t("prints.none"));
    expect(html).toContain("Keep");
  });
});

describe("the print entry form with no spool to log on", () => {
  it("(3) shows the Empty box with the no-spool copy and no form", async () => {
    const html = renderPage(
      <I18nProvider locale="en">
        <PrintEntryForm action={async () => {}} spools={[]} printers={[]} today="2026-12-12" />
      </I18nProvider>,
    );
    const page = await html;
    const box = boxOf(page, t("prints.new.none"));
    expect(box).not.toContain("href=");
    expect(page).not.toContain("<form");
    expect(page).not.toContain("<select");
  });
});
