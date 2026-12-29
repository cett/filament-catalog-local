import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CostCardRow } from "@/components/cost-cards";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import { computeCostCards } from "@/server/stats/dashboard-cards";
import { spendSummary, type SpendItem, type SpendOrder } from "@/server/stats/spend";
import { computeStockCards } from "@/server/stats/stock-cards";
import type { UsageRow } from "@/server/stats/usage";

// The spend card of the start page: this month so far against the whole previous month. The percentage is shown only when both
// months are complete; a missing base is a dash, never 0 %. A dash means nothing is known; it is never a zero.

const NOW = "2026-12";
const TODAY = "2026-12-15";

function usage(): UsageRow {
  return {
    month: "2026-12",
    eventId: 1,
    at: "2026-12-05T10:00:00Z",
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

/** An order with an entered total, unless the test gives items with no price (then its value is unknown). */
function order(id: number, purchasedAt: string, total: number | null, items: SpendItem[] = []): SpendOrder {
  return { purchaseId: id, purchasedAt, currency: "HUF", orderTotal: total, isDemo: false, items };
}

const UNPRICED: SpendItem = {
  materialFamily: "PLA",
  quantity: 1,
  unitPrice: null,
  shippingPerSpool: null,
  discountPerSpool: null,
  unitWeightG: null,
};

function render(orders: SpendOrder[]): string {
  const rows = [usage()];
  const cards = { ...computeCostCards(rows, "HUF", TODAY), spend: spendSummary(orders, NOW, "HUF") };
  const stock = computeStockCards([], rows, "HUF", NOW, 200);
  return renderToStaticMarkup(
    <CostCardRow cards={cards} stock={stock} t={makeT("en")} f={makeFormat("en", { currency: "HUF", uniform: true })} locale="en" />,
  );
}

describe("the spend card", () => {
  it("shows the change as a percentage when both months are complete", () => {
    const html = render([order(1, "2026-12-03", 10000), order(2, "2026-11-10", 8000)]);
    expect(html).toContain("so far, against the full previous month: +25 %");
    expect(html).toContain("/costs#costs-spend");
  });

  it("gives no percentage when the previous month has an order of unknown value", () => {
    // the known part of the previous month is 8000, and one more order of it has no value: the ratio would be a rough figure
    const html = render([order(1, "2026-12-03", 10000), order(2, "2026-11-10", 8000), order(3, "2026-11-20", null, [UNPRICED])]);
    expect(html).toContain("part of the earlier period is unknown");
    expect(html).not.toMatch(/previous month: [+-]?\d/);
  });

  it("gives a dash, not 0 %, when the previous month has nothing to compare with", () => {
    const html = render([order(1, "2026-12-03", 10000)]);
    expect(html).toContain("so far, against the full previous month: —");
    expect(html).not.toMatch(/previous month: [+-]?\d/);
  });

  it("shows a dash, not HUF 0, when the running month has only orders of unknown value", () => {
    const html = render([order(1, "2026-12-09", null, [UNPRICED]), order(2, "2026-11-10", 8000)]);
    expect(html).not.toMatch(/HUF\s0\b/);
    expect(html).toContain("costs#costs-spend");
  });

  it("names the running month as the partly unknown part, when only it is", () => {
    const html = render([order(1, "2026-12-03", 7000), order(2, "2026-12-09", null, [UNPRICED]), order(3, "2026-11-10", 8000)]);
    expect(html).toContain("part of this month is unknown");
    expect(html).toContain("at least");
  });

  it("is shown in the guide state too, when orders exist but no print has a cost", () => {
    const cards = { ...computeCostCards([], "HUF", TODAY), spend: spendSummary([order(1, "2026-12-03", 10000)], NOW, "HUF") };
    const stock = computeStockCards([], [], "HUF", NOW, 200);
    const html = renderToStaticMarkup(
      <CostCardRow cards={cards} stock={stock} t={makeT("en")} f={makeFormat("en", { currency: "HUF", uniform: true })} locale="en" />,
    );
    expect(html).toContain("costs#costs-spend");
  });

  it("shows a doubled spend as the signed whole percentage '+100 %'", () => {
    const html = render([order(1, "2026-11-10", 10000), order(2, "2026-12-03", 20000)]);
    expect(html).toContain("+100 %");
  });

  it("is not on the page at all when no order exists", () => {
    const html = render([]);
    expect(html).not.toContain("costs#costs-spend");
  });
});
