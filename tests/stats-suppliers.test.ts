import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import {
  MIN_RANKED_ORDERS,
  compareSuppliers,
  dayNumber,
  deliveryDays,
  sellerKey,
  supplierComparison,
  type SupplierItem,
  type SupplierOrder,
} from "@/server/stats/suppliers";
import { profile } from "./helpers";

// The seller comparison model. The pure part is pinned with hand-computed fixtures (the arithmetic is written out next to each
// expected number, so a reader can check it without running anything); the reader part with real purchases in the test database.
// Seller names are fixtures (Shop A, Shop B), no real shop.

const HUF = "HUF";

/** One line: 1 spool of 1000 g at 6000, no shipping and no discount, unless the test says otherwise. */
const line = (over: Partial<SupplierItem> = {}): SupplierItem => ({
  profileId: 1,
  materialFamily: "PLA",
  profileLabel: "Brand PLA Black",
  quantity: 1,
  unitPrice: 6000,
  shippingPerSpool: null,
  discountPerSpool: null,
  unitWeightG: 1000,
  spoolCount: 0,
  deliveryDays: [],
  ...over,
});

const order = (seller: string | null, items: SupplierItem[], over: Partial<SupplierOrder> = {}): SupplierOrder => ({
  seller,
  purchasedAt: "2026-12-01",
  currency: HUF,
  orderTotal: null,
  isDemo: false,
  items,
  ...over,
});

const compare = (orders: SupplierOrder[], over: Partial<Parameters<typeof compareSuppliers>[1]> = {}) =>
  compareSuppliers(orders, { currency: HUF, ...over });

const seller = (r: ReturnType<typeof compare>, key: string | null) => {
  const s = r.sellers.find((x) => x.key === key);
  if (!s) throw new Error(`no seller ${String(key)}`);
  return s;
};

describe("the cost per kg is a weighted mean, split into list + shipping - discount", () => {
  it("two lines of different weights: Σ cost / Σ kg, not the mean of the two line prices", () => {
    // line 1: 2 spools x 1000 g at 6000, 500 shipping each: list 12000, shipping 1000, 2 kg
    // line 2: 1 spool x 500 g at 9000, no shipping: list 9000, 0.5 kg
    // Σ list 21000, Σ shipping 1000, Σ kg 2.5: list 8400, shipping 400, cost 8800 per kg
    // (the mean of the two line costs per kg would be (6500 + 18000) / 2 = 12250: the wrong answer this guards against)
    const r = compare([
      order("Shop A", [line({ quantity: 2, shippingPerSpool: 500 })]),
      order("Shop A", [line({ unitPrice: 9000, unitWeightG: 500 })]),
    ]);
    const k = seller(r, "shop a").kgCost;
    expect(k?.kg).toBeCloseTo(2.5, 9);
    expect(k?.listPerKg).toBeCloseTo(8400, 6);
    expect(k?.shippingPerKg).toBeCloseTo(400, 6);
    expect(k?.discountPerKg).toBeCloseTo(0, 9);
    expect(k?.costPerKg).toBeCloseTo(8800, 6);
    expect(k?.itemsUsed).toBe(2);
    expect(k?.itemsTotal).toBe(2);
  });

  it("the parts add up: list + shipping - discount = cost, with a discount", () => {
    // 1 spool x 1000 g at 10000, 800 shipping, 1500 discount: 9300 per kg
    const r = compare([order("Shop A", [line({ unitPrice: 10000, shippingPerSpool: 800, discountPerSpool: 1500 })])]);
    const k = seller(r, "shop a").kgCost;
    expect(k?.listPerKg).toBeCloseTo(10000, 6);
    expect(k?.shippingPerKg).toBeCloseTo(800, 6);
    expect(k?.discountPerKg).toBeCloseTo(1500, 6);
    expect(k?.costPerKg).toBeCloseTo(9300, 6);
    expect((k?.listPerKg ?? 0) + (k?.shippingPerKg ?? 0) - (k?.discountPerKg ?? 0)).toBeCloseTo(k?.costPerKg ?? 0, 9);
  });

  it("an unknown price or weight is left out and counted, never taken as zero", () => {
    // priced and weighed: 6000 / 1 kg. No price: out. No weight: priced (counts for the ratios) but out of the per-kg figure.
    const r = compare([
      order("Shop A", [line(), line({ unitPrice: null }), line({ unitWeightG: null, unitPrice: 1000, shippingPerSpool: 100 })]),
    ]);
    const s = seller(r, "shop a");
    expect(s.kgCost?.costPerKg).toBeCloseTo(6000, 6);
    expect(s.kgCost?.itemsUsed).toBe(1);
    expect(s.kgCost?.itemsTotal).toBe(3);
    // the shipping ratio reads the priced lines (weighed or not): shipping 100 over list 7000
    expect(s.shippingRatio).toBeCloseTo(100 / 7000, 9);
  });

  it("no line with both price and weight: no kg figure at all, not 0", () => {
    const r = compare([order("Shop A", [line({ unitPrice: null }), line({ unitWeightG: null })])]);
    expect(seller(r, "shop a").kgCost).toBeNull();
  });

  it("a zero weight counts as unknown (no division by zero), and is not in the coverage of the figure", () => {
    const only = compare([order("Shop A", [line({ unitWeightG: 0 })])]);
    expect(seller(only, "shop a").kgCost).toBeNull();
    const withOther = seller(compare([order("Shop A", [line({ unitWeightG: 0 }), line()])]), "shop a");
    expect(withOther.kgCost?.itemsUsed).toBe(1);
    expect(withOther.kgCost?.itemsTotal).toBe(2);
    expect(withOther.kgCost?.costPerKg).toBeCloseTo(6000, 6);
  });
});

describe("the sellers are normalised, the empty one is a row of its own", () => {
  it("case and whitespace do not split a seller; the name is the most used spelling, ties to the first alphabetically", () => {
    const r = compare([order("Shop A", [line()]), order("  shop   a ", [line()]), order("SHOP A", [line()]), order("shop a", [line()])]);
    expect(r.sellers.filter((s) => s.key !== null)).toHaveLength(1);
    const s = seller(r, "shop a");
    expect(s.orders).toBe(4);
    // "Shop A", "shop a" (x2 after trimming and collapsing), "SHOP A": the most used is "shop a"
    expect(s.name).toBe("shop a");
    // a tie of one each: the alphabetically first spelling (upper case sorts before lower case)
    const tie = compare([order("Shop B", [line()]), order("shop b", [line()])]);
    expect(seller(tie, "shop b").name).toBe("Shop B");
  });

  it("different words stay different sellers (no fuzzy matching, accents count)", () => {
    const r = compare([order("Shop A", [line()]), order("Shop AA", [line()]), order("Shöp A", [line()])]);
    expect(r.sellers).toHaveLength(3);
  });

  it("null and blank sellers are one unknown-seller row: no name, never ranked, last in the list", () => {
    const r = compare([
      order(null, [line()]),
      order("   ", [line()]),
      order("", [line()]),
      order("Shop A", [line()]),
      order("Shop A", [line()]),
      order("Shop A", [line()]),
    ]);
    const unknown = seller(r, null);
    expect(unknown.orders).toBe(3);
    expect(unknown.name).toBeNull();
    expect(unknown.ranked).toBe(false);
    expect(r.sellers[r.sellers.length - 1]?.key).toBeNull();
  });

  it("an unknown-seller row is no shop to compare: it never appears in a comparison cell", () => {
    const r = compare([order(null, [line({ unitPrice: 1000 })]), order("Shop A", [line()])]);
    // only one NAMED seller delivered PLA: no comparison row
    expect(r.comparison).toHaveLength(0);
  });

  it("the spend of the sellers (the unknown row included) adds up to the total: nothing lost, nothing doubled", () => {
    const r = compare([
      order("Shop A", [line({ unitPrice: 6000 })]),
      order("shop a", [line({ unitPrice: 4000 })]),
      order("Shop B", [line({ unitPrice: 5000 })]),
      order(null, [line({ unitPrice: 1234 })]),
    ]);
    const sum = r.sellers.reduce((a, s) => a + s.spend, 0);
    expect(sum).toBeCloseTo(r.totals.spend, 9);
    expect(r.totals.spend).toBeCloseTo(16234, 9);
    expect(r.totals.orders).toBe(4);
    // the shares are shares of the same total
    expect(r.sellers.reduce((a, s) => a + (s.spendShare ?? 0), 0)).toBeCloseTo(1, 9);
    expect(seller(r, "shop a").spendShare).toBeCloseTo(10000 / 16234, 9);
  });

  it("sellerKey is exported for the callers that group by the same rule", () => {
    expect(sellerKey("  Shop   A ")).toBe("shop a");
    expect(sellerKey("   ")).toBeNull();
    expect(sellerKey(null)).toBeNull();
  });
});

describe("the value of an order", () => {
  it("the entered total wins; else the sum of the effective prices when every line has a price; else unknown", () => {
    const r = compare([
      // entered total 7777, whatever the lines say
      order("Shop A", [line({ unitPrice: 6000 })], { orderTotal: 7777 }),
      // 2 x (6000 + 500 - 100) = 12800
      order("Shop A", [line({ quantity: 2, shippingPerSpool: 500, discountPerSpool: 100 })]),
      // one line without a price: the order has no honest value, it is not added as a smaller number
      order("Shop A", [line(), line({ unitPrice: null })]),
    ]);
    const s = seller(r, "shop a");
    expect(s.spend).toBeCloseTo(7777 + 12800, 6);
    expect(s.ordersWithValue).toBe(2);
    expect(s.orders).toBe(3);
    expect(s.meanOrderValue).toBeCloseTo((7777 + 12800) / 2, 6);
  });

  it("the median of an odd and of an even number of orders", () => {
    const odd = compare([1000, 9000, 2000].map((v) => order("Shop A", [line()], { orderTotal: v })));
    expect(seller(odd, "shop a").medianOrderValue).toBe(2000);
    const even = compare([1000, 9000, 2000, 4000].map((v) => order("Shop A", [line()], { orderTotal: v })));
    // sorted 1000 2000 4000 9000: (2000 + 4000) / 2
    expect(seller(even, "shop a").medianOrderValue).toBe(3000);
  });

  it("no order with a value: no mean, no median, no share (null, not 0)", () => {
    const r = compare([order("Shop A", [line({ unitPrice: null })])]);
    const s = seller(r, "shop a");
    expect(s.meanOrderValue).toBeNull();
    expect(s.medianOrderValue).toBeNull();
    expect(s.spendShare).toBeNull();
    expect(s.spend).toBe(0);
  });
});

describe("shipping, discount and their shares", () => {
  it("the shipping ratio is shipping over list value, the discount ratio discount over list value, per priced line", () => {
    // list 6000 + 4000 = 10000; shipping 500 + 0; discount 0 + 400
    const r = compare([
      order("Shop A", [line({ unitPrice: 6000, shippingPerSpool: 500 })]),
      order("Shop A", [line({ unitPrice: 4000, discountPerSpool: 400 })]),
    ]);
    const s = seller(r, "shop a");
    expect(s.shippingRatio).toBeCloseTo(500 / 10000, 9);
    expect(s.discountRatio).toBeCloseTo(400 / 10000, 9);
    expect(s.discountedOrderShare).toBeCloseTo(0.5, 9);
  });

  it("no priced line: no ratios (null), and no discounted orders is 0", () => {
    const s = seller(compare([order("Shop A", [line({ unitPrice: null })])]), "shop a");
    expect(s.shippingRatio).toBeNull();
    expect(s.discountRatio).toBeNull();
    expect(s.discountedOrderShare).toBe(0);
  });

  it("a price of 0 does not divide by zero", () => {
    const s = seller(compare([order("Shop A", [line({ unitPrice: 0, shippingPerSpool: 300 })])]), "shop a");
    expect(s.shippingRatio).toBeNull();
  });
});

describe("the purchase frequency", () => {
  it("first, last and the mean days between the dated orders, in calendar days", () => {
    // 2026-12-01, 2026-12-11, 2027-01-10: gaps 10 and 30, the mean is 20
    const r = compare([
      order("Shop A", [line()], { purchasedAt: "2026-12-11" }),
      order("Shop A", [line()], { purchasedAt: "2027-01-10" }),
      order("Shop A", [line()], { purchasedAt: "2026-12-01" }),
    ]);
    const s = seller(r, "shop a");
    expect(s.firstOrderOn).toBe("2026-12-01");
    expect(s.lastOrderOn).toBe("2027-01-10");
    expect(s.meanDaysBetweenOrders).toBe(20);
  });

  it("under two dated orders there is no gap; an undated order does not count as a date", () => {
    const one = seller(compare([order("Shop A", [line()])]), "shop a");
    expect(one.meanDaysBetweenOrders).toBeNull();
    const undated = seller(compare([order("Shop A", [line()]), order("Shop A", [line()], { purchasedAt: null })]), "shop a");
    expect(undated.orders).toBe(2);
    expect(undated.meanDaysBetweenOrders).toBeNull();
    expect(undated.firstOrderOn).toBe("2026-12-01");
  });

  it("the dates are calendar days: a leap day counts, an impossible date is no date", () => {
    expect(dayNumber("2024-03-01")! - dayNumber("2024-02-28")!).toBe(2);
    expect(dayNumber("2026-03-01")! - dayNumber("2026-02-28")!).toBe(1);
    expect(dayNumber("2026-02-31")).toBeNull();
    expect(dayNumber("not a date")).toBeNull();
    expect(dayNumber("2026-12-01T23:30:00+05:00")).toBe(dayNumber("2026-12-01"));
    expect(dayNumber(null)).toBeNull();
  });
});

describe("the delivery time", () => {
  it("is the mean of the known day pairs, with the spools it is known for next to it", () => {
    // 3 spools in all, delivery known for 2: 4 and 8 days, the mean 6
    const r = compare([order("Shop A", [line({ spoolCount: 2, deliveryDays: [4, 8] }), line({ spoolCount: 1 })])]);
    const s = seller(r, "shop a");
    expect(s.meanDeliveryDays).toBe(6);
    expect(s.deliverySpoolsKnown).toBe(2);
    expect(s.deliverySpoolsTotal).toBe(3);
  });

  it("no known pair: null and a coverage of 0 of N, not 0 days", () => {
    const s = seller(compare([order("Shop A", [line({ spoolCount: 2 })])]), "shop a");
    expect(s.meanDeliveryDays).toBeNull();
    expect(s.deliverySpoolsKnown).toBe(0);
    expect(s.deliverySpoolsTotal).toBe(2);
  });

  it("a pair needs both dates, and a receipt before the purchase is no delivery time", () => {
    expect(deliveryDays("2026-12-01", "2026-12-05")).toBe(4);
    expect(deliveryDays("2026-12-01", "2026-12-01")).toBe(0);
    expect(deliveryDays("2026-12-01", null)).toBeNull();
    expect(deliveryDays(null, "2026-12-05")).toBeNull();
    expect(deliveryDays("2026-12-05", "2026-12-01")).toBeNull();
  });
});

describe("the orders in scope: currency, period, demo", () => {
  it("another currency is left out and counted, never converted or mixed into a figure", () => {
    const r = compare([
      order("Shop A", [line({ unitPrice: 6000 })]),
      order("Shop A", [line({ unitPrice: 20 })], { currency: "EUR" }),
      order("Shop B", [line({ unitPrice: 30 })], { currency: "EUR" }),
    ]);
    expect(r.excluded.otherCurrency).toBe(2);
    expect(r.totals.orders).toBe(1);
    expect(r.sellers).toHaveLength(1);
    expect(seller(r, "shop a").kgCost?.costPerKg).toBeCloseTo(6000, 6);
    // the same file read in the other currency sees the other orders only
    const eur = compare([order("Shop A", [line({ unitPrice: 6000 })]), order("Shop A", [line({ unitPrice: 20 })], { currency: "EUR" })], {
      currency: "EUR",
    });
    expect(eur.totals.spend).toBeCloseTo(20, 9);
    expect(eur.excluded.otherCurrency).toBe(1);
  });

  it("the period is inclusive on both ends; the day before and after are out", () => {
    const orders = ["2026-11-30", "2026-12-01", "2026-12-15", "2026-12-31", "2027-01-01"].map((d) =>
      order("Shop A", [line()], { purchasedAt: d }),
    );
    const r = compare(orders, { from: "2026-12-01", to: "2026-12-31" });
    expect(r.totals.orders).toBe(3);
    // a period that cuts is not an exclusion of the kinds counted in `excluded`
    expect(r.excluded).toEqual({ otherCurrency: 0, undated: 0, demo: 0 });
    // open ends
    expect(compare(orders, { from: "2026-12-15" }).totals.orders).toBe(3);
    expect(compare(orders, { to: "2026-12-01" }).totals.orders).toBe(2);
  });

  it("with a period set an undated order is left out and counted; with none it stays in", () => {
    const orders = [order("Shop A", [line()], { purchasedAt: null }), order("Shop A", [line()], { purchasedAt: "free text" })];
    const all = compare(orders);
    expect(all.totals.orders).toBe(2);
    expect(all.excluded.undated).toBe(0);
    const cut = compare(orders, { from: "2026-01-01" });
    expect(cut.totals.orders).toBe(0);
    expect(cut.excluded.undated).toBe(2);
  });

  it("a demo order is left out and counted unless asked for", () => {
    const orders = [order("Shop A", [line()]), order("Shop A", [line()], { isDemo: true })];
    const r = compare(orders);
    expect(r.totals.orders).toBe(1);
    expect(r.excluded.demo).toBe(1);
    expect(compare(orders, { includeDemo: true }).totals.orders).toBe(2);
  });

  it("every order lands in exactly one bucket: in scope or one of the excluded ones", () => {
    const orders = [
      order("Shop A", [line()]),
      order("Shop A", [line()], { isDemo: true }),
      order("Shop A", [line()], { currency: "EUR" }),
      order("Shop A", [line()], { purchasedAt: null }),
    ];
    const r = compare(orders, { from: "2026-01-01" });
    expect(r.totals.orders + r.excluded.demo + r.excluded.otherCurrency + r.excluded.undated).toBe(orders.length);
  });

  it("an empty input is an empty answer, not an error", () => {
    const r = compare([]);
    expect(r.sellers).toEqual([]);
    expect(r.comparison).toEqual([]);
    expect(r.totals).toEqual({ orders: 0, spend: 0, ordersWithValue: 0 });
  });
});

describe("the comparison: one material, at least two sellers, ranked from three orders", () => {
  /** n orders of one PLA line at `price` for a seller */
  const orders = (name: string, n: number, price: number, family = "PLA") =>
    Array.from({ length: n }, () => order(name, [line({ unitPrice: price, materialFamily: family })]));

  it("the cheapest ranked seller of a material is named; the order of the cells is by cost", () => {
    const r = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 3, 8000), ...orders("Shop C", 3, 8500)]);
    expect(r.comparison).toHaveLength(1);
    const row = r.comparison[0]!;
    expect(row.label).toBe("PLA");
    expect(row.cells.map((c) => c.sellerKey)).toEqual(["shop b", "shop c", "shop a"]);
    expect(row.cheapestKey).toBe("shop b");
  });

  it("a seller under the minimum is shown unranked and is never the cheapest, however cheap", () => {
    expect(MIN_RANKED_ORDERS).toBe(3);
    const r = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 3, 8000), ...orders("Shop C", 2, 1000)]);
    const row = r.comparison[0]!;
    const c = row.cells.find((x) => x.sellerKey === "shop c")!;
    expect(c.ranked).toBe(false);
    expect(row.cells[0]?.sellerKey).toBe("shop c");
    expect(row.cheapestKey).toBe("shop b");
    expect(seller(r, "shop c").ranked).toBe(false);
    expect(seller(r, "shop b").ranked).toBe(true);
  });

  it("the boundary: 2 orders is not ranked, 3 is", () => {
    const two = compare([...orders("Shop A", 2, 9000), ...orders("Shop B", 3, 8000)]);
    expect(seller(two, "shop a").ranked).toBe(false);
    const three = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 3, 8000)]);
    expect(seller(three, "shop a").ranked).toBe(true);
  });

  it("fewer than two ranked sellers in a group: the cells show, but nobody is the cheapest", () => {
    const r = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 1, 8000)]);
    expect(r.comparison[0]?.cells).toHaveLength(2);
    expect(r.comparison[0]?.cheapestKey).toBeNull();
  });

  it("a material only one seller delivered is no comparison row", () => {
    const r = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 3, 8000), ...orders("Shop A", 1, 20000, "PETG")]);
    expect(r.comparison.map((x) => x.label)).toEqual(["PLA"]);
  });

  it("materials are not mixed: a shop that sells only a dear material is not compared on it with a cheap one", () => {
    // Shop A sells only PETG at 20000, Shop B only PLA at 6000: no row has two sellers
    const r = compare([...orders("Shop A", 3, 20000, "PETG"), ...orders("Shop B", 3, 6000, "PLA")]);
    expect(r.comparison).toEqual([]);
    // each still has its own all-material figure
    expect(seller(r, "shop a").kgCost?.costPerKg).toBeCloseTo(20000, 6);
    expect(seller(r, "shop b").kgCost?.costPerKg).toBeCloseTo(6000, 6);
  });

  it("a seller with no kg figure in the group (no weight) has no cell, so the group may fall below two", () => {
    const r = compare([...orders("Shop A", 3, 9000), ...Array.from({ length: 3 }, () => order("Shop B", [line({ unitWeightG: null })]))]);
    expect(r.comparison).toEqual([]);
  });

  it("the per-profile view groups by profile id, with the profile label", () => {
    const a = (n: string, id: number, price: number) =>
      order(n, [line({ profileId: id, unitPrice: price, profileLabel: `Profile ${id}` })]);
    const r = compare([a("Shop A", 1, 9000), a("Shop B", 1, 8000), a("Shop A", 2, 7000), a("Shop B", 2, 7500)], { by: "profile" });
    expect(r.comparison.map((x) => x.groupKey)).toEqual(["1", "2"]);
    expect(r.comparison.map((x) => x.label)).toEqual(["Profile 1", "Profile 2"]);
    // by material the same input is one PLA group
    expect(compare([a("Shop A", 1, 9000), a("Shop B", 1, 8000)]).comparison[0]?.groupKey).toBe("PLA");
  });

  it("a cell counts the seller's orders that have a line in the group, not the lines", () => {
    const r = compare([order("Shop A", [line(), line()]), ...orders("Shop B", 1, 8000)]);
    const a = r.comparison[0]!.cells.find((c) => c.sellerKey === "shop a")!;
    expect(a.orders).toBe(1);
    expect(a.kgCost.itemsUsed).toBe(2);
  });

  it("there is no combined score on any seller", () => {
    const r = compare([...orders("Shop A", 3, 9000), ...orders("Shop B", 3, 8000)]);
    const keys = Object.keys(seller(r, "shop a"));
    expect(keys.some((k) => /score|rank(ing)?Value|rating/i.test(k))).toBe(false);
  });
});

describe("the reader: the model over real purchases", () => {
  let sku = 0;
  const db = () => getDb();
  const item = (profileId: number, unitPrice: number | null, quantity = 1) => ({
    profileId,
    quantity,
    unitPrice,
    variant: null,
    shippingShare: null,
    discountShare: null,
  });
  const buy = (over: Record<string, unknown>) =>
    createPurchase({
      purchasedAt: "2026-12-01",
      seller: "Shop A",
      orderReference: null,
      currency: HUF,
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual" as const,
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [],
      ...over,
    });
  const mk = (over: Record<string, unknown> = {}) => {
    sku += 1;
    return createProfile(profile({ sku: `SUP-${sku}`, ...over }));
  };

  beforeEach(() => {
    db().delete(schema.spoolEvents).run();
    db().delete(schema.spools).run();
    db().delete(schema.prints).run();
    db().delete(schema.purchaseItems).run();
    db().delete(schema.purchases).run();
  });

  it("the shipping total is split over the spools by the one app-wide rule and shows in the cost per kg", () => {
    const p = mk({ netWeightG: 1000 });
    // 2 spools at 6000, shipping 1000 for the order: 500 per spool, 6500 per kg
    buy({ shippingTotal: 1000, items: [item(p, 6000, 2)] });
    const r = supplierComparison();
    const s = seller(r, "shop a");
    expect(s.kgCost?.listPerKg).toBeCloseTo(6000, 6);
    expect(s.kgCost?.shippingPerKg).toBeCloseTo(500, 6);
    expect(s.kgCost?.costPerKg).toBeCloseTo(6500, 6);
    expect(s.kgCost?.kg).toBeCloseTo(2, 9);
    expect(s.shippingRatio).toBeCloseTo(1000 / 12000, 9);
  });

  it("the discount total is split by value; the cost per kg falls by it", () => {
    const p = mk({ netWeightG: 1000 });
    // 1 spool at 10000, discount 1500: 8500 per kg
    buy({ discountTotal: 1500, items: [item(p, 10000)] });
    const s = seller(supplierComparison(), "shop a");
    expect(s.kgCost?.costPerKg).toBeCloseTo(8500, 6);
    expect(s.discountedOrderShare).toBe(1);
  });

  it("the weight is the spool's initial weight; the profile's net weight is the fallback", () => {
    const p = mk({ netWeightG: 1000 });
    const noWeight = mk({ netWeightG: null });
    buy({ items: [item(p, 6000)] });
    // a profile without a net weight: the spool is created with no initial weight either, so the line has no weight at all
    buy({ items: [item(noWeight, 5000)] });
    const k = seller(supplierComparison(), "shop a").kgCost;
    expect(k?.itemsTotal).toBe(2);
    expect(k?.itemsUsed).toBe(1);
    expect(k?.costPerKg).toBeCloseTo(6000, 6);
    // the initial weight of the spool wins over the profile: set it on the stored spool, the model reads it
    const spool = db().select().from(schema.spools).all()[0]!;
    db().update(schema.spools).set({ initialWeightG: 500 }).where(eq(schema.spools.id, spool.id)).run();
    expect(seller(supplierComparison(), "shop a").kgCost?.costPerKg).toBeCloseTo(12000, 6);
  });

  it("a spool with no initial weight, or a line whose spools are gone, falls back to the profile's net weight", () => {
    const p = mk({ netWeightG: 800 });
    buy({ items: [item(p, 8000)] });
    db().update(schema.spools).set({ initialWeightG: null }).run();
    // 8000 per 0.8 kg
    expect(seller(supplierComparison(), "shop a").kgCost?.costPerKg).toBeCloseTo(10000, 6);
    db().delete(schema.spools).run();
    expect(seller(supplierComparison(), "shop a").kgCost?.costPerKg).toBeCloseTo(10000, 6);
    expect(seller(supplierComparison(), "shop a").deliverySpoolsTotal).toBe(0);
  });

  it("the delivery time comes from the purchase date and the spools' received date, with the coverage", () => {
    const p = mk();
    buy({ purchasedAt: "2026-12-01", receivedAt: "2026-12-06", items: [item(p, 6000, 2)] });
    buy({ purchasedAt: "2026-12-10", receivedAt: null, items: [item(p, 6000)] });
    const s = seller(supplierComparison(), "shop a");
    // 2 spools received after 5 days, 1 spool with no received date
    expect(s.meanDeliveryDays).toBe(5);
    expect(s.deliverySpoolsKnown).toBe(2);
    expect(s.deliverySpoolsTotal).toBe(3);
  });

  it("an edited purchase shows at once: nothing is stored", () => {
    const p = mk();
    buy({ items: [item(p, 6000)] });
    expect(seller(supplierComparison(), "shop a").kgCost?.costPerKg).toBeCloseTo(6000, 6);
    db().update(schema.purchaseItems).set({ unitPrice: 7000 }).run();
    expect(seller(supplierComparison(), "shop a").kgCost?.costPerKg).toBeCloseTo(7000, 6);
    db().update(schema.purchases).set({ seller: "  SHOP a" }).run();
    expect(supplierComparison().sellers.map((x) => x.key)).toEqual(["shop a"]);
  });

  it("the currency defaults to the system currency: an order in another one is counted, not mixed in", () => {
    const p = mk();
    buy({ items: [item(p, 6000)] });
    // createPurchase refuses another currency than the system one; an imported file can still hold it, so it is written as an import would
    buy({ orderReference: "EUR-1", items: [item(p, 20)] });
    db().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.orderReference, "EUR-1")).run();
    const r = supplierComparison({ currency: HUF });
    expect(r.totals.orders).toBe(1);
    expect(r.excluded.otherCurrency).toBe(1);
    expect(supplierComparison({ currency: "EUR" }).totals.spend).toBeCloseTo(20, 9);
  });

  it("a demo purchase is left out by default", () => {
    const p = mk();
    buy({ items: [item(p, 6000)] });
    db().update(schema.purchases).set({ isDemo: true }).run();
    expect(supplierComparison({ currency: HUF }).totals.orders).toBe(0);
    expect(supplierComparison({ currency: HUF, includeDemo: true }).totals.orders).toBe(1);
  });

  it("an empty database gives an empty comparison", () => {
    const r = supplierComparison({ currency: HUF });
    expect(r.sellers).toEqual([]);
    expect(r.totals.orders).toBe(0);
  });

  it("two sellers, one material, three orders each: the model names the cheaper one", () => {
    const p = mk({ materialFamily: "PETG" });
    for (let n = 0; n < 3; n += 1) {
      buy({ seller: "Shop A", purchasedAt: `2026-11-0${n + 1}`, items: [item(p, 9000)] });
      buy({ seller: "Shop B", purchasedAt: `2026-11-0${n + 1}`, shippingTotal: 500, items: [item(p, 8000)] });
    }
    const r = supplierComparison({ currency: HUF });
    // A: 9000 per kg; B: 8000 + 500 shipping = 8500 per kg
    const row = r.comparison[0]!;
    expect(row.label).toBe("PETG");
    expect(row.cheapestKey).toBe("shop b");
    expect(row.cells.find((c) => c.sellerKey === "shop b")?.kgCost.costPerKg).toBeCloseTo(8500, 6);
    expect(row.cells.find((c) => c.sellerKey === "shop a")?.kgCost.costPerKg).toBeCloseTo(9000, 6);
  });
});
