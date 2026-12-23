import { getLowStockG } from "../app-settings";
import { supply, type SupplyStatus } from "./coverage";
import { usageRows, type UsageRow } from "./usage";
import { loadStockRows, stockValue, type StockRow } from "./stock-value";

// The stock cards of the start page: what the shelf is worth, and how long it lasts. Read only: the same rows and the same rules
// as the stock section of the Costs page. A value or a duration that is not known is null (shown as a dash), never zero.

export interface StockCards {
  currency: string;
  /** an active spool exists: without one the stock cards are not shown */
  hasStock: boolean;
  value: {
    /** null when no active spool has both a known stock and a known price */
    amount: number | null;
    activeSpools: number;
    valuedSpools: number;
    /** the part of the value that rests on an estimated remaining; 0 = none */
    estimatedValue: number;
  };
  supply: {
    status: SupplyStatus;
    /** months of the whole shelf at the current pace; null unless status is "ok" */
    months: number | null;
    /** the material that runs out first, when at least two materials have a duration */
    tightest: { family: string; months: number } | null;
    /** open spools at or under the low-stock limit */
    lowSpools: number;
    unknownStockSpools: number;
  };
}

/**
 * The cards from the spools and the use of all time. `now` is the running month (YYYY-MM) and `lowStockG` the limit of the
 * low-stock rule: the caller reads the clock and the setting, so the tests fix both.
 */
export function computeStockCards(rows: StockRow[], usage: UsageRow[], currency: string, now: string, lowStockG: number): StockCards {
  const stock = stockValue(rows, currency);
  const { total, materials } = supply(rows, usage, now, lowStockG);
  const withMonths = materials.filter((m) => m.months !== null && m.activeSpools > 0);
  const tightest = withMonths.length >= 2 ? [...withMonths].sort((a, b) => (a.months as number) - (b.months as number))[0] : null;
  return {
    currency,
    hasStock: stock.activeSpools > 0,
    value: {
      amount: stock.valuedSpools > 0 ? stock.value : null,
      activeSpools: stock.activeSpools,
      valuedSpools: stock.valuedSpools,
      estimatedValue: stock.estimatedValue,
    },
    supply: {
      status: total.status,
      months: total.months,
      tightest: tightest ? { family: tightest.materialFamily as string, months: tightest.months as number } : null,
      lowSpools: materials.reduce((a, m) => a + m.lowSpools, 0),
      unknownStockSpools: total.unknownStockSpools,
    },
  };
}

/** The stock cards of the dashboard, from the database. */
export function stockCards(currency: string, today: string): StockCards {
  return computeStockCards(loadStockRows(), usageRows({}), currency, today.slice(0, 7), getLowStockG());
}
