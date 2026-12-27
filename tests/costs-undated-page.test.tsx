import { beforeAll, describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import DashboardPage from "@/app/page";
import PrintsPage from "@/app/prints/page";
import { getDb, schema } from "@/db/client";
import { todayIso } from "@/lib/format";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// A print whose date does not read (an imported row can hold any text) must not take the Costs page down. The Costs page
// shows it as a "no date" row of the monthly table; the print list renders it as any print. The page is drawn for each period
// the filter offers, and for all time the row is in the table.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

beforeAll(() => {
  setSetting("language", "en");
  const spoolId = addSpool(createProfile(profile({ sku: "UD-1" })), { ...noSpool }).id;
  // a print with a good date, beside a print whose only event carries a date that does not read
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: todayIso(), usedG: "100", note: "Good part" } as never);
  const printId = getDb()
    .insert(schema.prints)
    .values({ name: "Imported with a bad date", failed: true, failReason: "clog" })
    .returning({ id: schema.prints.id })
    .get()!.id;
  getDb().insert(schema.spoolEvents).values({ spoolId, type: "print_use", at: "not-a-date", deltaG: -40, printId }).run();
  // and one that starts like a day of this year but has no such month
  const impossible = `${todayIso().slice(0, 4)}-13-10`;
  getDb().insert(schema.spoolEvents).values({ spoolId, type: "print_use", at: impossible, deltaG: -30, printId }).run();
});

describe("the yearly view with such dates", () => {
  it("keeps them out of every year and shows them in the same no-date row: years and no date add up to the total", async () => {
    for (const period of ["12", "all"]) {
      const html = await renderPage(CostsPage({ searchParams: Promise.resolve({ period, scale: "year" }) }));
      const monthly = html.slice(html.indexOf('id="costs-monthly"'), html.indexOf("</section>", html.indexOf('id="costs-monthly"')));
      const rows = [...(/<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(monthly)?.[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) =>
        [...(tr[1] as string).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => (td[1] as string).replace(/<[^>]*>/g, "").trim()),
      );
      expect(
        rows.map((r) => r[2]),
        period,
      ).toEqual(["100 g", "70 g"]);
      expect(rows.at(-1)?.[0]).toBe("No date");
      expect(monthly).not.toContain("not-a-d");
      expect(/Grams used<\/dt><dd[^>]*>(.*?)<\/dd>/.exec(html)?.[1]).toBe("170 g");
    }
  });
});

describe("a print with a date that does not read", () => {
  it("the Costs page renders for 12 months, 3 months and all time, with no NaN and no invalid date", async () => {
    for (const period of ["12", "3", "all"]) {
      const html = await renderPage(CostsPage({ searchParams: Promise.resolve({ period }) }));
      expect(html, `period ${period}`).toContain('id="costs-monthly"');
      expect(html, `period ${period}`).not.toContain("NaN");
      expect(html, `period ${period}`).not.toContain("Invalid Date");
    }
  });

  it("all time shows it as the no-date row of the monthly table, and the month rows stay the real months", async () => {
    const html = await renderPage(CostsPage({ searchParams: Promise.resolve({ period: "all" }) }));
    const monthly = html.slice(html.indexOf('id="costs-monthly"'), html.indexOf("</section>", html.indexOf('id="costs-monthly"')));
    expect(monthly).toContain("No date");
    expect(monthly).not.toContain("not-a-d");
  });

  it("the start page renders with the print in the data, with no NaN and no invalid date", async () => {
    const html = await renderPage(await DashboardPage());
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("Invalid Date");
  });

  it("the print list renders with the print in it", async () => {
    const html = await renderPage(PrintsPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Imported with a bad date");
  });
});
