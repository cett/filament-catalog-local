import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CostCardRow } from "@/components/cost-cards";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import { computeCostCards } from "@/server/stats/dashboard-cards";
import { spendSummary } from "@/server/stats/spend";
import { computeStockCards } from "@/server/stats/stock-cards";
import type { StockRow } from "@/server/stats/stock-value";
import type { UsageRow } from "@/server/stats/usage";

// The start page's cost cards, rendered to markup. A dash means nothing is known; it is never a zero.

const TODAY = "2026-12-15";

function row(p: Partial<UsageRow> & { month: string }): UsageRow {
  return {
    eventId: 1,
    at: `${p.month}-05T10:00:00Z`,
    printId: 1,
    printFailed: false,
    wasteShare: 0,
    failReason: null,
    printName: "Part",
    printProject: null,
    printerProfileId: null,
    spoolId: 1,
    profileId: 1,
    materialFamily: "PLA",
    manufacturer: "Acme",
    productName: "PLA Basic",
    colorName: "Black",
    colorHex: "#000000",
    grams: 100,
    costAmount: 100,
    costCurrency: "HUF",
    isDemo: false,
    ...p,
  };
}

function render(rows: UsageRow[], locale: "hu" | "en", shelf: StockRow[] = []) {
  const cards = { ...computeCostCards(rows, "HUF", TODAY), spend: spendSummary([], TODAY.slice(0, 7), "HUF") };
  const stock = computeStockCards(shelf, rows, "HUF", TODAY.slice(0, 7), 200);
  return renderToStaticMarkup(
    <CostCardRow
      cards={cards}
      stock={stock}
      t={makeT(locale)}
      f={makeFormat(locale, { currency: "HUF", uniform: true })}
      locale={locale}
    />,
  );
}

/** One sealed 1000 g spool, bought for 6000 HUF, unless the test says otherwise. */
function spool(over: Partial<StockRow> = {}): StockRow {
  return {
    spoolId: 1,
    profileId: 1,
    materialFamily: "PLA",
    profileLabel: "Brand PLA Black",
    status: "sealed",
    discardedAt: null,
    isDemo: false,
    initialWeightG: 1000,
    stockG: 1000,
    stockBasis: "nominal",
    remainingG: null,
    remainingOrigin: null,
    usedG: 0,
    purchaseId: 1,
    purchasedAt: "2026-11-01",
    currency: "HUF",
    price: 6000,
    ...over,
  };
}

describe("the start page's cost cards", () => {
  it("the monthly card names its month in the label, in both languages", () => {
    const rows = [row({ month: "2026-12", costAmount: 300 })];
    expect(render(rows, "en")).toContain("Material cost, Dec 2026");
    expect(render(rows, "hu")).toContain("Anyagköltség, 2026. dec.");
  });

  it("a month whose every print is unknown shows a dash, not 0 Ft", () => {
    const html = render(
      [row({ month: "2026-10", costAmount: 300 }), row({ month: "2026-12", costAmount: null, costCurrency: null })],
      "en",
    );
    expect(html).toContain("—");
    expect(html).not.toMatch(/HUF 0\b/);
    expect(html).not.toContain(">0 Ft<");
  });

  it("a month with no print shows a dash too, not 0 Ft", () => {
    const html = render([row({ month: "2026-10", costAmount: 50 })], "hu");
    expect(html).not.toMatch(/>0 Ft</);
    expect(html).not.toMatch(/HUF 0\b/);
    expect(html).toContain("—");
  });

  it("the monthly card counts the prints of the month with an unknown cost, in both languages", () => {
    const rows = [row({ month: "2026-12", costAmount: 300 }), row({ month: "2026-12", costAmount: null, costCurrency: null })];
    expect(render(rows, "en")).toContain("1 print has an unknown cost");
    expect(render(rows, "hu")).toContain("1 nyomtatás költsége ismeretlen");
  });

  it("without a costed print, the guide shows two links, to the purchases and to the prints, and no cards, in both languages", () => {
    for (const locale of ["hu", "en"] as const) {
      const html = render([row({ month: "2026-12", costAmount: null, costCurrency: null })], locale);
      expect(html).toContain('href="/purchases"');
      expect(html).toContain('href="/prints"');
      expect(html).not.toContain("/costs#");
    }
  });

  it("the price range shows its unit: the lowest and the highest material carry the currency per gram", () => {
    const html = render(
      [
        row({ month: "2026-12", materialFamily: "PLA", grams: 100, costAmount: 100 }),
        row({ month: "2026-12", materialFamily: "PETG", grams: 100, costAmount: 300 }),
      ],
      "en",
    );
    expect(html).toMatch(/Lowest PLA [^<]*HUF\/g, highest PETG [^<]*HUF\/g/);
  });

  it("a known cost shows as money", () => {
    const html = render([row({ month: "2026-12", costAmount: 300 })], "en");
    expect(html).toMatch(/HUF\s300/);
  });
});

describe("the start page's stock cards", () => {
  // 300 g a month for the three complete months before December
  const pace = [row({ month: "2026-09", grams: 300 }), row({ month: "2026-10", grams: 300 }), row({ month: "2026-11", grams: 300 })];

  it("without an active spool there are no stock cards, and no link to the stock", () => {
    const html = render(pace, "en", [spool({ status: "empty", stockG: 0 })]);
    expect(html).not.toContain("/costs#costs-stock");
    expect(html).not.toContain("/costs#costs-forecast");
    expect(html).toContain("/costs#costs-monthly");
  });

  it("the value card shows the shelf's value, the spools, and links to the stock section, in both languages", () => {
    const shelf = [spool({ spoolId: 1 }), spool({ spoolId: 2 })];
    const en = render(pace, "en", shelf);
    expect(en).toContain('href="/costs#costs-stock"');
    expect(en).toContain("Stock value");
    expect(en).toMatch(/HUF\s12,000/);
    expect(en).toContain("2 active spools");
    const hu = render(pace, "hu", shelf);
    expect(hu).toContain("Készlet értéke");
    expect(hu).toContain("2 aktív tekercs");
  });

  it("the supply card shows the months and links to the forecast", () => {
    const shelf = [spool({ spoolId: 1 }), spool({ spoolId: 2 }), spool({ spoolId: 3 })];
    const en = render(pace, "en", shelf);
    expect(en).toContain('href="/costs#costs-forecast"');
    expect(en).toContain("about 10 months");
    expect(render(pace, "hu", shelf)).toContain("kb. 10 hónap");
  });

  it("a plain shelf shows none of the optional lines", () => {
    const html = render(pace, "en", [spool()]);
    for (const text of [
      "running low",
      "not counted",
      "Shortest:",
      "known for",
      "of which estimated",
      "not enough data yet",
      "no use lately",
    ]) {
      expect(html, text).not.toContain(text);
    }
  });

  it("an estimated part of the value is marked as such", () => {
    const open = spool({ spoolId: 2, status: "open", stockG: 500, stockBasis: "estimate", remainingG: 500, remainingOrigin: "estimate" });
    expect(render(pace, "en", [spool(), open])).toMatch(/of which estimated: HUF\s3,000/);
    expect(render(pace, "en", [spool()])).not.toContain("of which estimated");
  });

  it("with no pace known the supply is a dash and says why, never a number", () => {
    const html = render([row({ month: "2026-11", grams: 300 })], "en", [spool()]);
    expect(html).toContain("not enough data yet");
    expect(html).not.toMatch(/about [\d.]+ months?/);
    const idle = render([row({ month: "2026-03", grams: 500 })], "hu", [spool()]);
    expect(idle).toContain("nincs fogyás");
  });

  it("spools with no price give a dash for the value, not 0", () => {
    const html = render(pace, "en", [spool({ price: null })]);
    expect(html).toMatch(/Stock value<\/p><p[^>]*>—</);
    expect(html).not.toMatch(/HUF\s0\b/);
    expect(html).toContain("The value is known for 0 of 1 spools");
  });

  it("the tightest material and the low spools are named", () => {
    const shelf = [spool({ spoolId: 1 }), spool({ spoolId: 2, materialFamily: "PETG", profileId: 2, status: "open", stockG: 150 })];
    const usage = [
      ...pace,
      row({ month: "2026-09", materialFamily: "PETG", grams: 150 }),
      row({ month: "2026-10", materialFamily: "PETG", grams: 150 }),
      row({ month: "2026-11", materialFamily: "PETG", grams: 150 }),
    ];
    const html = render(usage, "en", shelf);
    expect(html).toMatch(/Shortest: PETG, about 1 month/);
    expect(html).toContain("1 open spool is running low");
  });

  it("without a costed print the guide stays and the stock cards come after it", () => {
    const html = render([row({ month: "2026-12", costAmount: null, costCurrency: null })], "en", [spool()]);
    expect(html).toContain('href="/purchases"');
    expect(html).toContain('href="/costs#costs-stock"');
    expect(html).not.toContain("/costs#costs-monthly");
  });

  it("at most five cards, and the plural of the spools follows the number", () => {
    const html = render(pace, "en", [spool()]);
    expect(html.match(/card-hover/g)?.length).toBe(5);
    expect(html).toContain("1 active spool<");
  });
});
