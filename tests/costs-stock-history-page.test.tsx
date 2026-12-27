import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import { getDb, schema } from "@/db/client";
import { execute, getCapability } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { LOCALES, makeT } from "@/i18n/core";
import { fmtG } from "@/lib/format";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The history of the stock value on the whole page: the months of the page's period, the years at their last month, what is left
// out and why, and that the figures are the capability's. The day is fixed, as the period is relative to it.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

/** One 1000 g spool bought on `day`; at 10000 HUF a gram is worth 10. An empty `day` is a purchase with no date. */
function spool(sku: string, unitPrice: number | null, day: string, material = "PLA"): number {
  const profileId = createProfile(profile({ sku, materialFamily: material, materialNameRaw: material }));
  return createPurchase({
    purchasedAt: day || null,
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
  }).spoolIds[0] as number;
}

const print = (spoolId: number, usedG: number, at: string) =>
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: "Part" } as never);

// One spool bought in November 2024, printed in March 2025 and in February 2026: 10000, then 9000, then 8000.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 5, 15, 12));
  setSetting("language", "en");
  const id = spool("SH-1", 10000, "2024-11-20");
  print(id, 100, "2025-03-01");
  print(id, 100, "2026-02-05");
});
afterAll(() => {
  vi.useRealTimers();
});

const page = (sp: Record<string, string> = {}) => renderPage(CostsPage({ searchParams: Promise.resolve(sp) }));

/** The history's part of the stock section: from its title to the next subsection. */
function history(html: string): string {
  const from = html.indexOf("Value over time");
  if (from < 0) throw new Error("no history");
  return html.slice(from, html.indexOf("Use not tied to a print", from));
}

const text = (s: string) => s.replace(/<[^>]*>/g, "").trim();
const rowsOf = (html: string) =>
  [...(/<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) =>
    [...(tr[1] as string).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => text(td[1] as string)),
  );
const money = (amount: string) => expect.stringMatching(new RegExp(`^HUF\\s${amount}$`));
const valueTile = (html: string) => /Stock value<\/dt><dd[^>]*>(.*?)<\/dd>/.exec(html)?.[1];

describe("the history on the page", () => {
  it("shows the months of the page's period, while the tiles stay as they are", async () => {
    const twelve = history(await page());
    expect(rowsOf(twelve)).toHaveLength(12);
    expect(rowsOf(twelve)[0]).toEqual(["July 2025", money("9,000"), "900 g", "1", "0"]);
    expect(rowsOf(twelve).at(-1)).toEqual(["June 2026", money("8,000"), "800 g", "1", "0"]);
    expect(twelve).toMatch(/<th[^>]*>Value<\/th><th[^>]*>Grams<\/th>/);
    expect(twelve).toContain('aria-label="Stock value by month"');

    const cut = await page({ from: "2025-02-10", to: "2025-03-05" });
    // each month shows what was on the shelf at its end: the print of 1 March is in March
    expect(rowsOf(history(cut)).map((r) => r.slice(0, 3))).toEqual([
      ["February 2025", money("10,000"), fmtG(1000, "en")],
      ["March 2025", money("9,000"), "900 g"],
    ]);
    expect(valueTile(cut)).toEqual(valueTile(await page()));
    expect(valueTile(cut)).toMatch(/^HUF\s8,000$/);
  });

  it("starts at the first month of a spool, not before it", async () => {
    const all = rowsOf(history(await page({ period: "all" })));
    expect(all).toHaveLength(20);
    expect(all[0]?.[0]).toBe("November 2024");
  });

  it("gives a year its last month, never a sum, and names a month that is not December", async () => {
    const s = history(await page({ scale: "year", period: "all" }));
    expect(rowsOf(s)).toEqual([
      ["2024", money("10,000"), fmtG(1000, "en"), "1", "0"],
      ["2025", money("9,000"), "900 g", "1", "0"],
      ["2026as of June 2026", money("8,000"), "800 g", "1", "0"],
    ]);
    expect(s).toContain('aria-label="Stock value by year"');
    expect(s).toContain("the months are not added up");
    // a window that ends mid-year names its last month
    const cut = history(await page({ scale: "year", from: "2025-01-01", to: "2025-05-31" }));
    expect(rowsOf(cut)).toEqual([["2025as of May 2025", money("9,000"), "900 g", "1", "0"]]);
  });

  it("says when the period has no month of the history", async () => {
    const s = history(await page({ from: "2023-01-01", to: "2023-12-31" }));
    expect(s).toContain("The history has no month in this period.");
    expect(s).not.toContain("<table");
  });

  it("answers the capability's figures", async () => {
    const r = await execute(getCapability("costs_stock")!, {}, { source: "rest", actor: "agent-a" });
    if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.error)}`);
    const v = r.value as { history: { month: string; value: number; grams: number }[] };
    const rows = rowsOf(history(await page({ period: "all" })));
    expect(v.history.map((m) => m.value)).toEqual(rows.map((row) => Number((row[1] as string).replace(/[^\d]/g, ""))));
    expect(v.history.map((m) => fmtG(m.grams, "en"))).toEqual(rows.map((row) => row[2]));
  });

  it("has a text for every key in every language", () => {
    const keys = ["title", "explain", "explainYearly", "chartMonthly", "chartYearly", "col.spools", "col.unknown", "empty", "emptyPeriod"];
    for (const locale of LOCALES) {
      const t = makeT(locale);
      for (const key of keys) expect(t(`stock.history.${key}` as never)).not.toBe(`stock.history.${key}`);
    }
  });
});

// The last block writes: it adds the spools that the history leaves out, and one event with a date that is no date.
describe("what the page leaves out of the history", () => {
  it("counts them by reason, with their part of the value and how to fix an unexplained one", async () => {
    spool("SH-NP", null, "2026-01-10");
    spool("SH-ND", 2000, "");
    const byHand = spool("SH-HAND", 3000, "2026-01-10");
    getDb().update(schema.spools).set({ remainingG: 500, remainingOrigin: "measured" }).where(eq(schema.spools.id, byHand)).run();

    const s = history(await page());
    expect(s).toContain("1 spool has no known price or weight: it is not in the value; its grams are counted where known.");
    expect(s).toContain(`no purchase or receipt date. Its part of the stock now: ${fmtG(1000, "en")}, in value HUF`);
    expect(s).toMatch(/in value HUF\s2,000\./);
    expect(s).toMatch(/do not give what is stored for it\. Its part of the stock now: 500 g, in value HUF\s1,500\./);
    expect(s).toContain("the grams with a measurement, a status set by hand (for example empty or discarded) with a status event");
    // every spool left out here is in both figures: nothing is said about a partial sum
    expect(s).not.toContain("the figures count only what is known");
    // the months hold the explained spool, and the grams of the unpriced one (800 + 1000), not its value
    expect(rowsOf(s).at(-1)).toEqual(["June 2026", money("8,000"), fmtG(1800, "en"), "1", "0"]);

    // the fix the page offers: a measurement recorded on the spool brings it in
    addSpoolEvent(byHand, { ...noEv, type: "measure", at: "2026-06-10", remainingG: "500" } as never);
    const fixed = history(await page());
    expect(fixed).not.toContain("do not give what is stored");
    expect(rowsOf(fixed).at(-1)).toEqual(["June 2026", money("9,500"), fmtG(2300, "en"), "2", "0"]);
  });

  it("renders with an event dated ahead and one whose date is not a date", async () => {
    const id = spool("SH-ODD", 1000, "2026-05-01");
    print(id, 100, "2027-01-01");
    const row = getDb().select().from(schema.spoolEvents).all().at(-1)!;
    getDb().insert(schema.spoolEvents).values({ spoolId: row.spoolId, type: "dry", at: "not-a-date" }).run();

    const s = history(await page());
    // May: the two spools printed or measured later are still full (3000 and 1000 on top of 8000); the running month has every event
    expect(
      rowsOf(s)
        .map((r) => r.slice(0, 3))
        .slice(-2),
    ).toEqual([
      ["May 2026", money("12,000"), fmtG(3800, "en")],
      ["June 2026", money("10,400"), fmtG(3200, "en")],
    ]);
  });

  it("shows a dash, never 0, where the grams of the shelf are unknown", async () => {
    const profileId = createProfile(profile({ sku: "SH-NOW", materialFamily: "PETG", materialNameRaw: "PETG" }));
    const id = createPurchase({
      purchasedAt: "2026-06-01",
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
      items: [{ profileId, variant: null, quantity: 1, unitPrice: 1000, shippingShare: 0, discountShare: 0 }],
    }).spoolIds[0] as number;
    getDb().update(schema.spools).set({ initialWeightG: null }).where(eq(schema.spools.id, id)).run();

    expect(rowsOf(history(await page({ material: "PETG" })))).toEqual([["June 2026", "—", "—", "0", "1"]]);
    expect(rowsOf(history(await page({ material: "PETG", scale: "year" })))).toEqual([["2026as of June 2026", "—", "—", "0", "1"]]);

    // the same spool with no date is left out, and the sentence about it gives a dash for its grams and its value
    getDb().update(schema.purchases).set({ purchasedAt: null }).run();
    const left = history(await page({ material: "PETG" }));
    const partial = "1 spool here has no known grams or no usable price: the figures count only what is known.";
    // unknown only: two dashes say it all
    expect(left).toContain("Its part of the stock now: —, in value —.</li>");
    expect(left).not.toContain("0 g");
    const answer = async () => {
      const r = await execute(getCapability("costs_stock")!, { material: "PETG" }, { source: "rest", actor: "agent-a" });
      if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.error)}`);
      return (r.value as { historyExcluded: { noDate: unknown } }).historyExcluded.noDate;
    };
    expect(await answer()).toEqual({ spools: 1, value: null, grams: null, unvaluedSpools: 1 });

    // beside a weighed one: the known figures, and the sentence says they are not all
    spool("SH-MIX", 1000, "", "PETG");
    const mixed = history(await page({ material: "PETG" }));
    expect(mixed).toMatch(new RegExp(`Their part of the stock now: ${fmtG(1000, "en")}, in value HUF\\s1,000\\. ${partial}</li>`));
    expect(await answer()).toEqual({ spools: 2, value: 1000, grams: 1000, unvaluedSpools: 1 });

    // known grams, no price: the value is unknown, not 0
    spool("SH-NOPRICE", null, "", "ASA");
    const unpriced = history(await page({ material: "ASA" }));
    expect(unpriced).toContain(`Its part of the stock now: ${fmtG(1000, "en")}, in value —. ${partial}</li>`);
  });
});
