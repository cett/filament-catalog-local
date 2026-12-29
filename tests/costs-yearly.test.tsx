import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import { execute, getCapability } from "@/server/capabilities";
import { hrefOf, isPartialYear, parseParams } from "@/server/costs/params";
import { setSetting } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { LOCALES, makeT } from "@/i18n/core";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The month or year switch of the Costs page, on the whole page: the yearly tables of the print cost and of the spend, the mark
// of a year that is not whole, where a year's row leads, and that the figures are the capabilities'. The day is fixed: the
// window is relative to it, and in December a link to the end of the running month would read like one to the end of the year.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

/** One 1000 g spool bought on `day`, at 10 HUF per gram for a price of 10000, or with no price. */
function spool(sku: string, unitPrice: number | null, day: string): number {
  const profileId = createProfile(profile({ sku }));
  return createPurchase({
    purchasedAt: day,
    seller: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
  }).spoolIds[0];
}

function use(spoolId: number, usedG: number, at: string): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: "Part" } as never);
}

// 2023: only a print of unknown cost, and an order of unknown value. 2024, 2025, 2026: one priced print in each.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 5, 15, 12));
  setSetting("language", "en");
  use(spool("YR-0", null, "2023-04-01"), 20, "2023-05-01");
  const priced = spool("YR-1", 10000, "2024-01-15");
  spool("YR-2", 4000, "2025-09-03");
  use(priced, 100, "2024-03-01");
  use(priced, 50, "2025-08-10");
  use(priced, 30, "2026-02-05");
});
afterAll(() => {
  vi.useRealTimers();
});

const page = (sp: Record<string, string> = {}) => renderPage(CostsPage({ searchParams: Promise.resolve(sp) }));

function section(html: string, id: string): string {
  const from = html.indexOf(`id="${id}"`);
  if (from < 0) throw new Error(`no section ${id}`);
  return html.slice(from, html.indexOf("</section>", from));
}

const text = (s: string) => s.replace(/<[^>]*>/g, "").trim();
const trs = (html: string) =>
  [...(/<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) => tr[1]);
const cellsOf = (tr: string) => [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => text(td[1]));
const rowsOf = (html: string) => trs(html).map(cellsOf);
const unescape = (s: string) => s.replace(/&amp;/g, "&");
/** The address each row's name leads to. */
const rowLinks = (html: string) => trs(html).map((tr) => unescape(/href="([^"]*)"/.exec(tr)?.[1] ?? ""));
const queryOf = (href: string): Record<string, string> => Object.fromEntries(new URL(href, "http://localhost").searchParams);
const money = (amount: string) => expect.stringMatching(new RegExp(`^HUF\\s${amount}$`));
const costTile = (html: string) => /Material cost<\/dt><dd[^>]*>(.*?)<\/dd>/.exec(html)?.[1];
const gramsTile = (html: string) => /Grams used<\/dt><dd[^>]*>(.*?)<\/dd>/.exec(html)?.[1];
/** The switch of one section, by its name: each choice as [label, address, current]. */
function chips(html: string, name: string): [string, string, boolean][] {
  const group = new RegExp(`<span role="group" aria-label="${name}"[^>]*>(.*?)</span>`).exec(html);
  if (!group) throw new Error(`no switch ${name}`);
  return [...group[1].matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map((a) => [
    a[2],
    unescape(/href="([^"]*)"/.exec(a[1])?.[1] ?? ""),
    a[1].includes('aria-current="true"'),
  ]);
}

describe("a partial year", () => {
  const partial = (year: string, from?: string, to?: string) => isPartialYear(year, { from, to }, "2026");

  it("is not one the window holds from 1 January to 31 December, nor a past year of all time", () => {
    expect(partial("2024", "2024-01-01", "2024-12-31")).toBe(false);
    expect(partial("2024", "2023-06-01", "2025-02-01")).toBe(false);
    expect(partial("2024")).toBe(false);
  });

  it("is one that the window enters or leaves by a day, and one that is not over", () => {
    expect(partial("2024", "2024-01-02")).toBe(true);
    expect(partial("2024", undefined, "2024-12-30")).toBe(true);
    expect(partial("2026")).toBe(true);
    expect(partial("2026", "2026-01-01", "2026-12-31")).toBe(true);
    expect(partial("2027", "2027-01-01", "2027-12-31")).toBe(true);
  });
});

describe("the scale in the address", () => {
  it("is the month unless the address says year, and only the year is written", () => {
    expect(parseParams({}).scale).toBe("month");
    expect(parseParams({ scale: "week" }).scale).toBe("month");
    expect(parseParams({ scale: "year" }).scale).toBe("year");
    expect(hrefOf(parseParams({}))).toBe("/costs");
    expect(hrefOf(parseParams({ scale: "year", material: "PLA" }))).toBe("/costs?material=PLA&scale=year");
  });
});

describe("the month or year switch", () => {
  it("is in both sections, each with its own name, keeps the filters and the position, and marks the choice", async () => {
    const html = await page({ material: "PLA" });
    for (const name of ["Print cost by month or year", "Spend by month or year", "Stock value history by month or year"]) {
      expect(chips(html, name)).toEqual([
        ["Monthly", "/costs?material=PLA", true],
        ["Yearly", "/costs?material=PLA&scale=year", false],
      ]);
    }
    expect(html.match(/data-scroll="false"/g)).toHaveLength(6);
    expect(chips(await page({ scale: "year" }), "Spend by month or year").map((c) => c[2])).toEqual([false, true]);
  });

  it("survives a filter change and the other links of the page", async () => {
    const html = await page({ scale: "year", period: "all" });
    // the form sends the scale with the next filter change
    expect(html).toMatch(/<input type="hidden" name="scale" value="year"\/>/);
    const monthly = section(html, "costs-monthly");
    expect(monthly).toContain('href="/costs?period=all&amp;metric=g&amp;scale=year"');
    expect(section(html, "costs-maker")).toMatch(/href="\/costs\?period=all&amp;maker=[^"]*&amp;scale=year"/);
    expect((await page({})).includes('<input type="hidden" name="scale" value="month"/>')).toBe(true);
  });

  it("leaves the monthly page as it was: months, no year column, no partial mark", async () => {
    const html = await page();
    const monthly = section(html, "costs-monthly");
    expect(rowsOf(monthly)).toHaveLength(12);
    expect(monthly).toContain("By month");
    expect(monthly).not.toContain("partial");
    expect(section(html, "costs-spend")).toContain("by the month of purchase");
  });
});

describe("the print cost by year", () => {
  it("has a row per year with its figures, an unknown year as a dash, and marks only the running year of all time", async () => {
    const s = section(await page({ scale: "year", period: "all" }), "costs-monthly");
    expect(s).toContain("By year");
    expect(s).toContain("Yearly material cost, by material family");
    expect(s).toContain("Prints are counted per year");
    expect(s).toMatch(/<th[^>]*>Year<\/th>/);
    expect(rowsOf(s).map((r) => [r[0], r[1], r[2], r[5]])).toEqual([
      ["2023", "—", "20 g", "1"],
      ["2024", money("1,000"), "100 g", "1"],
      ["2025", money("500"), "50 g", "1"],
      ["2026partial", money("300"), "30 g", "1"],
    ]);
    // the chart's columns are the years, with no year under the label
    expect([...s.matchAll(/<title>(.*?)<\/title>/g)].map((m) => m[1].split(":")[0])).toEqual(["2023", "2024", "2025", "2026"]);
    expect([...s.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1])).toEqual(["2023", "2024", "2025", "2026"]);
  });

  it("leads each year to its own month rows: the running year ends with this month, not in December", async () => {
    const s = section(await page({ scale: "year", period: "all" }), "costs-monthly");
    expect(rowLinks(s).map(queryOf)).toEqual([
      // all time starts at the first month with data
      { period: "all", from: "2023-05-01", to: "2023-12-31" },
      { period: "all", from: "2024-01-01", to: "2024-12-31" },
      { period: "all", from: "2025-01-01", to: "2025-12-31" },
      { period: "all", from: "2026-01-01", to: "2026-06-30" },
    ]);
  });

  it("keeps a year's link inside the window, so the page behind it has the row's figures", async () => {
    const s = section(await page({ scale: "year" }), "costs-monthly");
    // the last twelve months of 15 June 2026 start on 1 July 2025
    expect(rowsOf(s).map((r) => r[0])).toEqual(["2025partial", "2026partial"]);
    const [first] = rowLinks(s);
    expect(queryOf(first)).toEqual({ from: "2025-07-01", to: "2025-12-31" });
    const behind = await page(queryOf(first));
    expect(costTile(behind)).toEqual(rowsOf(s)[0][1]);
    expect(gramsTile(behind)).toBe(rowsOf(s)[0][2]);
    expect(rowsOf(section(behind, "costs-monthly"))).toHaveLength(6);
  });

  it("cuts both ends of the link to explicit dates", async () => {
    const s = section(await page({ scale: "year", from: "2024-02-10", to: "2025-08-20" }), "costs-monthly");
    expect(rowsOf(s).map((r) => r[0])).toEqual(["2024partial", "2025partial"]);
    expect(rowLinks(s).map(queryOf)).toEqual([
      { from: "2024-02-10", to: "2024-12-31" },
      { from: "2025-01-01", to: "2025-08-20" },
    ]);
  });
});

describe("the spend by year", () => {
  it("has a row per year and the same total row, with no links", async () => {
    const s = section(await page({ scale: "year", period: "all" }), "costs-spend");
    expect(s).toContain("by the year of purchase");
    expect(s).toMatch(/<th[^>]*>Year<\/th>/);
    expect(rowsOf(s).map((r) => [r[0], r[1], r[4], r[6]])).toEqual([
      ["2023", "—", "1", "1"],
      ["2024", money("10,000"), "1", "0"],
      ["2025", money("4,000"), "1", "0"],
      ["2026partial", money("0"), "0", "0"],
      ["Total", expect.stringContaining("14,000"), "3", "1"],
    ]);
    expect(trs(s).join("")).not.toContain("<a ");
  });

  it("is partial by whole months: a start inside January holds all of January, a start in February does not", async () => {
    const years = async (from: string) =>
      rowsOf(section(await page({ scale: "year", from, to: "2025-12-31" }), "costs-spend")).map((r) => r[0]);
    expect(await years("2024-01-15")).toEqual(["2024", "2025", "Total"]);
    expect(await years("2024-02-01")).toEqual(["2024partial", "2025", "Total"]);
  });

  it("says under the table that the years and the undated orders make the total", async () => {
    // an order with no date: the note appears, in the wording of the scale
    spool("YR-U", 100, "");
    expect(section(await page({ scale: "year" }), "costs-spend")).toContain("The years and the orders without a date");
    expect(section(await page(), "costs-spend")).toContain("The months and the orders without a date");
  });
});

describe("the capabilities answer the page's figures", () => {
  const call = async (name: string) => {
    const r = await execute(getCapability(name)!, { period: "all" }, { source: "rest", actor: "agent-a" });
    if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
    return r.value;
  };

  it("costs_summary names the same years, grams and print counts", async () => {
    const v = (await call("costs_summary")) as { years: { year: string; summary: { grams: number; printCount: number } }[] };
    const rows = rowsOf(section(await page({ scale: "year", period: "all" }), "costs-monthly"));
    expect(v.years.map((y) => [y.year, `${y.summary.grams} g`, String(y.summary.printCount)])).toEqual(
      rows.map((r) => [r[0].replace("partial", ""), r[2], r[5]]),
    );
  });

  it("costs_spend names the same years and order counts", async () => {
    const v = (await call("costs_spend")) as { years: { year: string; orders: number }[] };
    const rows = rowsOf(section(await page({ scale: "year", period: "all" }), "costs-spend")).filter((r) => /^\d{4}/.test(r[0]));
    expect(v.years.map((y) => [y.year, String(y.orders)])).toEqual(rows.map((r) => [r[0].replace("partial", ""), r[4]]));
  });
});

describe("the texts of the yearly view", () => {
  it.each(LOCALES)("every new key has a text in %s", (locale) => {
    const t = makeT(locale);
    for (const key of [
      "costs.scale.month",
      "costs.scale.year",
      "costs.scale.print",
      "costs.scale.spend",
      "costs.scale.stock",
      "costs.year.partial",
      "costs.yearly.prints",
      "costs.section.yearly.title",
      "costs.section.yearly.explain",
      "costs.chart.yearly.cost",
      "costs.chart.yearly.grams",
      "costs.col.year",
      "spend.explainYearly",
      "spend.note.undatedSumYearly",
    ]) {
      expect(t(key as never)).not.toBe(key);
    }
  });
});
