import { beforeAll, describe, expect, it, vi } from "vitest";
import EventReviewPage from "@/app/filaments/[id]/event-review/page";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, schema } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The summary page of a back-dated new event and the stock section with its Edit and Delete controls. Opening the page writes
// nothing; a broken address shows the error and no summary.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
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
beforeAll(() => setSetting("language", "en"));

const noSpool = {
  status: "sealed",
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  moistureState: null,
  notes: null,
} as const;
const print = (at: string, usedG: number) => ({
  type: "print_use",
  at,
  remainingG: "",
  usedG: String(usedG),
  note: "Tartó",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
});

let n = 0;
function seed() {
  const pid = createProfile(profile({ sku: `SRP-${++n}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  addSpoolEvent(sp.id, print("2026-07-01", 100) as never);
  addSpoolEvent(sp.id, print("2026-07-10", 50) as never);
  return { pid, spoolId: sp.id };
}
const change = (input: Record<string, unknown>) => JSON.stringify({ kind: "add", input });
const ADD = { ...print("2026-07-05", 30), isEstimate: "" };

const review = async (id: string, sp: Record<string, string | undefined>) =>
  renderPage(
    <I18nProvider locale="en">
      {await EventReviewPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) })}
    </I18nProvider>,
  );
const rows = () => getDb().select().from(schema.spoolEvents).all().length;

describe("the summary page of a back-dated event", () => {
  it("shows the summary of the change from the address and writes nothing", async () => {
    const { pid, spoolId } = seed();
    const before = rows();
    const html = await review(String(pid), { spool: String(spoolId), change: change(ADD) });
    expect(html).toContain('data-testid="spool-event-review"');
    expect(html).toContain('data-testid="spool-event-review-later"');
    expect(html).toContain(t("spool.event.review.confirm.add"));
    expect(html).toContain('name="fingerprint"');
    expect(rows()).toBe(before);
  });

  it("carries a catalog return address and drops an off-site one", async () => {
    const { pid, spoolId } = seed();
    const ok = await review(String(pid), { spool: String(spoolId), change: change(ADD), returnTo: "/catalog?q=pla" });
    expect(ok).toContain('name="returnTo"');
    const off = await review(String(pid), { spool: String(spoolId), change: change(ADD), returnTo: "https://evil.example/" });
    expect(off).not.toContain('name="returnTo"');
    expect(off).not.toContain("evil.example");
  });

  it("a broken change in the address shows the error and no summary", async () => {
    const { pid, spoolId } = seed();
    for (const bad of ["not json", "{}", JSON.stringify({ kind: "drop" }), undefined]) {
      const html = await review(String(pid), { spool: String(spoolId), change: bad });
      expect(html, String(bad)).toContain(t("stock.error.eventPlanChanged"));
      expect(html, String(bad)).not.toContain('name="fingerprint"');
    }
  });

  it("an input the event schema refuses shows its error, never a summary", async () => {
    const { pid, spoolId } = seed();
    const html = await review(String(pid), { spool: String(spoolId), change: change({ ...ADD, usedG: "" }) });
    expect(html).not.toContain('name="fingerprint"');
    expect(html).toContain('role="alert"');
  });

  it("a spool that is not this profile's, or does not exist, is not found", async () => {
    const a = seed();
    const b = seed();
    await expect(review(String(a.pid), { spool: String(b.spoolId), change: change(ADD) })).rejects.toThrow("NOT_FOUND");
    await expect(review(String(a.pid), { spool: "999999", change: change(ADD) })).rejects.toThrow("NOT_FOUND");
    await expect(review("abc", { spool: String(a.spoolId), change: change(ADD) })).rejects.toThrow("NOT_FOUND");
  });
});

describe("the stock section", () => {
  it("has Edit and Delete on every event of the log, and the add form with the same fields", async () => {
    const { pid } = seed();
    const html = renderPage(
      <I18nProvider locale="en">
        {await FilamentPage({ params: Promise.resolve({ id: String(pid) }), searchParams: Promise.resolve({}) })}
      </I18nProvider>,
    );
    const page = await html;
    expect(page.split("no-print ml-auto inline-flex")).toHaveLength(3); // the controls of the two events
    expect(page.split(`>${t("spool.event.delete.button")}<`)).toHaveLength(3); // one Delete each
    expect(page).toContain(t("spool.event.submit"));
  });
});
