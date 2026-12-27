import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SpendSection } from "@/app/costs/spend-section";
import { parseParams } from "@/server/costs/params";
import { buildSpendView } from "@/server/costs/spend-view";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import type { SpendItem, SpendOrder } from "@/server/stats/spend";
import type { UsageRow } from "@/server/stats/usage";

function usageRow(month: string): UsageRow {
  return {
    month,
    eventId: 1,
    at: `${month}-05T10:00:00Z`,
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
  };
}

// The spend section of the Costs page, rendered to markup. An unknown value is a dash or a note, never a zero or NaN.

const UNPRICED: SpendItem = {
  materialFamily: "PLA",
  quantity: 1,
  unitPrice: null,
  shippingPerSpool: null,
  discountPerSpool: null,
  unitWeightG: null,
};

function order(id: number, purchasedAt: string | null, total: number | null, items: SpendItem[] = []): SpendOrder {
  return { purchaseId: id, purchasedAt, currency: "HUF", orderTotal: total, isDemo: false, items };
}

/** The page's address state beside the view: the month scale and no window, unless a test says otherwise. */
const PAGE = { p: parseParams({}), win: {}, today: "2026-12-15" };

function render(orders: SpendOrder[], window: { startMonth: string | null; endMonth: string }): string {
  const view = buildSpendView(orders, [], "HUF", "2026-12", window);
  return renderToStaticMarkup(
    <SpendSection view={view} {...PAGE} f={makeFormat("en", { currency: "HUF", uniform: true })} t={makeT("en")} locale="en" />,
  );
}

describe("the spend section", () => {
  it("shows a month with no order as a known zero, between two months that have one", () => {
    const html = render([order(1, "2026-10-04", 5000), order(2, "2026-12-03", 7000)], { startMonth: null, endMonth: "2026-12" });
    expect(html).toContain("November 2026");
    expect(html).toMatch(/HUF\s0\b/);
  });

  it("gives the orders without a date their own row and a sum that adds up", () => {
    const html = render([order(1, "2026-12-03", 7000), order(2, null, 3000)], { startMonth: null, endMonth: "2026-12" });
    expect(html).toContain("Orders without a date");
    expect(html).toContain("The months and the orders without a date add up to the total.");
  });

  it("names an order of unknown value, with a link to the purchases, and leaves it out of the spend", () => {
    const html = render([order(1, "2026-12-03", 7000), order(2, "2026-12-09", null, [UNPRICED])], {
      startMonth: null,
      endMonth: "2026-12",
    });
    expect(html).toContain("The value of 1 order is unknown and is not in the spend.");
    expect(html).toContain('href="/purchases"');
  });

  it("the total is the window's months and the undated orders, not all time", () => {
    const orders = [order(1, "2025-01-10", 5000), order(2, "2026-12-03", 7000), order(3, null, 3000)];
    const view = buildSpendView(orders, [], "HUF", "2026-12", { startMonth: "2026-01", endMonth: "2026-12" });
    expect(view.total.spend).toBe(10000);
    expect(view.total.orders).toBe(2);
  });

  it("a month of only unknown-value orders is a dash, not HUF 0", () => {
    const html = render([order(1, "2026-12-09", null, [UNPRICED])], { startMonth: "2026-12", endMonth: "2026-12" });
    expect(html).not.toMatch(/HUF\s0\b/);
    expect(html).toContain("—");
  });

  it("a partly known month is a lower bound: at least its known part", () => {
    const html = render([order(1, "2026-12-03", 7000), order(2, "2026-12-09", null, [UNPRICED])], {
      startMonth: "2026-12",
      endMonth: "2026-12",
    });
    expect(html).toContain("at least");
  });

  it("the undated row shows only when an order has no date", () => {
    const html = render([order(1, "2026-12-03", 7000)], { startMonth: null, endMonth: "2026-12" });
    expect(html).not.toContain("Orders without a date");
  });

  it("the purchase price and the purchase-versus-usage tables render when there is data", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const window = { startMonth: "2026-12", endMonth: "2026-12" };
    const view = buildSpendView([order(1, "2026-12-03", 5000, [priced])], [usageRow("2026-12")], "HUF", "2026-12", window);
    const html = renderToStaticMarkup(
      <SpendSection view={view} {...PAGE} f={makeFormat("en", { currency: "HUF", uniform: true })} t={makeT("en")} locale="en" />,
    );
    expect(html).toContain("Purchase price per kg");
    expect(html).toContain("Purchase vs usage price");
    expect(html).toContain("1 / 1 lines");
  });

  it("the summed note counts only the orders whose total is summed from their lines", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const html = render([order(1, "2026-12-03", null, [priced])], { startMonth: "2026-12", endMonth: "2026-12" });
    expect(html).toContain("The total of 1 order is the sum of its lines: no total was entered.");
  });

  it("the summed note subtracts the entered orders from the valued ones", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const html = render([order(1, "2026-12-03", 7000), order(2, "2026-12-09", null, [priced])], {
      startMonth: "2026-12",
      endMonth: "2026-12",
    });
    expect(html).toContain("The total of 1 order is the sum of its lines: no total was entered.");
  });

  it("a material with no usage and an infinite gap ratio are dashes in the purchase vs usage table, never HUF 0 or a number", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const window = { startMonth: "2026-12", endMonth: "2026-12" };
    const view = buildSpendView([order(1, "2026-12-03", 5000, [priced])], [usageRow("2026-12")], "HUF", "2026-12", window);
    const broken = { ...view, gaps: [{ ...view.gaps[0], usageKg: 0, usagePerKg: 0, gapRatio: Number.POSITIVE_INFINITY }] };
    const html = renderToStaticMarkup(
      <SpendSection view={broken} {...PAGE} f={makeFormat("en", { currency: "HUF", uniform: true })} t={makeT("en")} locale="en" />,
    );
    const gap = html.slice(html.indexOf("Purchase vs usage price"));
    const cells = [...gap.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(cells[2]).toBe("—");
    expect(cells[3]).toBe("—");
    expect(gap).not.toContain("∞");

    // a material that HAS usage, whose ratio is still not finite: the ratio is a dash, not an infinite percentage
    const infinite = { ...view, gaps: [{ ...view.gaps[0], gapRatio: Number.POSITIVE_INFINITY }] };
    const infiniteHtml = renderToStaticMarkup(
      <SpendSection view={infinite} {...PAGE} f={makeFormat("en", { currency: "HUF", uniform: true })} t={makeT("en")} locale="en" />,
    );
    const infiniteGap = infiniteHtml.slice(infiniteHtml.indexOf("Purchase vs usage price"));
    const infiniteCells = [...infiniteGap.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(infiniteCells[2]).not.toBe("—");
    expect(infiniteCells[3]).toBe("—");
    expect(infiniteGap).not.toContain("∞");
  });

  it("the purchase price table shows only the months of the page's window", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const html = render([order(1, "2025-06-10", 5000, [priced]), order(2, "2026-12-03", 5000, [priced])], {
      startMonth: "2026-12",
      endMonth: "2026-12",
    });
    expect(html).toContain("Purchase price per kg");
    expect(html).toContain("December 2026");
    expect(html).not.toContain("June 2025");
  });

  it("the chart gives the year under the first column and under each January, and no other column", () => {
    const html = render([order(1, "2025-12-03", 5000), order(2, "2026-01-10", 5000), order(3, "2026-02-03", 5000)], {
      startMonth: "2025-12",
      endMonth: "2026-02",
    });
    expect(html).toContain(">2025</text>");
    expect(html.match(/>2026<\/text>/g) ?? []).toHaveLength(1);
  });

  it("the summed cell of the total row counts only the orders whose total is summed from their lines", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const window = { startMonth: "2026-12", endMonth: "2026-12" };
    const totalCells = (html: string) => {
      const row = html.slice(html.indexOf('<tr class="font-medium">'));
      return [...row.slice(0, row.indexOf("</tr>")).matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    };
    // one order with an entered total, one whose total is summed from its priced line: the summed cell is 1
    const mixed = render([order(1, "2026-12-03", 7000), order(2, "2026-12-09", null, [priced])], window);
    expect(totalCells(mixed)[5]).toBe("1");
    // a single summed order: the cell is 1 too (no entered total anywhere)
    const summedOnly = render([order(1, "2026-12-09", null, [priced])], window);
    expect(totalCells(summedOnly)[5]).toBe("1");
  });

  it("the gap table shows a positive gap with its plus sign, as a whole percentage", () => {
    const priced: SpendItem = {
      materialFamily: "PLA",
      quantity: 1,
      unitPrice: 5000,
      shippingPerSpool: 0,
      discountPerSpool: 0,
      unitWeightG: 1000,
    };
    const view = buildSpendView([order(1, "2026-12-03", 5000, [priced])], [usageRow("2026-12")], "HUF", "2026-12", {
      startMonth: "2026-12",
      endMonth: "2026-12",
    });
    // purchase 5000 HUF/kg against usage 1000 HUF/kg: the gap is (5000 - 1000) / 1000 = +400 %
    const html = renderToStaticMarkup(
      <SpendSection view={view} {...PAGE} f={makeFormat("en", { currency: "HUF", uniform: true })} t={makeT("en")} locale="en" />,
    );
    const gap = html.slice(html.indexOf("Purchase vs usage price"));
    const cells = [...gap.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(cells[3]).toBe("+400 %");
  });

  it.each([
    [
      "en",
      "Orders summed from lines (count)",
      "Use is priced at the frozen cost of its prints. The gap can come from a price change, and also from a different mix of products bought and used.",
    ],
    [
      "hu",
      "Tételekből számolt rendelés (db)",
      "A használat a nyomatok rögzített költségével számol. Az eltérést árváltozás is okozhatja, és az is, ha más termékeket vettél, mint amiket elhasználtál.",
    ],
  ] as const)("in %s the summed column is named as a count and the gap is not put down to the price alone", (locale, head, explain) => {
    const priced: SpendItem = { ...UNPRICED, unitPrice: 5000, shippingPerSpool: 0, discountPerSpool: 0, unitWeightG: 1000 };
    const window = { startMonth: "2026-12", endMonth: "2026-12" };
    const view = buildSpendView([order(1, "2026-12-03", 5000, [priced])], [usageRow("2026-12")], "HUF", "2026-12", window);
    const html = renderToStaticMarkup(
      <SpendSection view={view} {...PAGE} f={makeFormat(locale, { currency: "HUF", uniform: true })} t={makeT(locale)} locale={locale} />,
    );
    expect(html).toContain(`>${head}</th>`);
    expect(html).toContain(explain);
  });

  it("is a short note and no table when there is no order", () => {
    const html = render([], { startMonth: null, endMonth: "2026-12" });
    expect(html).toContain("No order with a value yet.");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("undefined");
  });
});
