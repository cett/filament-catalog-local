import { and, eq, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { spoolStock } from "../catalog";
import { spoolCost } from "../stock/cost";
import { compareEvents, readStatusNote } from "../stock/spool-state";

// The stock side of the cost statistics: what the spools on the shelf are worth, what was lost without a print, and what a
// replacement costs. A READ model: it computes from the spools and their purchases as they are now and stores nothing, so an
// edited purchase shows at once (unlike the cost of a print, which is frozen when the print is recorded).
//
// The parts:
//   - loadStockRows: the spools as plain rows (bulk queries, no N+1), a thrown away one with the day it was thrown away;
//   - stockValue, unassignedUse, priceByProfile, replacementPrices: pure functions over those rows, no database.
//
// Rules shared by every function here:
//   - Sums are sum over sum: a price per gram of a group is Σ price / Σ weight, never a mean of the spools' prices.
//   - Unknown is never zero. A spool with no price, or no known grams, is left out of the value and COUNTED apart.
//   - Nothing is converted. A spool bought in another currency is left out of the sums and counted.
//   - Demo spools are left out as soon as there is a real spool, and counted.
//   - Display rounding is the caller's: everything here is full precision.

/** The statuses of a spool that is still on the shelf. */
export const ACTIVE_STATUSES = ["sealed", "open"] as const;

/** The replacement price of a material is read from this many of its latest purchases. */
export const REPLACEMENT_PURCHASES = 3;

export type StockBasis = "measured" | "estimate" | "nominal" | "unknown";

/** One spool, as the stock model reads it. Money is in the purchase's currency, weights in grams. */
export interface StockRow {
  spoolId: number;
  profileId: number;
  materialFamily: string;
  /** brand, product and colour of the profile, for a table row */
  profileLabel: string;
  status: "sealed" | "open" | "empty" | "discarded";
  /** a discarded spool only: the day of the status event that last moved it there; null = no such event */
  discardedAt: string | null;
  isDemo: boolean;
  initialWeightG: number | null;
  /** the grams on the shelf by the one stock rule of the app (spoolStock), and what that figure rests on */
  stockG: number | null;
  stockBasis: StockBasis;
  /** the stored remaining, and whether it was weighed (measured) or only worked out (estimate) */
  remainingG: number | null;
  remainingOrigin: "measured" | "estimate" | null;
  /** the grams of the spool's print_use events, positive */
  usedG: number;
  purchaseId: number | null;
  /** the purchase date as stored, YYYY-MM-DD at the start; null = unknown */
  purchasedAt: string | null;
  currency: string | null;
  /** the price of THIS spool as spoolCost rules it (unit price + shipping share - discount share); null = unknown */
  price: number | null;
}

/** The price per gram of a spool: its price over its initial weight; null when either is unknown or the weight is not positive. */
export function pricePerG(r: Pick<StockRow, "price" | "initialWeightG">): number | null {
  if (r.price === null || r.initialWeightG === null || r.initialWeightG <= 0) return null;
  return r.price / r.initialWeightG;
}

const isActive = (r: StockRow): boolean => r.status === "sealed" || r.status === "open";

/** The rows to count: demo spools are left out when any real spool exists. */
function inScope(rows: StockRow[]): { rows: StockRow[]; excludedDemo: number } {
  const hasReal = rows.some((r) => !r.isDemo);
  if (!hasReal) return { rows, excludedDemo: 0 };
  const kept = rows.filter((r) => !r.isDemo);
  return { rows: kept, excludedDemo: rows.length - kept.length };
}

// ---- stock value ----------------------------------------------------------------------------------------------------------

export interface MaterialStockValue {
  materialFamily: string;
  /** active spools of the material, all of them */
  spools: number;
  /** the grams of the active spools whose grams are known (the known ones only: unknown is not zero) */
  grams: number;
  /** the value of the spools that have both known grams and a known price in the currency */
  value: number;
  /** the spools the value rests on: known grams and a known price in the currency (0 = the value is unknown, not zero) */
  valuedSpools: number;
  /** the grams the value rests on */
  valuedGrams: number;
  /** the part of the value that rests on an estimated remaining */
  estimatedValue: number;
}

export interface StockValue {
  currency: string;
  /** active (sealed, open) spools in scope */
  activeSpools: number;
  /** the value of the active spools: stock grams x the spool's price per gram, over the spools that have both */
  value: number;
  valuedSpools: number;
  /** how much of the value rests on an estimated remaining (the rest is weighed or the sealed nominal weight) */
  estimatedValue: number;
  estimatedSpools: number;
  /** active spools whose grams are unknown: not in the value */
  unknownStockSpools: number;
  /** active spools with known grams but no known price: not in the value, their grams here */
  unknownPriceSpools: number;
  unknownPriceGrams: number;
  /** active spools bought in another currency: not in the value */
  otherCurrencySpools: number;
  byMaterial: MaterialStockValue[];
  /** the spools thrown away: their remaining value is a loss, not a consumption, so it is a line of its own */
  discarded: { spools: number; value: number; unknownSpools: number };
  /** the same loss by the month of the discard, oldest first, the one with no known month last; it adds up to `discarded` */
  discardedByMonth: DiscardedMonth[];
  excludedDemoSpools: number;
}

export interface DiscardedMonth {
  /** YYYY-MM, or null when the day of the discard is not known */
  month: string | null;
  spools: number;
  /** the remaining grams of the spools that have a known remainder; null when none of the month has one */
  grams: number | null;
  /** null when the value of every spool of the month is unknown */
  value: number | null;
  unknownSpools: number;
}

/**
 * What a thrown away spool took with it: its remaining grams at its own price per gram. The value is unknown with no known
 * grams, no price, or a price in another currency.
 */
function discardedLoss(r: StockRow, currency: string): { grams: number | null; value: number | null } {
  const ppg = pricePerG(r);
  const grams = r.remainingG;
  const known = grams !== null && ppg !== null && (r.currency === null || r.currency === currency);
  return { grams, value: known ? grams * ppg : null };
}

/**
 * The month of a stored event date, or null when there is none or it is not a date. The month must be 01 to 12: an imported
 * date is any text, and the page cannot name a thirteenth month.
 */
const monthOfDay = (day: string | null): string | null =>
  day !== null && /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(day) ? day.slice(0, 7) : null;

/**
 * The value of the shelf. A spool's value is its stock grams times its price per gram, so a sealed spool is worth what it cost
 * and an open one what is left of it. A discarded spool is not stock: its remaining value is reported apart as a loss.
 */
export function stockValue(allRows: StockRow[], currency: string): StockValue {
  const { rows, excludedDemo } = inScope(allRows);
  const out: StockValue = {
    currency,
    activeSpools: 0,
    value: 0,
    valuedSpools: 0,
    estimatedValue: 0,
    estimatedSpools: 0,
    unknownStockSpools: 0,
    unknownPriceSpools: 0,
    unknownPriceGrams: 0,
    otherCurrencySpools: 0,
    byMaterial: [],
    discarded: { spools: 0, value: 0, unknownSpools: 0 },
    discardedByMonth: [],
    excludedDemoSpools: excludedDemo,
  };
  const materials = new Map<string, MaterialStockValue>();
  const discardedMonths = new Map<string | null, DiscardedMonth>();
  for (const r of rows) {
    if (r.status === "discarded") {
      const month = monthOfDay(r.discardedAt);
      let line = discardedMonths.get(month);
      if (!line) discardedMonths.set(month, (line = { month, spools: 0, grams: null, value: null, unknownSpools: 0 }));
      const loss = discardedLoss(r, currency);
      out.discarded.spools += 1;
      line.spools += 1;
      if (loss.grams !== null) line.grams = (line.grams ?? 0) + loss.grams;
      if (loss.value === null) {
        out.discarded.unknownSpools += 1;
        line.unknownSpools += 1;
      } else {
        out.discarded.value += loss.value;
        line.value = (line.value ?? 0) + loss.value;
      }
      continue;
    }
    if (!isActive(r)) continue;
    out.activeSpools += 1;
    let m = materials.get(r.materialFamily);
    if (!m)
      materials.set(
        r.materialFamily,
        (m = { materialFamily: r.materialFamily, spools: 0, grams: 0, value: 0, valuedSpools: 0, valuedGrams: 0, estimatedValue: 0 }),
      );
    m.spools += 1;
    if (r.stockG === null) {
      out.unknownStockSpools += 1;
      continue;
    }
    m.grams += r.stockG;
    const ppg = pricePerG(r);
    if (r.currency !== null && r.currency !== currency && ppg !== null) {
      out.otherCurrencySpools += 1;
      continue;
    }
    if (ppg === null) {
      out.unknownPriceSpools += 1;
      out.unknownPriceGrams += r.stockG;
      continue;
    }
    const v = r.stockG * ppg;
    out.value += v;
    out.valuedSpools += 1;
    m.value += v;
    m.valuedSpools += 1;
    m.valuedGrams += r.stockG;
    if (r.stockBasis === "estimate") {
      out.estimatedValue += v;
      out.estimatedSpools += 1;
      m.estimatedValue += v;
    }
  }
  out.byMaterial = [...materials.values()].sort((a, b) =>
    a.materialFamily < b.materialFamily ? -1 : a.materialFamily > b.materialFamily ? 1 : 0,
  );
  // a YYYY-MM text sorts by date; "~" is after every digit, so the unknown month is last
  out.discardedByMonth = [...discardedMonths.values()].sort((a, b) => ((a.month ?? "~") < (b.month ?? "~") ? -1 : 1));
  return out;
}

// ---- the use that no print explains ---------------------------------------------------------------------------------------

export interface UnassignedSpool {
  spoolId: number;
  profileLabel: string;
  /** initial weight - the grams of the prints - the weighed remainder; negative = the data does not add up */
  grams: number;
  /** grams x the spool's price per gram; null when the price is unknown or in another currency */
  value: number | null;
}

export interface UnassignedUse {
  currency: string;
  /** the spools that can be worked out: a known initial weight and a WEIGHED remainder */
  spoolsChecked: number;
  /** the spools left out: no initial weight, or the remainder was not weighed (an estimate is built from the same prints) */
  spoolsSkipped: number;
  /** the sum of the positive shares: cleaning, drying loss, measuring error, lost material */
  lostGrams: number;
  /** the value of the positive shares whose price is known in the currency, and how many spools that is */
  lostValue: number;
  lostValuedSpools: number;
  /** the spools whose result is negative (more printed than the initial weight less the remainder): a sign of bad data, listed, never netted away */
  negative: UnassignedSpool[];
  /** the positive spools, the biggest loss first */
  spools: UnassignedSpool[];
  excludedDemoSpools: number;
}

/**
 * Per spool: initial weight - Σ print grams - weighed remainder. The result is shown on its own line and is never folded into the
 * cost of the prints. Only a WEIGHED remainder counts: an estimated one is itself the initial weight less the prints, so the
 * difference would be zero by construction and say nothing. A negative result is reported, not hidden and not netted.
 */
export function unassignedUse(allRows: StockRow[], currency: string): UnassignedUse {
  const { rows, excludedDemo } = inScope(allRows);
  const out: UnassignedUse = {
    currency,
    spoolsChecked: 0,
    spoolsSkipped: 0,
    lostGrams: 0,
    lostValue: 0,
    lostValuedSpools: 0,
    negative: [],
    spools: [],
    excludedDemoSpools: excludedDemo,
  };
  for (const r of rows) {
    if (r.initialWeightG === null || r.initialWeightG <= 0 || r.remainingG === null || r.remainingOrigin !== "measured") {
      out.spoolsSkipped += 1;
      continue;
    }
    out.spoolsChecked += 1;
    const grams = r.initialWeightG - r.usedG - r.remainingG;
    // a difference of rounding noise is no finding
    if (Math.abs(grams) < 1e-9) continue;
    const ppg = pricePerG(r);
    const priced = ppg !== null && (r.currency === null || r.currency === currency);
    const entry: UnassignedSpool = {
      spoolId: r.spoolId,
      profileLabel: r.profileLabel,
      grams,
      value: priced ? grams * (ppg as number) : null,
    };
    if (grams < 0) {
      out.negative.push(entry);
      continue;
    }
    out.spools.push(entry);
    out.lostGrams += grams;
    if (entry.value !== null) {
      out.lostValue += entry.value;
      out.lostValuedSpools += 1;
    }
  }
  out.spools.sort((a, b) => b.grams - a.grams || a.spoolId - b.spoolId);
  out.negative.sort((a, b) => a.grams - b.grams || a.spoolId - b.spoolId);
  return out;
}

// ---- purchase price per gram ----------------------------------------------------------------------------------------------

export interface ProfilePrice {
  profileId: number;
  materialFamily: string;
  profileLabel: string;
  /** spools with a known price per gram, and all spools of the profile */
  pricedSpools: number;
  spools: number;
  /** the cheapest and the dearest spool, per gram */
  min: number;
  max: number;
  /** the price per gram of the latest purchase (the date, ties to the later spool); undated purchases count as the oldest */
  latest: number;
  /** Σ price / Σ initial weight over the priced spools: a weighted mean, never the mean of the spools' prices */
  average: number;
}

/** The purchase price per gram of each profile, in one currency: smallest, latest and weighted average. A profile with no priced spool has no row. */
export function priceByProfile(allRows: StockRow[], currency: string): { profiles: ProfilePrice[]; otherCurrencySpools: number } {
  const { rows } = inScope(allRows);
  let otherCurrencySpools = 0;
  const byProfile = new Map<number, StockRow[]>();
  for (const r of rows) {
    const list = byProfile.get(r.profileId);
    if (list) list.push(r);
    else byProfile.set(r.profileId, [r]);
  }
  const profiles: ProfilePrice[] = [];
  for (const [profileId, list] of byProfile) {
    const priced = list.filter((r) => {
      if (pricePerG(r) === null) return false;
      if (r.currency !== null && r.currency !== currency) {
        otherCurrencySpools += 1;
        return false;
      }
      return true;
    });
    if (priced.length === 0) continue;
    const ppgs = priced.map((r) => pricePerG(r) as number);
    const latest = [...priced].sort(compareNewest)[0] as StockRow;
    const sumPrice = priced.reduce((a, r) => a + (r.price as number), 0);
    const sumWeight = priced.reduce((a, r) => a + (r.initialWeightG as number), 0);
    const first = list[0] as StockRow;
    profiles.push({
      profileId,
      materialFamily: first.materialFamily,
      profileLabel: first.profileLabel,
      pricedSpools: priced.length,
      spools: list.length,
      min: Math.min(...ppgs),
      max: Math.max(...ppgs),
      latest: pricePerG(latest) as number,
      average: sumPrice / sumWeight,
    });
  }
  profiles.sort((a, b) => (a.profileLabel < b.profileLabel ? -1 : a.profileLabel > b.profileLabel ? 1 : a.profileId - b.profileId));
  return { profiles, otherCurrencySpools };
}

/** Newest first: the purchase date text, an undated purchase last, ties to the later purchase and spool. */
function compareNewest(a: StockRow, b: StockRow): number {
  const da = a.purchasedAt?.slice(0, 10) ?? "";
  const db = b.purchasedAt?.slice(0, 10) ?? "";
  if (da !== db) return da < db ? 1 : -1;
  return (b.purchaseId ?? 0) - (a.purchaseId ?? 0) || b.spoolId - a.spoolId;
}

export interface ReplacementPrice {
  materialFamily: string;
  /** Σ price / Σ weight over the spools of the purchases used, per gram */
  perG: number;
  /** how many purchases it rests on (at most REPLACEMENT_PURCHASES) and how many spools */
  purchases: number;
  spools: number;
}

/**
 * The price a replacement is expected to cost, per material: the weighted price per gram of the spools of its last
 * REPLACEMENT_PURCHASES purchases that have a known price. It is the NOW price, not the average of what is on the shelf. A
 * purchase counts only through its priced spools, so a purchase with no known price is skipped and the one before it is used.
 */
export function replacementPrices(allRows: StockRow[], currency: string): Map<string, ReplacementPrice> {
  const { rows } = inScope(allRows);
  const byMaterial = new Map<string, StockRow[]>();
  for (const r of rows) {
    if (pricePerG(r) === null || r.purchaseId === null || (r.currency !== null && r.currency !== currency)) continue;
    const list = byMaterial.get(r.materialFamily);
    if (list) list.push(r);
    else byMaterial.set(r.materialFamily, [r]);
  }
  const out = new Map<string, ReplacementPrice>();
  for (const [materialFamily, list] of byMaterial) {
    // the purchases, newest first, each represented by its newest spool for the ordering
    const sorted = [...list].sort(compareNewest);
    const purchaseIds: number[] = [];
    for (const r of sorted) {
      const id = r.purchaseId as number;
      if (!purchaseIds.includes(id)) purchaseIds.push(id);
      if (purchaseIds.length === REPLACEMENT_PURCHASES) break;
    }
    const used = list.filter((r) => purchaseIds.includes(r.purchaseId as number));
    const sumPrice = used.reduce((a, r) => a + (r.price as number), 0);
    const sumWeight = used.reduce((a, r) => a + (r.initialWeightG as number), 0);
    out.set(materialFamily, { materialFamily, perG: sumPrice / sumWeight, purchases: purchaseIds.length, spools: used.length });
  }
  return out;
}

// ---- the reader -----------------------------------------------------------------------------------------------------------

/**
 * The day each discarded spool was thrown away: of its status events whose status can be read, the first one of the run of
 * "discarded" at the end. A spool whose last such event says something else (or has none) was discarded some other way (an
 * edit, an import): it has no day.
 */
function discardDays(db: DBX): Map<number, string> {
  const events = db
    .select({
      id: schema.spoolEvents.id,
      spoolId: schema.spoolEvents.spoolId,
      at: schema.spoolEvents.at,
      note: schema.spoolEvents.note,
    })
    .from(schema.spoolEvents)
    .innerJoin(schema.spools, eq(schema.spools.id, schema.spoolEvents.spoolId))
    .where(and(eq(schema.spoolEvents.type, "status"), eq(schema.spools.status, "discarded")))
    .all();
  const days = new Map<number, string>();
  for (const ev of events.sort(compareEvents)) {
    const read = readStatusNote(ev.note);
    if (!read) continue;
    if (read.status !== "discarded") days.delete(ev.spoolId);
    else if (!days.has(ev.spoolId)) days.set(ev.spoolId, ev.at);
  }
  return days;
}

/**
 * Every spool as a StockRow: bulk queries (spools with profile, items, purchases, the print grams per spool), grouped in
 * memory. The grams on the shelf come from spoolStock and the price from spoolCost: the rules the catalogue and the purchases
 * page already use, not copies of them.
 */
export function loadStockRows(db: DBX = getDb()): StockRow[] {
  const spools = db
    .select({
      spool: schema.spools,
      materialFamily: schema.materialProfiles.materialFamily,
      brand: schema.materialProfiles.brand,
      productName: schema.materialProfiles.productName,
      colorName: schema.materialProfiles.colorName,
    })
    .from(schema.spools)
    .innerJoin(schema.materialProfiles, eq(schema.materialProfiles.id, schema.spools.profileId))
    .all();
  const items = db.select().from(schema.purchaseItems).all();
  const purchases = db.select().from(schema.purchases).all();
  const used = db
    .select({ spoolId: schema.spoolEvents.spoolId, grams: sql<number>`coalesce(sum(-${schema.spoolEvents.deltaG}), 0)` })
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.type, "print_use"))
    .groupBy(schema.spoolEvents.spoolId)
    .all();

  const discardedOn = discardDays(db);
  const usedBySpool = new Map(used.map((u) => [u.spoolId, Number(u.grams)] as const));
  const itemById = new Map(items.map((i) => [i.id, i] as const));
  const purchaseById = new Map(purchases.map((p) => [p.id, p] as const));
  const itemsByPurchase = new Map<number, typeof items>();
  for (const i of items) {
    const list = itemsByPurchase.get(i.purchaseId);
    if (list) list.push(i);
    else itemsByPurchase.set(i.purchaseId, [i]);
  }

  return spools.map(({ spool: s, materialFamily, brand, productName, colorName }) => {
    const item = s.purchaseItemId === null ? undefined : itemById.get(s.purchaseItemId);
    const purchase = item ? purchaseById.get(item.purchaseId) : undefined;
    const cost = item && purchase ? spoolCost(item, purchase, itemsByPurchase.get(purchase.id) ?? [item]) : null;
    const stock = spoolStock(s);
    return {
      spoolId: s.id,
      profileId: s.profileId,
      materialFamily,
      profileLabel: [brand, productName, colorName].filter((x): x is string => !!x).join(" "),
      status: s.status as StockRow["status"],
      discardedAt: discardedOn.get(s.id) ?? null,
      isDemo: s.isDemo,
      initialWeightG: s.initialWeightG,
      stockG: stock.stockG,
      stockBasis: stock.stockBasis,
      remainingG: s.remainingG,
      remainingOrigin: s.remainingOrigin === "measured" || s.remainingOrigin === "estimate" ? s.remainingOrigin : null,
      usedG: usedBySpool.get(s.id) ?? 0,
      purchaseId: purchase?.id ?? null,
      purchasedAt: purchase?.purchasedAt ?? null,
      currency: purchase?.currency ?? null,
      price: cost?.effective ?? null,
    };
  });
}
