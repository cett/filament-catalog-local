import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CostCardRow } from "@/components/cost-cards";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import { computeCostCards } from "@/server/stats/dashboard-cards";
import type { UsageRow } from "@/server/stats/usage";

// The start page's cost cards, rendered to markup. A dash means nothing is known; it is never a zero.

const TODAY = "2026-12-15";

function row(p: Partial<UsageRow> & { month: string }): UsageRow {
  return {
    eventId: 1,
    at: `${p.month}-05T10:00:00Z`,
    printId: 1,
    printFailed: false,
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

function render(rows: UsageRow[], locale: "hu" | "en") {
  const cards = computeCostCards(rows, "HUF", TODAY);
  return renderToStaticMarkup(
    <CostCardRow cards={cards} t={makeT(locale)} f={makeFormat(locale, { currency: "HUF", uniform: true })} locale={locale} />,
  );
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
