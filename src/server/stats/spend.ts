import { eq } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { spoolCost } from "../stock/cost";
import { addMonths } from "./forecast";
import type { UsageRow } from "./usage";

// The spend side of the cost statistics: what was PAID for purchases (cash flow), as against what was used up (the cost of the
// prints, see usage.ts) and what is on the shelf (see stock-value.ts). The three are never one number: a 10-spool sale is a big
// spend and a small cost, it is stock growth.
//
// A READ model: it computes from the purchases as they are now and stores nothing, so an edited purchase shows at once (the
// cost of a print, by contrast, is frozen when the print is recorded). Two parts:
//   - pure functions over plain rows (monthlySpend, spendSummary, acquisitionTrend, purchaseVsUsage), pinned by the tests;
//   - loadSpendOrders, the reader that turns the tables into those rows (bulk queries, no N+1).
//
// Rules shared by every function here:
//   - The value of an order is the total the user entered; else, when EVERY line has a price, the sum of the lines' effective
//     prices (spoolCost: unit price + shipping share - discount share); else unknown. A partly priced order has no honest
//     value, so it is counted apart and never added as a smaller number.
//   - Unknown is never zero: a line without a price or a weight is left out of the per-kg figures and counted.
//   - Sums are sum over sum (a price per kg is Σ cost / Σ kg, never a mean of means).
//   - Months come from the text of the purchase date (YYYY-MM-DD): no time zone, no clock. The running month is an argument.
//   - Nothing is converted: one currency per call, other currencies are counted. Demo purchases are left out as soon as there is
//     a real one, and counted.
//   - Display rounding is the caller's: everything here is full precision.

/** One purchase line, as the model reads it. Money is in the order's currency, weights in grams. */
export interface SpendItem {
  materialFamily: string;
  quantity: number;
  /** the known unit price; null = unknown */
  unitPrice: number | null;
  /** the shipping and discount per spool as spoolCost rules them; null = none known */
  shippingPerSpool: number | null;
  discountPerSpool: number | null;
  /** the weight of one spool of this line (the spools' initial weight, else the profile's net weight); null = unknown */
  unitWeightG: number | null;
}

export interface SpendOrder {
  purchaseId: number;
  /** the purchase date as stored (YYYY-MM-DD at the start); null = unknown */
  purchasedAt: string | null;
  currency: string;
  /** the total the user entered for the order, if any */
  orderTotal: number | null;
  isDemo: boolean;
  items: SpendItem[];
}

/** What a set of orders adds up to. `spend` is over the orders whose value is known, `unknownValueOrders` is the rest. */
export interface SpendTotals {
  orders: number;
  /** the money paid: Σ order values, over the orders with a known value */
  spend: number;
  ordersWithValue: number;
  /** orders with no honest value (no entered total and a line without a price) */
  unknownValueOrders: number;
  /** of the orders with a value, how many rest on the total the user entered (the rest on the lines) */
  enteredOrders: number;
  /** Σ shipping and Σ discount over the lines (the spoolCost split, no known shipping = 0), shown beside the spend */
  shipping: number;
  discount: number;
  /** Σ unit price x quantity over the priced lines */
  list: number;
  /** spools bought, over all lines */
  spools: number;
}

const emptyTotals = (): SpendTotals => ({
  orders: 0,
  spend: 0,
  ordersWithValue: 0,
  unknownValueOrders: 0,
  enteredOrders: 0,
  shipping: 0,
  discount: 0,
  list: 0,
  spools: 0,
});

/** The value of one order and what it rests on; null value when unknown. */
export function orderValue(o: SpendOrder): { value: number | null; entered: boolean } {
  if (o.orderTotal !== null) return { value: o.orderTotal, entered: true };
  if (o.items.length === 0 || o.items.some((i) => i.unitPrice === null)) return { value: null, entered: false };
  const value = o.items.reduce(
    (a, i) => a + ((i.unitPrice as number) + (i.shippingPerSpool ?? 0) - (i.discountPerSpool ?? 0)) * i.quantity,
    0,
  );
  return { value, entered: false };
}

function addOrder(t: SpendTotals, o: SpendOrder): void {
  const { value, entered } = orderValue(o);
  t.orders += 1;
  if (value === null) t.unknownValueOrders += 1;
  else {
    t.spend += value;
    t.ordersWithValue += 1;
    if (entered) t.enteredOrders += 1;
  }
  for (const i of o.items) {
    t.shipping += (i.shippingPerSpool ?? 0) * i.quantity;
    t.discount += (i.discountPerSpool ?? 0) * i.quantity;
    if (i.unitPrice !== null) t.list += i.unitPrice * i.quantity;
    t.spools += i.quantity;
  }
}

const totalsOf = (orders: SpendOrder[]): SpendTotals => {
  const t = emptyTotals();
  for (const o of orders) addOrder(t, o);
  return t;
};

const MONTH_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** The YYYY-MM of a purchase date text, read as a calendar date; null for no date, free text or an impossible month or day. */
export function monthOf(purchasedAt: string | null): string | null {
  if (purchasedAt === null) return null;
  const m = MONTH_RE.exec(purchasedAt);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // month 0 or 13, day 0 or Feb 30 are no dates: Date.UTC rolls them into another month, so comparing the month back catches all
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCMonth() !== mo - 1) return null;
  return `${m[1]}-${m[2]}`;
}

/** The orders in scope: one currency, demo left out when a real order exists. Each order lands in exactly one bucket. */
function scope(all: SpendOrder[], currency: string): { orders: SpendOrder[]; excluded: { otherCurrency: number; demo: number } } {
  const hasReal = all.some((o) => !o.isDemo);
  const excluded = { otherCurrency: 0, demo: 0 };
  const orders: SpendOrder[] = [];
  for (const o of all) {
    if (hasReal && o.isDemo) {
      excluded.demo += 1;
      continue;
    }
    if (o.currency !== currency) {
      excluded.otherCurrency += 1;
      continue;
    }
    orders.push(o);
  }
  return { orders, excluded };
}

// ---- spend by month -------------------------------------------------------------------------------------------------------

export interface SpendMonth extends SpendTotals {
  /** YYYY-MM of the purchase date */
  month: string;
}

export interface MonthlySpend {
  currency: string;
  /** one point per month that has orders, in month order; fillMonths adds the empty ones */
  months: SpendMonth[];
  /** the orders with no usable date: not in any month, counted here */
  undated: SpendTotals;
  /** all orders in scope, dated or not: the months and the undated ones add up to it */
  total: SpendTotals;
  excluded: { otherCurrency: number; demo: number };
}

/** The spend by month of the purchase date. The running month is a month like any other here: a payment made is made. */
export function monthlySpend(all: SpendOrder[], currency: string): MonthlySpend {
  const { orders, excluded } = scope(all, currency);
  const byMonth = new Map<string, SpendOrder[]>();
  const undated: SpendOrder[] = [];
  for (const o of orders) {
    const month = monthOf(o.purchasedAt);
    if (month === null) {
      undated.push(o);
      continue;
    }
    const list = byMonth.get(month);
    if (list) list.push(o);
    else byMonth.set(month, [o]);
  }
  const months = [...byMonth.keys()].sort().map((month) => ({ month, ...totalsOf(byMonth.get(month) ?? []) }));
  return { currency, months, undated: totalsOf(undated), total: totalsOf(orders), excluded };
}

/** The series with every month from `from` to `to` (YYYY-MM, both inclusive) present: a month with no order is a known zero. */
export function fillMonths(months: SpendMonth[], from: string, to: string): SpendMonth[] {
  const have = new Map(months.map((m) => [m.month, m] as const));
  const out: SpendMonth[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(have.get(m) ?? { month: m, ...emptyTotals() });
  return out;
}

// ---- the card: this month, this year, and the period before ---------------------------------------------------------------

export interface SpendPeriod extends SpendTotals {
  /** the first and last month of the period, YYYY-MM */
  from: string;
  to: string;
}

export interface SpendSummary {
  currency: string;
  /** the running month, and the one before it */
  month: SpendPeriod;
  previousMonth: SpendPeriod;
  /** January to the running month, and the same span of the year before */
  yearToDate: SpendPeriod;
  previousYearToDate: SpendPeriod;
  /** how much the spend changed against the period before, as a ratio (0.25 = 25 % more); null when the earlier spend is 0 (no base) */
  monthChange: number | null;
  yearChange: number | null;
  /**
   * true when the ratio rests on complete figures: no order of either period has an unknown value. When false the spend of
   * that period is only its known part, so the ratio is a rough figure (it can over- or understate the change) and the
   * caller should not show it as an exact percentage.
   */
  monthChangeComplete: boolean;
  yearChangeComplete: boolean;
  undated: number;
  excluded: { otherCurrency: number; demo: number };
}

/** The change against the period before as a ratio; null when the earlier spend is 0 (no base to divide by). Completeness is a separate flag. */
const change = (now: number, before: number): number | null => (before > 0 ? (now - before) / before : null);

/**
 * The spend of the running month and of the year so far, each against the period before it. `now` is the running month
 * (YYYY-MM). The running month is in the figures (it is money paid), so a comparison with a full month before it is a part
 * against a whole: the caller labels it. The shipping and discount ride in the totals, so the card can show them.
 */
export function spendSummary(all: SpendOrder[], now: string, currency: string): SpendSummary {
  const { orders, excluded } = scope(all, currency);
  const inRange = (from: string, to: string): SpendPeriod => {
    const picked = orders.filter((o) => {
      const m = monthOf(o.purchasedAt);
      return m !== null && m >= from && m <= to;
    });
    return { from, to, ...totalsOf(picked) };
  };
  const year = now.slice(0, 4);
  const lastYear = String(Number(year) - 1).padStart(4, "0");
  const monthPart = now.slice(5, 7);
  const month = inRange(now, now);
  const previousMonth = inRange(addMonths(now, -1), addMonths(now, -1));
  const yearToDate = inRange(`${year}-01`, now);
  const previousYearToDate = inRange(`${lastYear}-01`, `${lastYear}-${monthPart}`);
  return {
    currency,
    month,
    previousMonth,
    yearToDate,
    previousYearToDate,
    monthChange: change(month.spend, previousMonth.spend),
    yearChange: change(yearToDate.spend, previousYearToDate.spend),
    monthChangeComplete: month.unknownValueOrders === 0 && previousMonth.unknownValueOrders === 0,
    yearChangeComplete: yearToDate.unknownValueOrders === 0 && previousYearToDate.unknownValueOrders === 0,
    undated: orders.filter((o) => monthOf(o.purchasedAt) === null).length,
    excluded,
  };
}

// ---- the acquisition price per kg ----------------------------------------------------------------------------------------

export interface KgPoint {
  materialFamily: string;
  /** YYYY-MM of the purchase date */
  month: string;
  /** (list + shipping - discount) / kg, over the priced and weighed lines of the material in the month */
  costPerKg: number;
  listPerKg: number;
  shippingPerKg: number;
  discountPerKg: number;
  kg: number;
  /** lines used / lines in scope: the coverage that must be shown beside the figure */
  itemsUsed: number;
  itemsTotal: number;
}

/** Sums over lines: list, shipping and discount of the priced and weighed lines, their kilograms, and the line counts. */
class KgSums {
  list = 0;
  shipping = 0;
  discount = 0;
  kg = 0;
  used = 0;
  total = 0;

  add(i: SpendItem): void {
    this.total += 1;
    if (i.unitPrice === null || i.quantity <= 0 || i.unitWeightG === null || i.unitWeightG <= 0) return;
    this.used += 1;
    this.list += i.unitPrice * i.quantity;
    this.shipping += (i.shippingPerSpool ?? 0) * i.quantity;
    this.discount += (i.discountPerSpool ?? 0) * i.quantity;
    this.kg += (i.unitWeightG * i.quantity) / 1000;
  }

  point(materialFamily: string, month: string): KgPoint | null {
    if (this.used === 0 || this.kg <= 0) return null;
    return {
      materialFamily,
      month,
      costPerKg: (this.list + this.shipping - this.discount) / this.kg,
      listPerKg: this.list / this.kg,
      shippingPerKg: this.shipping / this.kg,
      discountPerKg: this.discount / this.kg,
      kg: this.kg,
      itemsUsed: this.used,
      itemsTotal: this.total,
    };
  }
}

export interface AcquisitionTrend {
  currency: string;
  /** one point per material and month that has a priced and weighed line, ordered by material then month */
  points: KgPoint[];
  /** the dated lines with no usable figure (no price or no weight in the material and month): counted, not in any point */
  linesWithoutFigure: number;
  undatedOrders: number;
  excluded: { otherCurrency: number; demo: number };
}

/** The purchase price per kg by material and purchase month. Compared only inside one material: a shop of dear material is not dear. */
export function acquisitionTrend(all: SpendOrder[], currency: string): AcquisitionTrend {
  const { orders, excluded } = scope(all, currency);
  const groups = new Map<string, KgSums>();
  let undatedOrders = 0;
  for (const o of orders) {
    const month = monthOf(o.purchasedAt);
    if (month === null) {
      undatedOrders += 1;
      continue;
    }
    for (const i of o.items) {
      const key = `${i.materialFamily}\u0000${month}`;
      let s = groups.get(key);
      if (!s) groups.set(key, (s = new KgSums()));
      s.add(i);
    }
  }
  const points: KgPoint[] = [];
  let linesWithoutFigure = 0;
  for (const [key, s] of groups) {
    const [materialFamily, month] = key.split("\u0000") as [string, string];
    const p = s.point(materialFamily, month);
    if (p) points.push(p);
    linesWithoutFigure += s.total - s.used;
  }
  points.sort((a, b) =>
    a.materialFamily < b.materialFamily ? -1 : a.materialFamily > b.materialFamily ? 1 : a.month < b.month ? -1 : a.month > b.month ? 1 : 0,
  );
  return { currency, points, linesWithoutFigure, undatedOrders, excluded };
}

export interface PriceGap {
  materialFamily: string;
  /** what the material cost per kg to BUY in the period, and what the used kilograms cost per kg (the frozen cost of the prints) */
  purchasePerKg: number;
  usagePerKg: number;
  purchaseKg: number;
  usageKg: number;
  /** the coverage of the purchase side: lines with a price and a weight / all lines of the material bought in the period */
  purchaseItemsUsed: number;
  purchaseItemsTotal: number;
  /** the coverage of the use side: the grams that have a stored cost in the currency / all grams used in the period */
  usageGramsKnown: number;
  usageGramsAll: number;
  /** purchasePerKg - usagePerKg: positive = buying costs more now than what was used cost (the price went up) */
  gapPerKg: number;
  /** gapPerKg / usagePerKg */
  gapRatio: number;
}

/**
 * The price change in one number per material: the acquisition price per kg of the period against the price per kg of what was
 * used in it. The use is priced at the frozen cost of its prints, so the gap is the effect of the price change (and of the mix
 * of old and new spools), not a measurement error. Only materials with both sides in the period have a row; the months are
 * YYYY-MM, both ends inclusive.
 */
export function purchaseVsUsage(all: SpendOrder[], usage: UsageRow[], currency: string, from: string, to: string): PriceGap[] {
  const { orders } = scope(all, currency);
  const buy = new Map<string, KgSums>();
  for (const o of orders) {
    const m = monthOf(o.purchasedAt);
    if (m === null || m < from || m > to) continue;
    for (const i of o.items) {
      let s = buy.get(i.materialFamily);
      if (!s) buy.set(i.materialFamily, (s = new KgSums()));
      s.add(i);
    }
  }
  // the use: stored cost over the grams that HAVE a stored cost in the currency (an unknown cost is not zero, its grams stay out)
  const used = new Map<string, { cost: number; grams: number }>();
  // every gram used in the period, costed or not: the other half of the coverage
  const allGrams = new Map<string, number>();
  for (const r of usage) {
    if (r.month >= from && r.month <= to) allGrams.set(r.materialFamily, (allGrams.get(r.materialFamily) ?? 0) + r.grams);
  }
  for (const r of usage) {
    if (r.month < from || r.month > to || r.costAmount === null || r.costCurrency !== currency) continue;
    const u = used.get(r.materialFamily) ?? { cost: 0, grams: 0 };
    u.cost += r.costAmount;
    u.grams += r.grams;
    used.set(r.materialFamily, u);
  }
  const out: PriceGap[] = [];
  for (const [materialFamily, s] of buy) {
    const p = s.point(materialFamily, from);
    const u = used.get(materialFamily);
    if (!p || !u || u.grams <= 0) continue;
    const usagePerKg = (u.cost / u.grams) * 1000;
    if (usagePerKg <= 0) continue;
    out.push({
      materialFamily,
      purchasePerKg: p.costPerKg,
      usagePerKg,
      purchaseKg: p.kg,
      usageKg: u.grams / 1000,
      purchaseItemsUsed: p.itemsUsed,
      purchaseItemsTotal: p.itemsTotal,
      usageGramsKnown: u.grams,
      // a material with costed grams has at least those grams in the all-grams map
      usageGramsAll: allGrams.get(materialFamily) as number,
      gapPerKg: p.costPerKg - usagePerKg,
      gapRatio: (p.costPerKg - usagePerKg) / usagePerKg,
    });
  }
  return out.sort((a, b) => (a.materialFamily < b.materialFamily ? -1 : a.materialFamily > b.materialFamily ? 1 : 0));
}

// ---- the reader -----------------------------------------------------------------------------------------------------------

const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, x) => a + x, 0) / xs.length);

/**
 * Every purchase as a SpendOrder: bulk queries (purchases, lines with their profile, the spools' weights), grouped in memory.
 * The shipping and discount split is the one spoolCost holds for the whole app, not a copy of it. The weight of a line is the
 * mean initial weight of its spools, else the profile's net weight.
 */
export function loadSpendOrders(db: DBX = getDb()): SpendOrder[] {
  const purchases = db.select().from(schema.purchases).all();
  const lines = db
    .select({
      item: schema.purchaseItems,
      materialFamily: schema.materialProfiles.materialFamily,
      netWeightG: schema.materialProfiles.netWeightG,
    })
    .from(schema.purchaseItems)
    .innerJoin(schema.materialProfiles, eq(schema.purchaseItems.profileId, schema.materialProfiles.id))
    .all();
  const spoolRows = db
    .select({ purchaseItemId: schema.spools.purchaseItemId, initialWeightG: schema.spools.initialWeightG })
    .from(schema.spools)
    .all();
  const weightsByItem = new Map<number, number[]>();
  for (const s of spoolRows) {
    if (s.purchaseItemId === null || s.initialWeightG === null || s.initialWeightG <= 0) continue;
    const list = weightsByItem.get(s.purchaseItemId);
    if (list) list.push(s.initialWeightG);
    else weightsByItem.set(s.purchaseItemId, [s.initialWeightG]);
  }
  const linesByPurchase = new Map<number, typeof lines>();
  for (const l of lines) {
    const list = linesByPurchase.get(l.item.purchaseId);
    if (list) list.push(l);
    else linesByPurchase.set(l.item.purchaseId, [l]);
  }
  return purchases.map((p) => {
    const own = linesByPurchase.get(p.id) ?? [];
    // spoolCost wants the quantity and price of every line of the order to split shipping and discount
    const siblings = own.map((l) => ({ quantity: l.item.quantity, unitPrice: l.item.unitPrice }));
    const items: SpendItem[] = own.map((l) => {
      const c = spoolCost(l.item, p, siblings);
      const fromSpools = mean(weightsByItem.get(l.item.id) ?? []);
      const fallback = l.netWeightG !== null && l.netWeightG > 0 ? l.netWeightG : null;
      return {
        materialFamily: l.materialFamily,
        quantity: l.item.quantity,
        unitPrice: l.item.unitPrice,
        shippingPerSpool: c.shippingPerSpool,
        discountPerSpool: c.discountPerSpool,
        unitWeightG: fromSpools ?? fallback,
      };
    });
    return { purchaseId: p.id, purchasedAt: p.purchasedAt, currency: p.currency, orderTotal: p.orderTotal, isDemo: p.isDemo, items };
  });
}
