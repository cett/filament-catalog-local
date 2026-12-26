import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SupplierSection } from "@/app/costs/supplier-section";
import { buildSupplierView } from "@/server/costs/supplier-view";
import { makeT } from "@/i18n/core";
import { coverageState } from "@/lib/coverage-value";
import { makeFormat } from "@/lib/format";
import type { SupplierItem, SupplierOrder } from "@/server/stats/suppliers";

describe("coverageState", () => {
  it("is known when nothing is left, including the empty case of no items at all", () => {
    expect(coverageState(0, 0)).toBe("known");
    expect(coverageState(3, 3)).toBe("known");
  });

  it("is unknown only when there are items and none of them is known", () => {
    expect(coverageState(3, 0)).toBe("unknown");
  });

  it("is partly when some, but not all, items are known", () => {
    expect(coverageState(5, 3)).toBe("partly");
  });
});

// The Suppliers section, rendered to markup with real rows. S4b's survivors were all tables nobody rendered with data: every
// case here renders the full section, never asserts on the model alone, except the window-scoping case which needs the raw view.

const CUR = "HUF";

function item(materialFamily: string, opts: Partial<SupplierItem> = {}): SupplierItem {
  return {
    profileId: 1,
    materialFamily,
    profileLabel: `${materialFamily} label`,
    quantity: 1,
    unitPrice: 5000,
    shippingPerSpool: 0,
    discountPerSpool: 0,
    unitWeightG: 1000,
    spoolCount: 1,
    deliveryDays: [],
    ...opts,
  };
}

function order(seller: string | null, purchasedAt: string | null, opts: Partial<SupplierOrder> = {}): SupplierOrder {
  return { seller, purchasedAt, currency: CUR, orderTotal: null, isDemo: false, items: [], ...opts };
}

const F = makeFormat("en", { currency: CUR, uniform: true });
const T = makeT("en");

function render(orders: SupplierOrder[], window: { from: string | null; to: string | null } = { from: null, to: null }): string {
  const view = buildSupplierView(orders, CUR, window);
  return renderToStaticMarkup(<SupplierSection view={view} f={F} t={T} />);
}

/** The `<td>` inner HTML of the row whose first cell is this exact text (a seller name, or a material label). */
function rowCells(html: string, firstCellText: string): string[] {
  const marker = `>${firstCellText}<`;
  const at = html.indexOf(marker);
  if (at === -1) throw new Error(`row not found: ${firstCellText}`);
  const rowStart = html.lastIndexOf("<tr", at);
  const rowEnd = html.indexOf("</tr>", at);
  const row = html.slice(rowStart, rowEnd);
  return [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].trim());
}

/** A cell that carries a figure and, on its second line, how much of the data is behind it. */
const covered = (value: string, coverage: string): string => `${value}<span class="block text-xs text-muted">${coverage}</span>`;

// three dated orders for a seller in one material, priced and weighted alike: a plain ranked row
const ACME_PLA = [
  order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] }),
  order("Acme Filaments", "2026-12-05", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] }),
  order("Acme Filaments", "2026-12-09", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] }),
];
const BOLT_PLA = [
  order("Bolt Supply", "2026-12-02", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] }),
  order("Bolt Supply", "2026-12-06", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] }),
  order("Bolt Supply", "2026-12-10", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] }),
];

describe("the Suppliers section", () => {
  it("is a short note and no table when there is no purchase", () => {
    const html = render([]);
    expect(html).toContain("No purchase yet.");
    expect(html).not.toContain("<table");
  });

  it("shows a ranked seller's price per kg with its line coverage, and no false exclusion note", () => {
    const html = render(ACME_PLA);
    const cells = rowCells(html, "Acme Filaments");
    expect(cells[4]).toBe(covered(F.money(4000, CUR), "3 / 3 lines"));
    // a single seller in one material is no comparison: the grid shows the sentence, not an empty table
    expect(html).toContain("Two named sellers are needed for a comparison.");
    // nothing here is excluded: the other-currency note must not appear just because the count is zero
    expect(html).not.toContain("another currency");
  });

  it("marks the cheapest ranked cell in the comparison grid with text, never by colour alone, and never both badges on one cell", () => {
    const html = render([...ACME_PLA, ...BOLT_PLA]);
    // the comparison grid's one row, "PLA": its columns are the sellers, sorted by name (Acme Filaments, Bolt Supply)
    const cells = rowCells(html, "PLA");
    expect(cells[1]).toContain("badge-ok");
    expect(cells[1]).toContain("cheapest");
    expect(cells[1]).not.toContain("few orders");
    expect(cells[2]).not.toContain("badge-ok");
    expect(cells[2]).not.toContain("cheapest");
  });

  it("a ratio with nothing priced is a dash, never 0 %, and an all-unknown scope leaves the spend share a dash too", () => {
    const unpriced = [order("Acme Filaments", "2026-12-01", { items: [item("PLA", { unitPrice: null })] })];
    const html = render(unpriced);
    const cells = rowCells(html, "Acme Filaments");
    expect(cells[3]).toBe("—"); // spend share
    expect(cells[5]).toBe("—"); // shipping ratio
    expect(cells[6]).toBe("—"); // discount ratio
  });

  it("a seller with no spool at all shows a dash for delivery coverage, never 0 / 0", () => {
    const noSpools = [order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { spoolCount: 0 })] })];
    const html = render(noSpools);
    const cells = rowCells(html, "Acme Filaments");
    expect(cells[8]).toBe("—");
    expect(html).not.toContain("0 / 0");
  });

  it("an unranked seller is never marked cheapest, even when its price is lower", () => {
    // Dew has one order only (unranked), its PLA price is far lower than both Acme and Bolt
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const html = render([...ACME_PLA, ...BOLT_PLA, ...dew]);
    // columns sorted by name: Acme Filaments, Bolt Supply, Dew Filament
    const cells = rowCells(html, "PLA");
    expect(cells[3]).not.toContain("badge-ok");
    expect(cells[3]).not.toContain("cheapest");
    expect(cells[3]).toContain("few orders");
  });

  it("the few-orders sub-block names the model's own order threshold, not a hard-coded number", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const html = render([...ACME_PLA, ...dew]);
    expect(html).toContain("Fewer than 3 orders");
  });

  it("the unknown-seller row is labelled and separate, never ranked", () => {
    const noSeller = [
      order(null, "2026-12-04", { orderTotal: 2000, items: [item("PLA", { unitPrice: 2000 })] }),
      order("", "2026-12-07", { orderTotal: 2000, items: [item("PLA", { unitPrice: 2000 })] }),
    ];
    const html = render([...ACME_PLA, ...noSeller]);
    expect(html).toContain("Seller not entered");
    expect(html.match(/Seller not entered/g)).toHaveLength(1);
    const grid = html.slice(html.indexOf("Price per kg, by material"));
    expect(grid).not.toContain("Seller not entered");
  });

  it("a one-seller material group does not reach the comparison grid", () => {
    const petg = [order("Acme Filaments", "2026-12-11", { orderTotal: 3000, items: [item("PETG", { unitPrice: 3000 })] })];
    const html = render([...ACME_PLA, ...BOLT_PLA, ...petg]);
    expect(html).not.toContain("PETG");
  });

  it("a seller with no priced-and-weighted line shows a dash for price per kg, never HUF 0", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 5000, items: [item("PLA", { unitWeightG: null })] })];
    const html = render(dew);
    const cells = rowCells(html, "Dew Filament");
    expect(cells[4]).toBe("—");
    expect(html).not.toMatch(/HUF\s0\b/);
  });

  it("a partly covered price per kg shows the fraction of lines behind it", () => {
    // a fourth Bolt order whose line is priced but has no known weight: the price still comes from the other three
    const bolt4 = order("Bolt Supply", "2026-12-12", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000, unitWeightG: null })] });
    const html = render([...BOLT_PLA, bolt4]);
    const cells = rowCells(html, "Bolt Supply");
    expect(cells[4]).toContain(">3 / 4 lines<");
  });

  it("a spend total missing some orders' value is at least its known part, not an exact number", () => {
    const unknown = order("Acme Filaments", "2026-12-15", { items: [item("PLA", { unitPrice: null })] });
    const html = render([...ACME_PLA, unknown]);
    const cells = rowCells(html, "Acme Filaments");
    expect(cells[2]).toBe(`at least ${F.money(12000, CUR)}`);
  });

  it("a seller with no order of known value shows a dash for spend, not HUF 0", () => {
    const dew = [order("Dew Filament", "2026-12-03", { items: [item("PLA", { unitPrice: null })] })];
    const html = render(dew);
    const cells = rowCells(html, "Dew Filament");
    expect(cells[2]).toBe("—");
  });

  it("the comparison grid shows a dash for a seller that has no cell in that material", () => {
    const echo = [
      order("Echo Filament", "2026-12-13", { orderTotal: 7000, items: [item("ABS", { unitPrice: 7000 })] }),
      order("Echo Filament", "2026-12-14", { orderTotal: 7000, items: [item("ABS", { unitPrice: 7000 })] }),
      order("Echo Filament", "2026-12-16", { orderTotal: 7000, items: [item("ABS", { unitPrice: 7000 })] }),
      order("Bolt Supply", "2026-12-17", { orderTotal: 7000, items: [item("ABS", { unitPrice: 7000 })] }),
    ];
    const html = render([...ACME_PLA, ...BOLT_PLA, ...echo]);
    // columns sorted by name: Acme Filaments, Bolt Supply, Echo Filament; PLA has no Echo cell, ABS has no Acme cell
    const plaCells = rowCells(html, "PLA");
    expect(plaCells[3]).toBe("—");
    const absCells = rowCells(html, "ABS");
    expect(absCells[1]).toBe("—");
  });

  it("the window narrower than all time leaves an out-of-window order out of the totals", () => {
    const old = order("Acme Filaments", "2020-01-01", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] });
    const narrow = buildSupplierView([old, ...ACME_PLA], CUR, { from: "2026-12-01", to: "2026-12-31" });
    expect(narrow.totals.orders).toBe(3);
    const allTime = buildSupplierView([old, ...ACME_PLA], CUR, { from: null, to: null });
    expect(allTime.totals.orders).toBe(4);
  });

  it("an other-currency order is left out and counted in a note", () => {
    const usd = [order("Acme Filaments", "2026-12-08", { currency: "USD", orderTotal: 10, items: [item("PLA", { unitPrice: 10 })] })];
    const html = render([...ACME_PLA, ...usd]);
    expect(html).toContain("1 order is in another currency and is not counted.");
  });

  it("an undated order is left out of a set window, but not out of all time", () => {
    const undated = order("Acme Filaments", null, { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] });
    const windowed = render([...ACME_PLA, undated], { from: "2026-12-01", to: "2026-12-31" });
    expect(windowed).toContain("1 order has no date and is not in this period.");
    const allTime = render([...ACME_PLA, undated], { from: null, to: null });
    expect(allTime).not.toContain("has no date and is not in this period");
  });

  it("every comparison cell shows the fraction of lines behind its price, so a partly covered cell does not read as exact", () => {
    const boltPartial = [
      order("Bolt Supply", "2026-12-02", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] }),
      order("Bolt Supply", "2026-12-06", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] }),
      order("Bolt Supply", "2026-12-10", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000, unitWeightG: null })] }),
    ];
    const html = render([...ACME_PLA, ...boltPartial]);
    const cells = rowCells(html, "PLA");
    expect(cells[1]).toContain("3 / 3 lines");
    expect(cells[2]).toContain("2 / 3 lines");
  });

  it("a window with no order in it shows one sentence and no empty table", () => {
    const html = render(ACME_PLA, { from: "2027-01-01", to: "2027-12-31" });
    expect(html).toContain("No order in this period.");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Acme Filaments");
  });

  it("an all-other-currency store shows the note and no empty table", () => {
    const usd = [order("Acme Filaments", "2026-12-08", { currency: "USD", orderTotal: 10, items: [item("PLA", { unitPrice: 10 })] })];
    const html = render(usd);
    expect(html).toContain("No order in this period.");
    expect(html).toContain("1 order is in another currency and is not counted.");
    expect(html).not.toContain("<table");
  });

  it("delivery coverage counts spools, not lines: three spools with two dated reads show 2 / 3 spools", () => {
    const spools = [
      order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { spoolCount: 3, deliveryDays: [2, 3] })] }),
    ];
    const html = render(spools);
    const cells = rowCells(html, "Acme Filaments");
    expect(cells[8]).toBe(covered(F.num(2.5, 1), "2 / 3 spools"));
    expect(cells[4]).toContain(">1 / 1 lines<");
  });

  it("a seller with delivery days shows them, and a seller with none shows a dash, never 0", () => {
    const delivered = [order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { deliveryDays: [4] })] })];
    const notDelivered = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const html = render([...delivered, ...notDelivered]);
    expect(rowCells(html, "Acme Filaments")[8]).toBe(covered(F.num(4, 1), "1 / 1 spools"));
    // no dated delivery is a dash, and the line under it still says how many spools there are
    expect(rowCells(html, "Dew Filament")[8]).toBe(covered("—", "0 / 1 spools"));
  });

  it("each seller appears in the sellers table exactly once, whether ranked or in the few-orders group", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const html = render([...ACME_PLA, ...dew]);
    expect(html.match(/min-w-\[8rem\]">Acme Filaments<\/td>/g)).toHaveLength(1);
    expect(html.match(/min-w-\[8rem\]">Dew Filament<\/td>/g)).toHaveLength(1);
  });

  it("the all-time period is named as such, not left blank", () => {
    expect(render(ACME_PLA)).toContain(T("costs.period.all"));
  });

  it("a window with only an end date leaves the orders after it out", () => {
    const later = order("Acme Filaments", "2027-01-05", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] });
    const view = buildSupplierView([...ACME_PLA, later], CUR, { from: null, to: "2026-12-31" });
    expect(view.totals.orders).toBe(3);
  });

  it("a seller whose spend is unknown shows a dash for its share and its discounted share, never 0 %", () => {
    const delta = [order("Delta Filament", "2026-10-10", { items: [item("PLA", { unitPrice: null })] })];
    const html = render([...ACME_PLA, ...delta]);
    const cells = rowCells(html, "Delta Filament");
    expect(cells[2]).toBe("—");
    expect(cells[3]).toBe("—");
    expect(cells[7]).toBe("—");
  });

  it("a seller with some orders of unknown value shows its spend as at least, and its share as an exact share of the known spend", () => {
    const unknown = order("Acme Filaments", "2026-12-15", { items: [item("PLA", { unitPrice: null })] });
    const html = render([...ACME_PLA, ...BOLT_PLA, unknown]);
    const cells = rowCells(html, "Acme Filaments");
    // 12 000 of the 30 000 known spend in the scope
    expect(cells[2]).toBe(`at least ${F.money(12000, CUR)}`);
    expect(cells[3]).toBe("40 %");
    expect(html).toContain("Share of known spend");
  });

  it("a demo order is left out and counted in a note", () => {
    const demo = [order("Acme Filaments", "2026-12-08", { isDemo: true, orderTotal: 4000, items: [item("PLA", { unitPrice: 4000 })] })];
    const html = render([...ACME_PLA, ...demo]);
    expect(html).toContain("1 demo order is not counted.");
  });

  it("the few-orders header shows the minimum the view carries, not a fixed three", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const view = { ...buildSupplierView([...ACME_PLA, ...dew], CUR, { from: null, to: null }), minRankedOrders: 5 };
    const html = renderToStaticMarkup(<SupplierSection view={view} f={F} t={T} />);
    expect(html).toContain("Fewer than 5 orders");
  });

  it("the period names its start before its end", () => {
    const html = render(ACME_PLA, { from: "2026-12-01", to: "2026-12-31" });
    expect(html).toContain(`${F.date("2026-12-01")} - ${F.date("2026-12-31")}`);
  });

  it("a share is shown as a whole percent", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 6000, items: [item("PLA", { unitPrice: 6000 })] })];
    const html = render([...ACME_PLA, ...dew]);
    // 12 000 of 18 000: 66.67 % is shown as 67 %
    expect(rowCells(html, "Acme Filaments")[3]).toBe("67 %");
  });

  it("a mean delivery time keeps its decimal", () => {
    const late = [order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { deliveryDays: [2, 3] })] })];
    expect(rowCells(render(late), "Acme Filaments")[8]).toContain(`${F.num(2.5, 1)}<span`);
  });

  it("ranked sellers are listed by spend, the largest first", () => {
    const html = render([...ACME_PLA, ...BOLT_PLA]);
    expect(html.indexOf('min-w-[8rem]">Bolt Supply')).toBeLessThan(html.indexOf('min-w-[8rem]">Acme Filaments'));
  });

  it("shipping and discount ratios sit in their own columns", () => {
    const shipped = [
      order("Acme Filaments", "2026-12-01", { orderTotal: 4000, items: [item("PLA", { unitPrice: 4000, shippingPerSpool: 400 })] }),
    ];
    const cells = rowCells(render(shipped), "Acme Filaments");
    expect(cells[5]).toBe("10 %");
    expect(cells[6]).toBe("0 %");
  });

  it("the sellers table has nine columns, and every row and group header spans exactly those", () => {
    const dew = [order("Dew Filament", "2026-12-03", { orderTotal: 1000, items: [item("PLA", { unitPrice: 1000 })] })];
    const html = render([...ACME_PLA, ...dew]);
    const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
    expect([...table.matchAll(/<th[ >]/g)]).toHaveLength(9);
    expect(rowCells(html, "Acme Filaments")).toHaveLength(9);
    expect(table).toContain('colSpan="9"');
  });

  it("the sellers table scrolls in a wrapper that marks where more is hidden", () => {
    const html = render(ACME_PLA);
    expect(html).toMatch(/<div class="scroll-shadow-x overflow-x-auto"><table/);
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.scroll-shadow-x \{[^}]*linear-gradient[^}]*scroll;/);
  });

  it("the section has its own anchor", () => {
    const html = render(ACME_PLA);
    expect(html).toContain('id="costs-suppliers"');
  });
});
