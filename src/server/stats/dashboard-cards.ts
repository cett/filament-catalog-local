import { addMonths } from "./forecast";
import { loadSpendOrders, spendSummary, type SpendSummary } from "./spend";
import { groupBy, summarise, usageRows, type UsageRow, type UsageSummary } from "./usage";

// The cost cards of the start page: the monthly material cost, the price per gram, and the cost per print. Read only: the same
// rows and the same rules as the Costs page. A group whose rows have no cost in the currency is unknown (null), never zero.

/** The window of the averages: the last twelve months, the running one included. */
export const CARD_MONTHS = 12;

export interface CostCards {
  currency: string;
  /** a row with a stored cost in the currency exists, all time: without one the dashboard shows the guide instead */
  hasCosts: boolean;
  /** the running month, so far (it is not compared to a full month) */
  thisMonth: { month: string; cost: number | null; grams: number; unknownPrintCount: number };
  /** the previous, complete month, for the comparison line */
  previousMonth: { month: string; cost: number | null };
  /** the usage rate over the window, and the lowest and the highest one per material family */
  rate: {
    value: number | null;
    low: { family: string; value: number } | null;
    high: { family: string; value: number } | null;
  };
  /** the averages of the window, and the share of the failed prints */
  print: { printCount: number; average: number | null; median: number | null; failedShare: number | null };
  /** the spend of the running month against the previous complete one (the spend card); the change is exact only when complete */
  spend: SpendSummary;
}

/**
 * The cost of a group: null (shown as a dash) when it has no rows, or when none of its rows has a cost in the currency. A dash
 * means "nothing known", so an empty month is not shown as a zero.
 */
function costOf(s: UsageSummary): number | null {
  if (s.rowCount === 0) return null;
  return s.rowCount - s.unknownRows - s.otherCurrencyRows === 0 ? null : s.costAmount;
}

/**
 * The cards from the rows of all time. `today` is the server's local day (YYYY-MM-DD): the running month is its month.
 */
export function computeCostCards(all: UsageRow[], currency: string, today: string): Omit<CostCards, "spend"> {
  const thisMonth = today.slice(0, 7);
  const previous = addMonths(thisMonth, -1);
  const windowStart = addMonths(thisMonth, -(CARD_MONTHS - 1));

  const hasCosts = all.some((r) => r.costAmount !== null && r.costCurrency === currency);

  const inMonth = summarise(
    all.filter((r) => r.month === thisMonth),
    currency,
  );
  const prevMonth = summarise(
    all.filter((r) => r.month === previous),
    currency,
  );

  const windowRows = all.filter((r) => r.month >= windowStart && r.month <= thisMonth);
  const w = summarise(windowRows, currency);
  const families = [...groupBy(windowRows, (r) => r.materialFamily)]
    .map(([family, rows]) => ({ family, value: summarise(rows, currency).usageRate }))
    .filter((x): x is { family: string; value: number } => x.value !== null)
    .sort((a, b) => a.value - b.value || a.family.localeCompare(b.family));

  return {
    currency,
    hasCosts,
    thisMonth: {
      month: thisMonth,
      cost: costOf(inMonth),
      grams: inMonth.grams,
      unknownPrintCount: inMonth.unknownPrintCount,
    },
    previousMonth: { month: previous, cost: costOf(prevMonth) },
    rate: {
      value: w.usageRate,
      low: families[0] ?? null,
      high: families.length > 0 ? families[families.length - 1] : null,
    },
    print: {
      printCount: w.printCount,
      average: w.printAverage,
      median: w.printMedian,
      failedShare: w.failed.printShare,
    },
  };
}

/** The cards of the dashboard, from the database. */
export function costCards(currency: string, today: string): CostCards {
  return {
    ...computeCostCards(usageRows({}), currency, today),
    spend: spendSummary(loadSpendOrders(), today.slice(0, 7), currency),
  };
}
