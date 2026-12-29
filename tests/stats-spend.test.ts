import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import {
  acquisitionTrend,
  fillMonths,
  loadSpendOrders,
  monthOf,
  monthlySpend,
  orderValue,
  purchaseVsUsage,
  spendSummary,
  type SpendItem,
  type SpendOrder,
} from "@/server/stats/spend";
import type { UsageRow } from "@/server/stats/usage";
import { profile } from "./helpers";

// The spend side of the cost statistics: what was paid, as against what was used. The pure functions are pinned with
// hand-computed fixtures (the arithmetic is written next to each expected number); the reader with real purchases.
// The running month is an argument everywhere, so nothing here reads the clock. No real names anywhere.

const HUF = "HUF";
let orderNo = 0;

/** One spool of 1000 g at 6000, no shipping and no discount, unless the test says otherwise. */
const item = (over: Partial<SpendItem> = {}): SpendItem => ({
  materialFamily: "PLA",
  quantity: 1,
  unitPrice: 6000,
  shippingPerSpool: null,
  discountPerSpool: null,
  unitWeightG: 1000,
  ...over,
});

const order = (purchasedAt: string | null, items: SpendItem[] = [item()], over: Partial<SpendOrder> = {}): SpendOrder => {
  orderNo += 1;
  return { purchaseId: orderNo, purchasedAt, currency: HUF, orderTotal: null, isDemo: false, items, ...over };
};

describe("orderValue", () => {
  it("the entered total wins over the lines", () => {
    expect(orderValue(order("2026-12-01", [item()], { orderTotal: 7777 }))).toEqual({ value: 7777, entered: true });
  });

  it("else the effective prices of the lines: 2 x (6000 + 500 - 100) = 12800", () => {
    const o = order("2026-12-01", [item({ quantity: 2, shippingPerSpool: 500, discountPerSpool: 100 })]);
    const v = orderValue(o);
    expect(v.value).toBeCloseTo(12800, 9);
    expect(v.entered).toBe(false);
  });

  it("a line without a price makes the order unknown, never a smaller number; an order with no line is unknown too", () => {
    expect(orderValue(order("2026-12-01", [item(), item({ unitPrice: null })])).value).toBeNull();
    expect(orderValue(order("2026-12-01", [])).value).toBeNull();
  });

  it("an entered total of 0 is a known 0, not unknown", () => {
    expect(orderValue(order("2026-12-01", [item()], { orderTotal: 0 }))).toEqual({ value: 0, entered: true });
  });
});

describe("monthOf: the month of a purchase date, as text, no time zone", () => {
  it("reads a calendar date, with or without a time", () => {
    expect(monthOf("2026-12-01")).toBe("2026-12");
    expect(monthOf("2026-12-31T23:30:00+05:00")).toBe("2026-12");
    expect(monthOf("2024-02-29")).toBe("2024-02");
  });

  it("is null for no date, free text, a month or day that does not exist", () => {
    expect(monthOf(null)).toBeNull();
    expect(monthOf("last Tuesday")).toBeNull();
    expect(monthOf("2026-13-01")).toBeNull();
    expect(monthOf("2026-00-10")).toBeNull();
    expect(monthOf("2026-02-30")).toBeNull();
    expect(monthOf("2026-02-29")).toBeNull();
    expect(monthOf("2026-04-00")).toBeNull();
  });
});

describe("monthlySpend", () => {
  it("groups by the month of the purchase date; the last and the first day of neighbouring months are two months", () => {
    const r = monthlySpend(
      [order("2026-11-30", [item()]), order("2026-12-01", [item({ unitPrice: 4000 })]), order("2026-12-31", [item({ unitPrice: 1000 })])],
      HUF,
    );
    expect(r.months.map((m) => [m.month, m.spend, m.orders])).toEqual([
      ["2026-11", 6000, 1],
      ["2026-12", 5000, 2],
    ]);
  });

  it("the months and the undated orders add up to the total: nothing lost, nothing doubled", () => {
    const r = monthlySpend(
      [
        order("2026-10-05", [item({ quantity: 2, shippingPerSpool: 500 })]),
        order("2026-11-05", [item({ unitPrice: 3000, discountPerSpool: 300 })]),
        order(null, [item({ unitPrice: 1234 })]),
        order("free text", [item({ unitPrice: 111 })], { orderTotal: 111 }),
      ],
      HUF,
    );
    const sum = (f: (t: typeof r.total) => number) => r.months.reduce((a, m) => a + f(m), 0) + f(r.undated);
    expect(r.undated.orders).toBe(2);
    expect(sum((t) => t.spend)).toBeCloseTo(r.total.spend, 9);
    expect(sum((t) => t.orders)).toBe(r.total.orders);
    expect(sum((t) => t.shipping)).toBeCloseTo(r.total.shipping, 9);
    expect(sum((t) => t.discount)).toBeCloseTo(r.total.discount, 9);
    // 2 x (6000 + 500) + (3000 - 300) + 1234 + 111
    expect(r.total.spend).toBeCloseTo(13000 + 2700 + 1234 + 111, 9);
  });

  it("shipping and discount ride beside the spend, and list + shipping - discount is the spend of a computed order", () => {
    const r = monthlySpend([order("2026-12-01", [item({ quantity: 2, shippingPerSpool: 500, discountPerSpool: 100 })])], HUF);
    const m = r.months[0]!;
    expect(m.list).toBe(12000);
    expect(m.shipping).toBe(1000);
    expect(m.discount).toBe(200);
    expect(m.spend).toBeCloseTo(m.list + m.shipping - m.discount, 9);
    expect(m.spools).toBe(2);
    expect(m.enteredOrders).toBe(0);
  });

  it("an order with no honest value is counted apart and adds nothing, an entered one is flagged", () => {
    const r = monthlySpend(
      [order("2026-12-01", [item(), item({ unitPrice: null })]), order("2026-12-02", [item()], { orderTotal: 5000 }), order("2026-12-03")],
      HUF,
    );
    const m = r.months[0]!;
    expect(m.orders).toBe(3);
    expect(m.unknownValueOrders).toBe(1);
    expect(m.ordersWithValue).toBe(2);
    expect(m.enteredOrders).toBe(1);
    expect(m.spend).toBeCloseTo(5000 + 6000, 9);
  });

  it("another currency is counted and never converted or mixed in", () => {
    const orders = [order("2026-12-01"), order("2026-12-02", [item({ unitPrice: 20 })], { currency: "EUR" })];
    const r = monthlySpend(orders, HUF);
    expect(r.excluded.otherCurrency).toBe(1);
    expect(r.total.spend).toBe(6000);
    const eur = monthlySpend(orders, "EUR");
    expect(eur.total.spend).toBe(20);
    expect(eur.excluded.otherCurrency).toBe(1);
  });

  it("demo orders are left out and counted beside real ones, shown when there is only demo", () => {
    const real = order("2026-12-01");
    const demo = order("2026-12-02", [item({ unitPrice: 999 })], { isDemo: true });
    const mixed = monthlySpend([real, demo], HUF);
    expect(mixed.excluded.demo).toBe(1);
    expect(mixed.total.spend).toBe(6000);
    const only = monthlySpend([demo], HUF);
    expect(only.excluded.demo).toBe(0);
    expect(only.total.spend).toBe(999);
  });

  it("every order lands in exactly one bucket", () => {
    const orders = [
      order("2026-12-01"),
      order("2026-12-01", [item()], { isDemo: true }),
      order("2026-12-01", [item()], { currency: "EUR" }),
      order(null),
    ];
    const r = monthlySpend(orders, HUF);
    expect(r.total.orders + r.excluded.demo + r.excluded.otherCurrency).toBe(orders.length);
  });

  it("an empty input is an empty answer", () => {
    const r = monthlySpend([], HUF);
    expect(r.months).toEqual([]);
    expect(r.total.orders).toBe(0);
    expect(r.total.spend).toBe(0);
  });
});

describe("fillMonths", () => {
  it("adds the months with no order as known zeros, across a year boundary, keeping the real ones", () => {
    const r = monthlySpend([order("2026-11-10"), order("2027-02-10", [item({ unitPrice: 4000 })])], HUF);
    const filled = fillMonths(r.months, "2026-10", "2027-02");
    expect(filled.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(filled.map((m) => m.spend)).toEqual([0, 6000, 0, 0, 4000]);
    expect(filled[0]?.orders).toBe(0);
    expect(fillMonths([], "2026-05", "2026-05")).toHaveLength(1);
    expect(fillMonths([], "2026-06", "2026-05")).toEqual([]);
  });
});

describe("spendSummary: the card, this month and this year against the period before", () => {
  const at = (date: string, value: number) => order(date, [item({ unitPrice: value })]);
  const orders = [
    at("2025-01-15", 100),
    at("2025-03-15", 200),
    at("2025-04-15", 400),
    at("2025-12-15", 800),
    at("2026-01-15", 1000),
    at("2026-02-15", 2000),
    at("2026-03-15", 4000),
    at("2026-03-20", 500),
  ];

  it("the month, the month before, the year to date and the same span of the year before", () => {
    const s = spendSummary(orders, "2026-03", HUF);
    expect(s.month).toMatchObject({ from: "2026-03", to: "2026-03", spend: 4500, orders: 2 });
    expect(s.previousMonth.spend).toBe(2000);
    expect(s.yearToDate).toMatchObject({ from: "2026-01", to: "2026-03", spend: 7500 });
    // 2025-01 .. 2025-03 only: April of the year before is out of the same span
    expect(s.previousYearToDate).toMatchObject({ from: "2025-01", to: "2025-03", spend: 300 });
  });

  it("the changes are ratios against the period before", () => {
    const s = spendSummary(orders, "2026-03", HUF);
    expect(s.monthChange).toBeCloseTo((4500 - 2000) / 2000, 9);
    expect(s.yearChange).toBeCloseTo((7500 - 300) / 300, 9);
  });

  it("the month before January is December of the year before", () => {
    const s = spendSummary(orders, "2026-01", HUF);
    expect(s.previousMonth).toMatchObject({ from: "2025-12", spend: 800 });
    expect(s.month.spend).toBe(1000);
  });

  it("no change when the period before has no spend, or only unknown orders: null, not infinity", () => {
    const s = spendSummary([at("2026-05-01", 1000)], "2026-05", HUF);
    expect(s.monthChange).toBeNull();
    expect(s.yearChange).toBeNull();
    const unknown = spendSummary([at("2026-05-01", 1000), order("2026-04-01", [item({ unitPrice: null })])], "2026-05", HUF);
    expect(unknown.previousMonth.unknownValueOrders).toBe(1);
    expect(unknown.monthChange).toBeNull();
  });

  it("the ratio is flagged complete only when no order of either period has an unknown value", () => {
    // the earlier month: one known order (1000) and one unknown: its spend is only the known part, so the ratio is rough
    const partial = spendSummary(
      [at("2026-04-01", 1000), order("2026-04-02", [item({ unitPrice: null })]), at("2026-05-01", 2000)],
      "2026-05",
      HUF,
    );
    expect(partial.monthChange).toBeCloseTo(1, 9);
    expect(partial.monthChangeComplete).toBe(false);
    // an unknown order in the running month is just as incomplete
    const running = spendSummary(
      [at("2026-04-01", 1000), at("2026-05-01", 2000), order("2026-05-02", [item({ unitPrice: null })])],
      "2026-05",
      HUF,
    );
    expect(running.monthChangeComplete).toBe(false);
    // all known: complete
    const whole = spendSummary([at("2026-04-01", 1000), at("2026-05-01", 2000)], "2026-05", HUF);
    expect(whole.monthChangeComplete).toBe(true);
    expect(whole.yearChangeComplete).toBe(true);
  });

  it("the month and the year flags are separate: an unknown order early in the year spoils the year, not the month", () => {
    const s = spendSummary(
      [order("2026-01-10", [item({ unitPrice: null })]), at("2026-04-01", 1000), at("2026-05-01", 2000)],
      "2026-05",
      HUF,
    );
    expect(s.monthChangeComplete).toBe(true);
    expect(s.yearChangeComplete).toBe(false);
    // and an unknown order in the same span of the year before spoils the year ratio just as much
    const before = spendSummary(
      [order("2025-02-10", [item({ unitPrice: null })]), at("2025-03-01", 1000), at("2026-03-01", 2000)],
      "2026-03",
      HUF,
    );
    expect(before.yearChangeComplete).toBe(false);
    expect(before.yearChange).toBeCloseTo(1, 9);
  });

  it("an earlier spend of a known 0 gives no ratio either", () => {
    const s = spendSummary([order("2026-04-01", [item()], { orderTotal: 0 }), at("2026-05-01", 1000)], "2026-05", HUF);
    expect(s.previousMonth.ordersWithValue).toBe(1);
    expect(s.monthChange).toBeNull();
  });

  it("undated orders are not in any period and are counted; other currencies and demo are counted too", () => {
    const s = spendSummary(
      [
        at("2026-03-01", 100),
        order(null),
        order("2026-03-02", [item()], { currency: "EUR" }),
        order("2026-03-03", [item()], { isDemo: true }),
      ],
      "2026-03",
      HUF,
    );
    expect(s.month.spend).toBe(100);
    expect(s.undated).toBe(1);
    expect(s.excluded).toEqual({ otherCurrency: 1, demo: 1 });
  });

  it("carries the shipping and the discount of the period for the card", () => {
    const s = spendSummary([order("2026-03-01", [item({ quantity: 2, shippingPerSpool: 500, discountPerSpool: 100 })])], "2026-03", HUF);
    expect(s.month.shipping).toBe(1000);
    expect(s.month.discount).toBe(200);
    expect(s.yearToDate.shipping).toBe(1000);
  });
});

describe("acquisitionTrend: the purchase price per kg by material and month", () => {
  it("is a weighted mean, split into list + shipping - discount, not the mean of the line prices", () => {
    // line 1: 2 spools x 1000 g at 6000, 500 shipping each; line 2: 1 spool x 500 g at 9000
    // list 21000, shipping 1000, 2.5 kg: list 8400, shipping 400, cost 8800 per kg
    // (the mean of the line costs per kg would be (6500 + 18000) / 2 = 12250)
    const r = acquisitionTrend(
      [
        order("2026-12-01", [item({ quantity: 2, shippingPerSpool: 500 })]),
        order("2026-12-20", [item({ unitPrice: 9000, unitWeightG: 500 })]),
      ],
      HUF,
    );
    expect(r.points).toHaveLength(1);
    const p = r.points[0]!;
    expect(p).toMatchObject({ materialFamily: "PLA", month: "2026-12", itemsUsed: 2, itemsTotal: 2 });
    expect(p.kg).toBeCloseTo(2.5, 9);
    expect(p.listPerKg).toBeCloseTo(8400, 6);
    expect(p.shippingPerKg).toBeCloseTo(400, 6);
    expect(p.discountPerKg).toBeCloseTo(0, 9);
    expect(p.costPerKg).toBeCloseTo(8800, 6);
  });

  it("the parts add up with a discount: 10000 + 800 - 1500 = 9300 per kg", () => {
    const p = acquisitionTrend([order("2026-12-01", [item({ unitPrice: 10000, shippingPerSpool: 800, discountPerSpool: 1500 })])], HUF)
      .points[0]!;
    expect(p.costPerKg).toBeCloseTo(9300, 6);
    expect(p.listPerKg + p.shippingPerKg - p.discountPerKg).toBeCloseTo(p.costPerKg, 9);
  });

  it("each month and each material is its own point, in material then month order, never mixed", () => {
    const r = acquisitionTrend(
      [
        order("2026-12-01", [item({ materialFamily: "PLA", unitPrice: 6000 }), item({ materialFamily: "PETG", unitPrice: 8000 })]),
        order("2026-11-01", [item({ materialFamily: "PLA", unitPrice: 5000 })]),
      ],
      HUF,
    );
    expect(r.points.map((p) => [p.materialFamily, p.month, Math.round(p.costPerKg)])).toEqual([
      ["PETG", "2026-12", 8000],
      ["PLA", "2026-11", 5000],
      ["PLA", "2026-12", 6000],
    ]);
  });

  it("a line with no price or no weight is left out of the figure and counted; with none left there is no point at all", () => {
    const r = acquisitionTrend(
      [
        order("2026-12-01", [item(), item({ unitPrice: null }), item({ unitWeightG: null }), item({ unitWeightG: 0 })]),
        order("2026-11-01", [item({ unitPrice: null })]),
      ],
      HUF,
    );
    expect(r.points).toHaveLength(1);
    expect(r.points[0]).toMatchObject({ itemsUsed: 1, itemsTotal: 4, month: "2026-12" });
    expect(r.points[0]?.costPerKg).toBeCloseTo(6000, 6);
    expect(r.linesWithoutFigure).toBe(4);
  });

  it("an undated order is counted and in no point; other currency and demo are counted", () => {
    const r = acquisitionTrend(
      [
        order(null),
        order("2026-12-01", [item()], { currency: "EUR" }),
        order("2026-12-02", [item()], { isDemo: true }),
        order("2026-12-03"),
      ],
      HUF,
    );
    expect(r.undatedOrders).toBe(1);
    expect(r.excluded).toEqual({ otherCurrency: 1, demo: 1 });
    expect(r.points).toHaveLength(1);
  });
});

describe("purchaseVsUsage: the price change in one number", () => {
  const usage = (over: Partial<UsageRow> = {}): UsageRow => ({
    eventId: 1,
    at: "2026-12-10",
    month: "2026-12",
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
    manufacturer: "Maker",
    productName: "Product",
    colorName: null,
    colorHex: null,
    grams: 500,
    costAmount: 3000,
    costCurrency: HUF,
    isDemo: false,
    ...over,
  });
  const buy = [order("2026-12-01", [item({ unitPrice: 8000 })])];

  it("is the acquisition price per kg against the price per kg of what was used", () => {
    // bought at 8000 per kg; used 1000 g in all for 6000: 6000 per kg; the gap is 2000, a third of the use price
    const [g] = purchaseVsUsage(buy, [usage(), usage({ eventId: 2 })], HUF, "2026-12", "2026-12");
    expect(g).toMatchObject({ materialFamily: "PLA" });
    expect(g?.purchasePerKg).toBeCloseTo(8000, 6);
    expect(g?.usagePerKg).toBeCloseTo(6000, 6);
    expect(g?.gapPerKg).toBeCloseTo(2000, 6);
    expect(g?.gapRatio).toBeCloseTo(1 / 3, 9);
    expect(g?.usageKg).toBeCloseTo(1, 9);
    expect(g?.purchaseKg).toBeCloseTo(1, 9);
  });

  it("the grams of a use with an unknown cost, or a cost in another currency, stay out of the price per kg", () => {
    const [g] = purchaseVsUsage(
      buy,
      [
        usage(),
        usage({ eventId: 2, grams: 5000, costAmount: null, costCurrency: null }),
        usage({ eventId: 3, grams: 5000, costAmount: 99999, costCurrency: "EUR" }),
      ],
      HUF,
      "2026-12",
      "2026-12",
    );
    // only the first row counts: 3000 for 500 g = 6000 per kg
    expect(g?.usagePerKg).toBeCloseTo(6000, 6);
    expect(g?.usageKg).toBeCloseTo(0.5, 9);
  });

  it("carries the coverage of both sides: the lines and the grams that the figure does not rest on are counted", () => {
    // bought: one priced and weighed line and two that cannot be used (no price, no weight)
    const bought = [order("2026-12-01", [item({ unitPrice: 8000 }), item({ unitPrice: null }), item({ unitWeightG: null })])];
    // used: 500 g costed (3000), 5000 g unknown cost, 4000 g costed in another currency, and 700 g outside the period
    const rows = [
      usage(),
      usage({ eventId: 2, grams: 5000, costAmount: null, costCurrency: null }),
      usage({ eventId: 3, grams: 4000, costAmount: 99999, costCurrency: "EUR" }),
      usage({ eventId: 4, grams: 700, month: "2027-01" }),
    ];
    const [g] = purchaseVsUsage(bought, rows, HUF, "2026-12", "2026-12");
    expect(g).toMatchObject({ purchaseItemsUsed: 1, purchaseItemsTotal: 3 });
    expect(g?.usageGramsKnown).toBe(500);
    expect(g?.usageGramsAll).toBe(9500);
    // fully known on both sides: the coverage is whole
    const [whole] = purchaseVsUsage(buy, [usage()], HUF, "2026-12", "2026-12");
    expect(whole).toMatchObject({ purchaseItemsUsed: 1, purchaseItemsTotal: 1, usageGramsKnown: 500, usageGramsAll: 500 });
  });

  it("only the months of the period count, on both sides, both ends inclusive", () => {
    const orders = [
      order("2026-11-30", [item({ unitPrice: 1000 })]),
      order("2026-12-01", [item({ unitPrice: 8000 })]),
      order("2027-01-01", [item({ unitPrice: 1000 })]),
    ];
    const rows = [
      usage({ month: "2026-11", costAmount: 100 }),
      usage({ eventId: 2 }),
      usage({ eventId: 3, month: "2027-01", costAmount: 100 }),
    ];
    const [g] = purchaseVsUsage(orders, rows, HUF, "2026-12", "2026-12");
    expect(g?.purchasePerKg).toBeCloseTo(8000, 6);
    expect(g?.usagePerKg).toBeCloseTo(6000, 6);
  });

  it("a material needs both sides: bought and not used, or used and not bought, has no row", () => {
    expect(purchaseVsUsage(buy, [], HUF, "2026-12", "2026-12")).toEqual([]);
    expect(purchaseVsUsage([], [usage()], HUF, "2026-12", "2026-12")).toEqual([]);
    expect(purchaseVsUsage(buy, [usage({ materialFamily: "PETG" })], HUF, "2026-12", "2026-12")).toEqual([]);
  });

  it("a use that cost nothing gives no ratio (no division by zero)", () => {
    expect(purchaseVsUsage(buy, [usage({ costAmount: 0 })], HUF, "2026-12", "2026-12")).toEqual([]);
  });

  it("an unknown cost is unknown whatever its currency column says", () => {
    const [g] = purchaseVsUsage(
      buy,
      [usage(), usage({ eventId: 2, grams: 9000, costAmount: null, costCurrency: HUF })],
      HUF,
      "2026-12",
      "2026-12",
    );
    expect(g?.usageKg).toBeCloseTo(0.5, 9);
    expect(g?.usagePerKg).toBeCloseTo(6000, 6);
  });

  it("a price that fell is a negative gap", () => {
    const [g] = purchaseVsUsage([order("2026-12-01", [item({ unitPrice: 4000 })])], [usage()], HUF, "2026-12", "2026-12");
    expect(g?.gapPerKg).toBeCloseTo(-2000, 6);
    expect(g?.gapRatio).toBeCloseTo(-1 / 3, 9);
  });
});

describe("loadSpendOrders: the model over real purchases", () => {
  const db = () => getDb();
  let sku = 0;
  const mk = (over: Record<string, unknown> = {}) => {
    sku += 1;
    return createProfile(profile({ sku: `SP-${sku}`, ...over }));
  };
  const buy = (profileId: number, unitPrice: number | null, quantity = 1, over: Record<string, unknown> = {}) =>
    createPurchase({
      purchasedAt: "2026-12-01",
      seller: null,
      orderReference: null,
      currency: HUF,
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId, variant: null, quantity, unitPrice, shippingShare: null, discountShare: null }],
      ...over,
    } as never);

  beforeEach(() => {
    db().delete(schema.spoolEvents).run();
    db().delete(schema.spools).run();
    db().delete(schema.prints).run();
    db().delete(schema.purchaseItems).run();
    db().delete(schema.purchases).run();
  });

  it("the shipping total is split over the spools by the app-wide rule: 2 x 6000 + 1000 = 13000", () => {
    buy(mk(), 6000, 2, { shippingTotal: 1000 });
    const r = monthlySpend(loadSpendOrders(db()), HUF);
    expect(r.total.spend).toBeCloseTo(13000, 6);
    expect(r.total.shipping).toBeCloseTo(1000, 6);
    expect(r.months[0]?.month).toBe("2026-12");
  });

  it("the discount total is split by value and lowers the spend", () => {
    buy(mk(), 10000, 1, { discountTotal: 1500 });
    const r = monthlySpend(loadSpendOrders(db()), HUF);
    expect(r.total.spend).toBeCloseTo(8500, 6);
    expect(r.total.discount).toBeCloseTo(1500, 6);
  });

  it("the spend of a month is the sum of the order totals entered for it; with no entered total and every line priced, the lines are added", () => {
    const p = mk();
    buy(p, 6000, 1, { orderTotal: 6400, purchasedAt: "2026-12-03" });
    buy(p, 4000, 1, { orderTotal: 4100, purchasedAt: "2026-12-20" });
    buy(p, 9000, 1, { orderTotal: 9900, purchasedAt: "2026-11-30" });
    const entered = spendSummary(loadSpendOrders(db()), "2026-12", HUF);
    const enteredSum = db()
      .select()
      .from(schema.purchases)
      .all()
      .filter((x) => x.purchasedAt?.startsWith("2026-12"))
      .reduce((a, x) => a + (x.orderTotal ?? 0), 0);
    expect(entered.month.spend).toBe(enteredSum);
    expect(entered.month.spend).toBe(10500);
    expect(entered.month.enteredOrders).toBe(2);
    expect(entered.previousMonth.spend).toBe(9900);
    // a purchase with no entered total and every line priced is valued by its lines, and is not counted as entered
    buy(p, 3000, 2, { purchasedAt: "2026-12-25" });
    const withLines = spendSummary(loadSpendOrders(db()), "2026-12", HUF);
    expect(withLines.month.spend).toBe(10500 + 6000);
    expect(withLines.month.enteredOrders).toBe(2);
    expect(withLines.month.ordersWithValue).toBe(3);
  });

  it("the weight of a line is the spools' initial weight, else the profile's net weight, else unknown", () => {
    const heavy = mk({ netWeightG: 1000 });
    const noWeight = mk({ netWeightG: null });
    buy(heavy, 6000);
    buy(noWeight, 5000);
    let orders = loadSpendOrders(db());
    expect(orders.map((o) => o.items[0]?.unitWeightG).sort()).toEqual([1000, null]);
    // the spool of the first purchase is edited to 500 g: the model reads the spool, not the profile
    const spool = db().select().from(schema.spools).all()[0]!;
    db().update(schema.spools).set({ initialWeightG: 500 }).where(eq(schema.spools.id, spool.id)).run();
    orders = loadSpendOrders(db());
    expect(orders.flatMap((o) => o.items.map((i) => i.unitWeightG)).filter((w) => w !== null)).toEqual([500]);
    // the net weight is the fallback when the spool has no initial weight
    db().update(schema.spools).set({ initialWeightG: null }).where(eq(schema.spools.id, spool.id)).run();
    expect(
      loadSpendOrders(db())
        .flatMap((o) => o.items.map((i) => i.unitWeightG))
        .filter((w) => w !== null),
    ).toEqual([1000]);
  });

  it("an edited purchase shows at once: nothing is stored", () => {
    buy(mk(), 6000);
    expect(monthlySpend(loadSpendOrders(db()), HUF).total.spend).toBe(6000);
    db().update(schema.purchaseItems).set({ unitPrice: 7000 }).run();
    expect(monthlySpend(loadSpendOrders(db()), HUF).total.spend).toBe(7000);
    expect(acquisitionTrend(loadSpendOrders(db()), HUF).points[0]?.costPerKg).toBeCloseTo(7000, 6);
  });

  it("an order in another currency, written as an import would, is counted and not mixed in", () => {
    const p = mk();
    buy(p, 6000);
    buy(p, 20, 1, { orderReference: "EUR-1" });
    db().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.orderReference, "EUR-1")).run();
    const r = monthlySpend(loadSpendOrders(db()), HUF);
    expect(r.total.spend).toBe(6000);
    expect(r.excluded.otherCurrency).toBe(1);
  });

  it("an empty database gives empty answers", () => {
    const o = loadSpendOrders(db());
    expect(o).toEqual([]);
    expect(monthlySpend(o, HUF).months).toEqual([]);
    expect(acquisitionTrend(o, HUF).points).toEqual([]);
    expect(spendSummary(o, "2026-12", HUF).month.spend).toBe(0);
  });
});
