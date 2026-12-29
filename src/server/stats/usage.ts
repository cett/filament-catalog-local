import { and, eq, gte, lte, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { effectiveWasteG } from "../stock/print-waste";

// The read model of the cost statistics. One row per print_use event, joined to its print, its spool and its profile.
// Read-only: the stored cost of a print (cost_amount and cost_currency on the event) is taken as it was recorded and is
// never recomputed from today's prices. The pure functions below work on these rows and need no database.
//
// Rules shared by every function here:
// - Sums are always sum over sum (never an average of averages).
// - A row with no stored cost is unknown: it is left out of the cost sums and stays in the gram totals.
// - A row with a stored cost in another currency is left out of the sums in the currency asked for, and counted apart.
// - Months come from the text of the event date (YYYY-MM-DD): no time zone conversion.
// - Demo data is left out as soon as there is real data: see usageRows.
// - Waste belongs to the print, the sums are over events: each row carries its print's waste share, and its waste is
//   grams x share (cost x share). Only summarise adds waste up.

export interface UsageRow {
  eventId: number;
  /** the event date, YYYY-MM-DD */
  at: string;
  /** the month the grams fall in, YYYY-MM, from the text of the date */
  month: string;
  printId: number;
  printFailed: boolean;
  /** the part of the print's grams that is waste, 0..1, the same on every row of the print; 1 for a failed print */
  wasteShare: number;
  /** why the print failed, as stored; null when not given */
  failReason: string | null;
  /** the print's name as stored (empty: unnamed) and its project: what the grouping by project reads */
  printName: string;
  printProject: string | null;
  printerProfileId: number | null;
  spoolId: number;
  profileId: number;
  materialFamily: string;
  manufacturer: string;
  productName: string;
  colorName: string | null;
  colorHex: string | null;
  /** the grams used, positive (the event stores them as a negative delta) */
  grams: number;
  /** the stored material cost of the event, or null when it is unknown */
  costAmount: number | null;
  costCurrency: string | null;
  isDemo: boolean;
}

export interface UsageFilter {
  /** first and last event date, YYYY-MM-DD, both inclusive */
  from?: string;
  to?: string;
  materialFamily?: string;
  manufacturer?: string;
  printerProfileId?: number;
  /** the filament profile of the event's spool */
  profileId?: number;
  /** the colour name of that profile, the exact text */
  color?: string;
  /** all prints, only the ones that were not failed, or only the failed ones */
  outcome?: "all" | "ok" | "failed";
}

/**
 * Every print_use event in the filter, joined to its print, spool and profile. Demo spools are left out when the database
 * holds any real print_use event; a database with demo data only shows them.
 */
export function usageRows(filter: UsageFilter = {}, db: DBX = getDb()): UsageRow[] {
  const hasReal = db
    .select({ id: schema.spoolEvents.id })
    .from(schema.spoolEvents)
    .innerJoin(schema.spools, eq(schema.spools.id, schema.spoolEvents.spoolId))
    .where(and(eq(schema.spoolEvents.type, "print_use"), eq(schema.spools.isDemo, false)))
    .limit(1)
    .get();
  const outcome = filter.outcome ?? "all";
  // the day of the event: the first ten characters of its text, so an event stored with a time still falls on its day
  const dayOf = sql<string>`substr(${schema.spoolEvents.at}, 1, 10)`;
  const rows = db
    .select({
      eventId: schema.spoolEvents.id,
      at: dayOf,
      deltaG: schema.spoolEvents.deltaG,
      costAmount: schema.spoolEvents.costAmount,
      costCurrency: schema.spoolEvents.costCurrency,
      printId: schema.prints.id,
      printFailed: schema.prints.failed,
      wasteG: schema.prints.wasteG,
      failReason: schema.prints.failReason,
      printName: schema.prints.name,
      printProject: schema.prints.project,
      printerProfileId: schema.prints.printerProfileId,
      spoolId: schema.spools.id,
      profileId: schema.materialProfiles.id,
      materialFamily: schema.materialProfiles.materialFamily,
      manufacturer: schema.materialProfiles.manufacturer,
      productName: schema.materialProfiles.productName,
      colorName: schema.materialProfiles.colorName,
      colorHex: schema.materialProfiles.colorHex,
      isDemo: schema.spools.isDemo,
    })
    .from(schema.spoolEvents)
    .innerJoin(schema.prints, eq(schema.prints.id, schema.spoolEvents.printId))
    .innerJoin(schema.spools, eq(schema.spools.id, schema.spoolEvents.spoolId))
    .innerJoin(schema.materialProfiles, eq(schema.materialProfiles.id, schema.spools.profileId))
    .where(
      and(
        eq(schema.spoolEvents.type, "print_use"),
        hasReal ? eq(schema.spools.isDemo, false) : undefined,
        filter.from !== undefined ? gte(dayOf, filter.from) : undefined,
        filter.to !== undefined ? lte(dayOf, filter.to) : undefined,
        filter.materialFamily !== undefined ? eq(schema.materialProfiles.materialFamily, filter.materialFamily) : undefined,
        filter.manufacturer !== undefined ? eq(schema.materialProfiles.manufacturer, filter.manufacturer) : undefined,
        filter.printerProfileId !== undefined ? eq(schema.prints.printerProfileId, filter.printerProfileId) : undefined,
        filter.profileId !== undefined ? eq(schema.materialProfiles.id, filter.profileId) : undefined,
        filter.color !== undefined ? eq(schema.materialProfiles.colorName, filter.color) : undefined,
        outcome === "ok" ? eq(schema.prints.failed, false) : undefined,
        outcome === "failed" ? eq(schema.prints.failed, true) : undefined,
      ),
    )
    .orderBy(schema.spoolEvents.at, schema.spoolEvents.id)
    .all();
  const totals = printTotals(db);
  const wasteShare = (printId: number, failed: boolean, wasteG: number | null): number => {
    const total = totals.get(printId) ?? 0;
    // a print of no grams has no ratio: a failed one is still waste as a whole
    return total > 0 ? effectiveWasteG({ failed, wasteG }, total) / total : failed ? 1 : 0;
  };
  return rows.map((r) => ({
    eventId: r.eventId,
    at: r.at,
    month: r.at.slice(0, 7),
    printId: r.printId,
    printFailed: r.printFailed,
    wasteShare: wasteShare(r.printId, r.printFailed, r.wasteG),
    failReason: r.failReason,
    printName: r.printName,
    printProject: r.printProject,
    printerProfileId: r.printerProfileId,
    spoolId: r.spoolId,
    profileId: r.profileId,
    materialFamily: r.materialFamily,
    manufacturer: r.manufacturer,
    productName: r.productName,
    colorName: r.colorName,
    colorHex: r.colorHex,
    grams: r.deltaG === null ? 0 : -r.deltaG,
    costAmount: r.costAmount,
    costCurrency: r.costCurrency,
    isDemo: r.isDemo,
  }));
}

/**
 * All the grams of every print, by print id. On purpose with no filter and no demo condition: the waste of a print is a part
 * of everything it used, so the share must not move when the rows are cut to a month, a material or a maker.
 */
function printTotals(db: DBX): Map<number | null, number> {
  const rows = db
    .select({ printId: schema.spoolEvents.printId, grams: sql<number>`coalesce(sum(-${schema.spoolEvents.deltaG}), 0)` })
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.type, "print_use"))
    .groupBy(schema.spoolEvents.printId)
    .all();
  return new Map(rows.map((r) => [r.printId, Number(r.grams)]));
}

/** The SKU of every profile, by profile id: what tells two filaments with the same name apart. */
export function profileSkus(db: DBX = getDb()): Map<number, string | null> {
  const rows = db.select({ id: schema.materialProfiles.id, sku: schema.materialProfiles.sku }).from(schema.materialProfiles).all();
  return new Map(rows.map((r) => [r.id, r.sku]));
}

/** Rows grouped by a key, in the order the rows came in. */
export function groupBy<K, R = UsageRow>(rows: R[], key: (r: R) => K): Map<K, R[]> {
  const out = new Map<K, R[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/** The median of a list: the middle value, or the mean of the two middle values when the count is even. Null when empty. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The stored cost of a row in `currency`, or null when the row is unknown or in another currency. */
function costIn(r: UsageRow, currency: string): number | null {
  return r.costAmount !== null && r.costCurrency === currency ? r.costAmount : null;
}

export interface UsageSummary {
  currency: string;
  rowCount: number;
  printCount: number;
  /** all grams used, costed or not */
  grams: number;
  /** the stored cost in `currency`: the sum of the rows that have one */
  costAmount: number;
  /** the grams of the rows that have a cost in `currency`: the denominator of the usage rate */
  costedGrams: number;
  /** costedGrams / grams, null when no grams were used */
  coverage: number | null;
  /** costAmount / costedGrams, currency per gram, null when no costed grams */
  usageRate: number | null;
  /** rows with no stored cost, and their grams */
  unknownRows: number;
  unknownGrams: number;
  /** prints with at least one row that has no stored cost */
  unknownPrintCount: number;
  /** rows with a stored cost in another currency: not in the sums, only counted */
  otherCurrencyRows: number;
  /** prints with every row costed in `currency`: the basis of the per-print average and median */
  costedPrintCount: number;
  printAverage: number | null;
  printMedian: number | null;
  failed: {
    printCount: number;
    /** the cost of the failed prints; they are in the totals too */
    costAmount: number;
    /** failed cost / total cost, null when the total is zero */
    costShare: number | null;
    /** failed prints / all prints, null when there are no prints */
    printShare: number | null;
  };
  /** the waste of all prints: the failed ones in full, of the successful ones the figure entered; in the totals too */
  waste: {
    grams: number;
    /** the stored cost of the wasted grams; 0 with no waste, null when there is waste and none of it has a cost */
    costAmount: number | null;
    /** waste cost / total cost, null when the waste cost is unknown or the total is zero */
    costShare: number | null;
    /** prints with at least one wasted row that has no stored cost */
    unknownPrintCount: number;
  };
}

/** The totals and the averages of a set of rows, in one currency. Sum over sum; see the rules at the top of the file. */
export function summarise(rows: UsageRow[], currency: string): UsageSummary {
  const byPrint = groupBy(rows, (r) => r.printId);
  let costAmount = 0;
  let costedGrams = 0;
  let grams = 0;
  let unknownRows = 0;
  let unknownGrams = 0;
  let otherCurrencyRows = 0;
  let failedCost = 0;
  let failedPrints = 0;
  const costedPrintTotals: number[] = [];
  let unknownPrintCount = 0;
  let wasteGrams = 0;
  let wasteCost = 0;
  let wasteRows = 0;
  let costedWasteRows = 0;
  let unknownWastePrints = 0;
  for (const list of byPrint.values()) {
    let printCost = 0;
    let fullyCosted = true;
    let hasUnknown = false;
    let hasUnknownWaste = false;
    for (const r of list) {
      grams += r.grams;
      const c = costIn(r, currency);
      const wasted = r.grams * r.wasteShare;
      if (wasted > 0) {
        wasteRows += 1;
        wasteGrams += wasted;
        if (c !== null) {
          wasteCost += c * r.wasteShare;
          costedWasteRows += 1;
        } else if (r.costAmount === null) {
          hasUnknownWaste = true;
        }
      }
      if (c !== null) {
        costAmount += c;
        costedGrams += r.grams;
        printCost += c;
      } else if (r.costAmount === null) {
        unknownRows += 1;
        unknownGrams += r.grams;
        hasUnknown = true;
      } else {
        otherCurrencyRows += 1;
      }
      if (c === null) fullyCosted = false;
    }
    if (hasUnknown) unknownPrintCount += 1;
    if (hasUnknownWaste) unknownWastePrints += 1;
    if (list[0].printFailed) {
      failedPrints += 1;
      failedCost += printCost;
    }
    if (fullyCosted) costedPrintTotals.push(printCost);
  }
  const printCount = byPrint.size;
  const sumPrints = costedPrintTotals.reduce((a, b) => a + b, 0);
  const wasteCostAmount = wasteRows > 0 && costedWasteRows === 0 ? null : wasteCost;
  return {
    currency,
    rowCount: rows.length,
    printCount,
    grams,
    costAmount,
    costedGrams,
    coverage: grams > 0 ? costedGrams / grams : null,
    usageRate: costedGrams > 0 ? costAmount / costedGrams : null,
    unknownRows,
    unknownGrams,
    unknownPrintCount,
    otherCurrencyRows,
    costedPrintCount: costedPrintTotals.length,
    printAverage: costedPrintTotals.length > 0 ? sumPrints / costedPrintTotals.length : null,
    printMedian: median(costedPrintTotals),
    failed: {
      printCount: failedPrints,
      costAmount: failedCost,
      costShare: costAmount > 0 ? failedCost / costAmount : null,
      printShare: printCount > 0 ? failedPrints / printCount : null,
    },
    waste: {
      grams: wasteGrams,
      costAmount: wasteCostAmount,
      costShare: wasteCostAmount !== null && costAmount > 0 ? wasteCostAmount / costAmount : null,
      unknownPrintCount: unknownWastePrints,
    },
  };
}

export interface MonthlyPoint {
  /** YYYY-MM */
  month: string;
  grams: number;
  costAmount: number;
  unknownRows: number;
}

/** One point per month that has rows, in month order. Costs are in `currency`; the grams count every row. */
export function monthlySeries(rows: UsageRow[], currency: string): MonthlyPoint[] {
  const out: MonthlyPoint[] = [];
  for (const [month, list] of [...groupBy(rows, (r) => r.month)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    let grams = 0;
    let costAmount = 0;
    let unknownRows = 0;
    for (const r of list) {
      grams += r.grams;
      const c = costIn(r, currency);
      if (c !== null) costAmount += c;
      else if (r.costAmount === null) unknownRows += 1;
    }
    out.push({ month, grams, costAmount, unknownRows });
  }
  return out;
}
