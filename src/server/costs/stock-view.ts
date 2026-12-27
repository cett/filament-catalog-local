import { supply, type Supply } from "@/server/stats/coverage";
import { forecastByMaterial, type ForecastByMaterial, type MaterialGrams } from "@/server/stats/forecast";
import {
  priceByProfile,
  replacementPrices,
  stockValue,
  unassignedUse,
  type ProfilePrice,
  type ReplacementPrice,
  type StockRow,
  type StockValue,
  type UnassignedUse,
} from "@/server/stats/stock-value";
import { stockHistory, type HistorySpool, type StockHistory } from "@/server/stats/stock-history";

// The view of the stock and the forecast sections of the cost statistics page: the rows of the shelf and the use, cut into what
// the two sections show. Pure: no database and no clock (the running month comes in), so the tests pin every number. The sums
// come from the stock model; this file only picks the scope, joins the tables and rounds for display.

/** How many filaments the price table lists; the rest is counted and left to the filament pages. */
export const PRICE_LINES = 20;
/** How many spools the list of the use without a print shows. */
export const UNASSIGNED_LINES = 10;

/** The use rows the sections read: a monthly series by material. A usage row fits this shape. */
export type UseRow = MaterialGrams;

export interface StockMaterialLine {
  materialFamily: string;
  /** active spools of the material */
  spools: number;
  /** the known grams on the shelf; null when no active spool of the material has a known stock (a dash, not 0 g) */
  grams: number | null;
  /** active spools whose grams are unknown: they are in neither the grams nor the value */
  unknownStockSpools: number;
  /** the value of the spools that have a known stock and a known price; null when there is none (a dash, not 0) */
  value: number | null;
  supply: Supply;
}

export interface StockView {
  currency: string;
  /** the shelf in the scope of the page (the material filter) */
  stock: StockValue;
  lines: StockMaterialLine[];
  /** the supply of all the materials in scope together */
  total: Supply;
  unassigned: UnassignedUse;
  prices: { lines: ProfilePrice[]; hidden: number; otherCurrencySpools: number };
  /** the demo spools left out of the whole page (counted over every material, not only the filtered one) */
  excludedDemoSpools: number;
  /** true when there is any spool in scope at all: the sections are not worth showing otherwise */
  hasSpools: boolean;
}

/**
 * The rows of the page's scope: the demo spools are left out when a real spool exists ANYWHERE (not only in the filtered
 * material, or a material filter would turn a demo spool into real stock), then the material filter applies.
 */
export function scopeRows<T extends { isDemo: boolean; materialFamily: string }>(all: T[], material: string): T[] {
  const kept = all.some((r) => !r.isDemo) ? all.filter((r) => !r.isDemo) : all;
  return material === "" ? kept : kept.filter((r) => r.materialFamily === material);
}

export function buildStockView(
  all: StockRow[],
  usage: UseRow[],
  currency: string,
  now: string,
  lowStockG: number,
  material: string,
): StockView {
  const rows = scopeRows(all, material);
  const use = material === "" ? usage : usage.filter((u) => u.materialFamily === material);
  const stock = stockValue(rows, currency);
  const { total, materials } = supply(rows, use, now, lowStockG);
  const supplyOf = new Map(materials.map((s) => [s.materialFamily as string, s]));
  const lines: StockMaterialLine[] = stock.byMaterial.map((m) => {
    const s = supplyOf.get(m.materialFamily) as Supply;
    return {
      materialFamily: m.materialFamily,
      spools: m.spools,
      grams: s.unknownStockSpools === s.activeSpools ? null : m.grams,
      unknownStockSpools: s.unknownStockSpools,
      // the model counts the spools its value rests on: none = no spool of the material is both weighed and priced
      value: m.valuedSpools > 0 ? m.value : null,
      supply: s,
    };
  });
  const priced = priceByProfile(rows, currency);
  const byAmount = [...priced.profiles].sort(
    (a, b) => b.spools - a.spools || a.profileLabel.localeCompare(b.profileLabel) || a.profileId - b.profileId,
  );
  return {
    currency,
    stock,
    lines,
    total,
    unassigned: unassignedUse(rows, currency),
    prices: {
      lines: byAmount.slice(0, PRICE_LINES),
      hidden: Math.max(0, byAmount.length - PRICE_LINES),
      otherCurrencySpools: priced.otherCurrencySpools,
    },
    excludedDemoSpools: stockValue(all, currency).excludedDemoSpools,
    hasSpools: rows.length > 0,
  };
}

/** The history of the stock value in the scope of the page: the same demo and material rule as the shelf above it. */
export function buildStockHistory(all: HistorySpool[], currency: string, now: string, material: string): StockHistory {
  return stockHistory(scopeRows(all, material), currency, now);
}

export interface ForecastView {
  currency: string;
  forecast: ForecastByMaterial;
  /** what each material's replacement price rests on (its last purchases), for the line under the table */
  replacement: Map<string, ReplacementPrice>;
  /** the grams used so far in the running month: shown on its own, never set against the complete months */
  runningMonth: string;
  runningGrams: number;
  /**
   * While some material has no replacement price the total cost is unknown; this is what the materials that DO have one cost on
   * their own (the low scenario, summed): a floor of the unknown total. Null when nothing is missing, or nothing has a price.
   */
  pricedFloor: number | null;
}

export function buildForecastView(all: StockRow[], usage: UseRow[], currency: string, now: string, material: string): ForecastView {
  const rows = scopeRows(all, material);
  const use = material === "" ? usage : usage.filter((u) => u.materialFamily === material);
  const replacement = replacementPrices(rows, currency);
  const perG = new Map([...replacement].map(([family, r]) => [family, r.perG]));
  const forecast = forecastByMaterial(use, now, perG);
  const priced = forecast.materials.filter((m) => m.replacementPerG !== null);
  return {
    currency,
    forecast,
    replacement,
    runningMonth: now,
    runningGrams: use.filter((u) => u.month === now).reduce((a, u) => a + u.grams, 0),
    pricedFloor:
      forecast.materialsWithoutPrice.length > 0 && priced.length > 0
        ? priced.reduce((a, m) => a + (m.forecast.scenarios[0].totalCost as number), 0)
        : null,
  };
}

/**
 * A figure rounded to `digits` significant digits, for a forecast: 12 345 g is shown as 12 000 g, not as a false precision.
 * Zero stays zero.
 */
export function roundSig(value: number, digits = 2): number {
  if (value === 0 || !Number.isFinite(value)) return value;
  const step = 10 ** (Math.floor(Math.log10(Math.abs(value))) - (digits - 1));
  return Math.round(value / step) * step;
}
