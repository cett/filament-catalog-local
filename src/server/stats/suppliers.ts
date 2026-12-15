import { eq, isNotNull } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { spoolCost } from "../stock/cost";
import { getSystemCurrency } from "../system-currency";

// The seller comparison ("where is it worth buying?"). A READ model: it computes from the purchases as they are now (seller,
// shipping, discount, date, the lines' unit price and quantity, the spools' weights and dates) and stores nothing, so an edited
// purchase shows at once. It has two parts:
//   - compareSuppliers: a pure function over plain rows (no database), the part the tests pin with hand-computed fixtures;
//   - loadSupplierOrders / supplierComparison: the reader that turns the tables into those rows (bulk queries, no N+1).
//
// The rules that keep the numbers honest:
//   - Nothing is converted. One currency per comparison; a purchase in another currency is left out and counted.
//   - Unknown is never zero. A line without a unit price or without a weight is left out of the per-kg figures and the coverage
//     (items used / items total) says how many were; a delivery time needs both dates known.
//   - There is NO combined score or ranking value: the figures sit side by side and the decision is the user's.
//   - Price per kg is comparable only inside one material (or one profile): a shop that sells premium material would look dear
//     otherwise. The per-seller figure over all materials is informational only (it depends on the product mix).
//   - A seller enters the ranked comparison from MIN_RANKED_ORDERS orders; below that its cells are returned, flagged unranked.

/** A seller needs at least this many orders in the period to be ranked against the others. */
export const MIN_RANKED_ORDERS = 3;

/** One purchase line, as the model reads it. Money is in the order's currency, weights in grams. */
export interface SupplierItem {
  profileId: number;
  /** the material family of the profile (PLA, PETG, ...): the comparison group of the default view */
  materialFamily: string;
  /** the label of the profile, for the per-profile view */
  profileLabel: string;
  quantity: number;
  /** the known unit price; null = unknown */
  unitPrice: number | null;
  /** the shipping and discount per spool as spoolCost rules them (an own share, or the order's total split); null = none known */
  shippingPerSpool: number | null;
  discountPerSpool: number | null;
  /** the weight of one spool of this line (the spools' initial weight, else the profile's net weight); null = unknown */
  unitWeightG: number | null;
  /** how many spools the line has, and the delivery days of those whose purchase date and received date are both known */
  spoolCount: number;
  deliveryDays: number[];
}

export interface SupplierOrder {
  /** free text as typed; null or blank = unknown seller */
  seller: string | null;
  /** the purchase date as stored (YYYY-MM-DD at the start); null = unknown */
  purchasedAt: string | null;
  currency: string;
  /** the total the user entered for the order, if any */
  orderTotal: number | null;
  /** a demo record is left out unless asked for */
  isDemo: boolean;
  items: SupplierItem[];
}

export interface SupplierOptions {
  currency: string;
  /** inclusive bounds on the purchase date (YYYY-MM-DD); both null = all */
  from?: string | null;
  to?: string | null;
  /** the comparison group: the material family (default) or the single profile */
  by?: "material" | "profile";
  minRankedOrders?: number;
  includeDemo?: boolean;
}

/** A cost per kg split into where it comes from: list price + shipping - discount = cost. Null when no line has price and weight. */
export interface KgCost {
  listPerKg: number;
  shippingPerKg: number;
  discountPerKg: number;
  costPerKg: number;
  /** the kilograms behind the figures */
  kg: number;
  /** lines used / lines in scope: the coverage that must be shown next to the figure */
  itemsUsed: number;
  itemsTotal: number;
}

export interface SupplierStats {
  /** the normalised key; null for the unknown-seller row */
  key: string | null;
  /** the most used spelling (ties: the alphabetically first); null for the unknown-seller row */
  name: string | null;
  orders: number;
  /** true from MIN_RANKED_ORDERS orders; the unknown-seller row is never ranked */
  ranked: boolean;
  /** the money paid across the orders whose value is known, and how many orders that is */
  spend: number;
  ordersWithValue: number;
  /** the share of all spend in the period (0..1); null when the period has no spend */
  spendShare: number | null;
  meanOrderValue: number | null;
  medianOrderValue: number | null;
  firstOrderOn: string | null;
  lastOrderOn: string | null;
  /** the mean days between two orders of the dated ones; null under two dated orders */
  meanDaysBetweenOrders: number | null;
  /** over ALL materials: informational, depends on the product mix */
  kgCost: KgCost | null;
  /** shipping / list value over the lines with a price (0..1); null with no priced line */
  shippingRatio: number | null;
  /** discount / list value over the lines with a price (0..1); null with no priced line */
  discountRatio: number | null;
  /** the share of the orders that carry any discount (0..1) */
  discountedOrderShare: number;
  /** the mean delivery days, with the coverage: spools with both dates known / all spools */
  meanDeliveryDays: number | null;
  deliverySpoolsKnown: number;
  deliverySpoolsTotal: number;
}

export interface ComparisonCell {
  sellerKey: string;
  sellerName: string;
  /** the orders of this seller that have a line in the group */
  orders: number;
  /** the seller is ranked (enough orders overall); an unranked cell is shown greyed, never as the cheapest */
  ranked: boolean;
  kgCost: KgCost;
}

export interface ComparisonRow {
  /** the material family, or the profile id as text in the per-profile view */
  groupKey: string;
  label: string;
  cells: ComparisonCell[];
  /** the key of the cheapest ranked cell; null unless at least two ranked sellers have a figure */
  cheapestKey: string | null;
}

export interface SupplierComparison {
  currency: string;
  minRankedOrders: number;
  sellers: SupplierStats[];
  /** only the groups at least two named sellers delivered: a one-seller group is no comparison */
  comparison: ComparisonRow[];
  totals: { orders: number; spend: number; ordersWithValue: number };
  /** what was left out, so the totals are never silently smaller */
  excluded: { otherCurrency: number; undated: number; demo: number };
}

// ---- small helpers -----------------------------------------------------------------------------------------------------

/** The normalised key of a seller: trimmed, inner whitespace collapsed, case folded. Null for an empty one. */
export function sellerKey(seller: string | null): string | null {
  if (seller === null) return null;
  const k = seller.trim().replace(/\s+/g, " ").toLowerCase();
  return k === "" ? null : k;
}

/** The display spelling of a seller: trimmed, inner whitespace collapsed, the case as typed. */
function sellerSpelling(seller: string): string {
  return seller.trim().replace(/\s+/g, " ");
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** The whole days since the epoch of a YYYY-MM-DD (or longer ISO) text, read as a calendar date: no time zone, no clock. */
export function dayNumber(text: string | null): number | null {
  if (text === null) return null;
  const m = DAY_RE.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  // Date.UTC rolls 2026-02-31 over to March: such a date is not a date
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms / 86_400_000;
}

/** The days from the purchase to the receipt, or null when either is unknown or the receipt is before the purchase. */
export function deliveryDays(purchasedAt: string | null, receivedAt: string | null): number | null {
  const a = dayNumber(purchasedAt);
  const b = dayNumber(receivedAt);
  if (a === null || b === null || b < a) return null;
  return b - a;
}

function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, x) => a + x, 0) / xs.length);

/**
 * The money of one order: the total the user entered, else the sum of its lines' effective prices when EVERY line has a price,
 * else unknown (null). A partly priced order has no honest value, so it is counted apart and never added as a smaller number.
 */
function orderValue(o: SupplierOrder): number | null {
  if (o.orderTotal !== null) return o.orderTotal;
  if (o.items.length === 0 || o.items.some((i) => i.unitPrice === null)) return null;
  return o.items.reduce((a, i) => a + ((i.unitPrice as number) + (i.shippingPerSpool ?? 0) - (i.discountPerSpool ?? 0)) * i.quantity, 0);
}

// ---- the per-kg accumulator --------------------------------------------------------------------------------------------

/** Sums of list price, shipping and discount over lines, in two sets: priced lines, and priced lines that also have a weight. */
class Sums {
  pricedList = 0;
  pricedShipping = 0;
  pricedDiscount = 0;
  pricedLines = 0;
  weightedList = 0;
  weightedShipping = 0;
  weightedDiscount = 0;
  kg = 0;
  weightedLines = 0;
  lines = 0;

  add(i: SupplierItem): void {
    this.lines += 1;
    if (i.unitPrice === null || i.quantity <= 0) return;
    const q = i.quantity;
    const ship = (i.shippingPerSpool ?? 0) * q;
    const disc = (i.discountPerSpool ?? 0) * q;
    const list = i.unitPrice * q;
    this.pricedLines += 1;
    this.pricedList += list;
    this.pricedShipping += ship;
    this.pricedDiscount += disc;
    if (i.unitWeightG === null || i.unitWeightG <= 0) return;
    this.weightedLines += 1;
    this.weightedList += list;
    this.weightedShipping += ship;
    this.weightedDiscount += disc;
    this.kg += (i.unitWeightG * q) / 1000;
  }

  /** The cost per kg of the weighted lines: (list + shipping - discount) / kg, the weighted mean and never a mean of means. */
  kgCost(): KgCost | null {
    if (this.weightedLines === 0 || this.kg <= 0) return null;
    const listPerKg = this.weightedList / this.kg;
    const shippingPerKg = this.weightedShipping / this.kg;
    const discountPerKg = this.weightedDiscount / this.kg;
    return {
      listPerKg,
      shippingPerKg,
      discountPerKg,
      costPerKg: listPerKg + shippingPerKg - discountPerKg,
      kg: this.kg,
      itemsUsed: this.weightedLines,
      itemsTotal: this.lines,
    };
  }

  shippingRatio(): number | null {
    return this.pricedLines > 0 && this.pricedList > 0 ? this.pricedShipping / this.pricedList : null;
  }

  discountRatio(): number | null {
    return this.pricedLines > 0 && this.pricedList > 0 ? this.pricedDiscount / this.pricedList : null;
  }
}

// ---- the model ---------------------------------------------------------------------------------------------------------

/** Sellers of the orders in scope, and the groups of the comparison. Pure: the same rows always give the same answer. */
export function compareSuppliers(allOrders: SupplierOrder[], options: SupplierOptions): SupplierComparison {
  const minRanked = options.minRankedOrders ?? MIN_RANKED_ORDERS;
  const by = options.by ?? "material";
  const from = options.from ?? null;
  const to = options.to ?? null;
  const periodSet = from !== null || to !== null;
  const excluded = { otherCurrency: 0, undated: 0, demo: 0 };

  // 1. the orders in scope; each order is counted in exactly one bucket (in scope or one of the excluded ones)
  const orders: SupplierOrder[] = [];
  for (const o of allOrders) {
    if (o.isDemo && !options.includeDemo) {
      excluded.demo += 1;
      continue;
    }
    if (o.currency !== options.currency) {
      excluded.otherCurrency += 1;
      continue;
    }
    if (periodSet) {
      const day = o.purchasedAt === null ? null : dayNumber(o.purchasedAt);
      if (day === null) {
        excluded.undated += 1;
        continue;
      }
      // the text of the date, not a Date: a YYYY-MM-DD compares as text
      const text = (o.purchasedAt as string).slice(0, 10);
      if ((from !== null && text < from) || (to !== null && text > to)) continue;
    }
    orders.push(o);
  }

  // 2. group by the normalised seller (null key = the unknown-seller row)
  const bySeller = new Map<string | null, SupplierOrder[]>();
  for (const o of orders) {
    const k = sellerKey(o.seller);
    const list = bySeller.get(k);
    if (list) list.push(o);
    else bySeller.set(k, [o]);
  }

  const values = (os: SupplierOrder[]): number[] => os.map(orderValue).filter((v): v is number => v !== null);
  const totalSpend = values(orders).reduce((a, v) => a + v, 0);

  const sellers: SupplierStats[] = [];
  for (const [key, os] of bySeller) {
    const sums = new Sums();
    let deliveryKnown = 0;
    let deliveryTotal = 0;
    const days: number[] = [];
    for (const o of os) {
      for (const i of o.items) {
        sums.add(i);
        deliveryTotal += i.spoolCount;
        deliveryKnown += i.deliveryDays.length;
        days.push(...i.deliveryDays);
      }
    }
    const vals = values(os);
    const sortedVals = [...vals].sort((a, b) => a - b);
    const spend = vals.reduce((a, v) => a + v, 0);
    const dates = os
      .map((o) => o.purchasedAt)
      .filter((d): d is string => dayNumber(d) !== null)
      .map((d) => d.slice(0, 10))
      .sort();
    const dayNums = dates.map((d) => dayNumber(d) as number);
    const gap = dayNums.length >= 2 ? ((dayNums[dayNums.length - 1] as number) - (dayNums[0] as number)) / (dayNums.length - 1) : null;
    // the display name: the most used spelling, ties to the alphabetically first
    let name: string | null = null;
    if (key !== null) {
      const counts = new Map<string, number>();
      for (const o of os) {
        const s = sellerSpelling(o.seller as string);
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
      name = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]?.[0] ?? null;
    }
    const discounted = os.filter((o) => o.items.some((i) => (i.discountPerSpool ?? 0) > 0)).length;
    sellers.push({
      key,
      name,
      orders: os.length,
      ranked: key !== null && os.length >= minRanked,
      spend,
      ordersWithValue: vals.length,
      spendShare: totalSpend > 0 ? spend / totalSpend : null,
      meanOrderValue: mean(vals),
      medianOrderValue: median(sortedVals),
      firstOrderOn: dates[0] ?? null,
      lastOrderOn: dates[dates.length - 1] ?? null,
      meanDaysBetweenOrders: gap,
      kgCost: sums.kgCost(),
      shippingRatio: sums.shippingRatio(),
      discountRatio: sums.discountRatio(),
      discountedOrderShare: os.length > 0 ? discounted / os.length : 0,
      meanDeliveryDays: mean(days),
      deliverySpoolsKnown: deliveryKnown,
      deliverySpoolsTotal: deliveryTotal,
    });
  }
  // a stable order: the biggest spend first, the unknown-seller row last, then by name
  sellers.sort((a, b) => {
    if ((a.key === null) !== (b.key === null)) return a.key === null ? 1 : -1;
    if (b.spend !== a.spend) return b.spend - a.spend;
    return (a.name ?? "") < (b.name ?? "") ? -1 : (a.name ?? "") > (b.name ?? "") ? 1 : 0;
  });

  // 3. the comparison: per group, per NAMED seller (the unknown-seller row is no shop to compare)
  const groups = new Map<string, { label: string; perSeller: Map<string, { sums: Sums; orders: Set<SupplierOrder> }> }>();
  for (const [key, os] of bySeller) {
    if (key === null) continue;
    for (const o of os) {
      for (const i of o.items) {
        const groupKey = by === "profile" ? String(i.profileId) : i.materialFamily;
        const label = by === "profile" ? i.profileLabel : i.materialFamily;
        let g = groups.get(groupKey);
        if (!g) groups.set(groupKey, (g = { label, perSeller: new Map() }));
        let cell = g.perSeller.get(key);
        if (!cell) g.perSeller.set(key, (cell = { sums: new Sums(), orders: new Set() }));
        cell.sums.add(i);
        cell.orders.add(o);
      }
    }
  }
  const rankedKeys = new Set(sellers.filter((s) => s.ranked).map((s) => s.key));
  const nameOf = new Map(sellers.map((s) => [s.key, s.name] as const));
  const comparison: ComparisonRow[] = [];
  for (const [groupKey, g] of groups) {
    const cells: ComparisonCell[] = [];
    for (const [key, cell] of g.perSeller) {
      const kgCost = cell.sums.kgCost();
      if (kgCost === null) continue;
      cells.push({ sellerKey: key, sellerName: nameOf.get(key) ?? key, orders: cell.orders.size, ranked: rankedKeys.has(key), kgCost });
    }
    // one seller in a group is no comparison
    if (cells.length < 2) continue;
    cells.sort((a, b) => a.kgCost.costPerKg - b.kgCost.costPerKg || (a.sellerKey < b.sellerKey ? -1 : 1));
    const rankedCells = cells.filter((c) => c.ranked);
    comparison.push({
      groupKey,
      label: g.label,
      cells,
      cheapestKey: rankedCells.length >= 2 ? (rankedCells[0] as ComparisonCell).sellerKey : null,
    });
  }
  comparison.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));

  return {
    currency: options.currency,
    minRankedOrders: minRanked,
    sellers,
    comparison,
    totals: { orders: orders.length, spend: totalSpend, ordersWithValue: values(orders).length },
    excluded,
  };
}

// ---- the reader --------------------------------------------------------------------------------------------------------

/**
 * Every purchase as a SupplierOrder: four bulk queries (purchases, their lines with the profile, the spools of the lines), then
 * the grouping in memory. The per-spool price rule is the one spoolCost holds for the whole app, not a copy of it.
 */
export function loadSupplierOrders(db: DBX = getDb()): SupplierOrder[] {
  const purchases = db.select().from(schema.purchases).all();
  const lines = db
    .select({
      item: schema.purchaseItems,
      materialFamily: schema.materialProfiles.materialFamily,
      brand: schema.materialProfiles.brand,
      productName: schema.materialProfiles.productName,
      colorName: schema.materialProfiles.colorName,
      netWeightG: schema.materialProfiles.netWeightG,
    })
    .from(schema.purchaseItems)
    .innerJoin(schema.materialProfiles, eq(schema.purchaseItems.profileId, schema.materialProfiles.id))
    .all();
  const spoolRows = db
    .select({
      purchaseItemId: schema.spools.purchaseItemId,
      initialWeightG: schema.spools.initialWeightG,
      receivedAt: schema.spools.receivedAt,
    })
    .from(schema.spools)
    .where(isNotNull(schema.spools.purchaseItemId))
    .all();

  const spoolsByItem = new Map<number, { initialWeightG: number | null; receivedAt: string | null }[]>();
  for (const s of spoolRows) {
    const id = s.purchaseItemId as number;
    const list = spoolsByItem.get(id);
    if (list) list.push(s);
    else spoolsByItem.set(id, [s]);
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
    const items: SupplierItem[] = own.map((l) => {
      const c = spoolCost(l.item, p, siblings);
      const spools = spoolsByItem.get(l.item.id) ?? [];
      const known = spools.map((s) => s.initialWeightG).filter((w): w is number => w !== null && w > 0);
      const unitWeightG = known.length > 0 ? (mean(known) as number) : l.netWeightG !== null && l.netWeightG > 0 ? l.netWeightG : null;
      const days = spools.map((s) => deliveryDays(p.purchasedAt, s.receivedAt)).filter((d): d is number => d !== null);
      return {
        profileId: l.item.profileId,
        materialFamily: l.materialFamily,
        profileLabel: [l.brand, l.productName, l.colorName].filter((x): x is string => !!x).join(" "),
        quantity: l.item.quantity,
        unitPrice: l.item.unitPrice,
        shippingPerSpool: c.shippingPerSpool,
        discountPerSpool: c.discountPerSpool,
        unitWeightG,
        spoolCount: spools.length,
        deliveryDays: days,
      };
    });
    return { seller: p.seller, purchasedAt: p.purchasedAt, currency: p.currency, orderTotal: p.orderTotal, isDemo: p.isDemo, items };
  });
}

/** The comparison over the database; the currency defaults to the system currency (nothing is converted). */
export function supplierComparison(options: Partial<SupplierOptions> = {}, db: DBX = getDb()): SupplierComparison {
  return compareSuppliers(loadSupplierOrders(db), { ...options, currency: options.currency ?? getSystemCurrency(db) });
}
