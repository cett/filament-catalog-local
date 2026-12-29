import {
  acquisitionTrend,
  fillMonths,
  monthlySpend,
  monthOf,
  purchaseVsUsage,
  spendSummary,
  type AcquisitionTrend,
  type MonthlySpend,
  type PriceGap,
  type SpendMonth,
  type SpendOrder,
  type SpendSummary,
  type SpendTotals,
} from "@/server/stats/spend";
import type { UsageRow } from "@/server/stats/usage";

// The spend section and the card read this one view, so the page and the dashboard cannot disagree about the figures.
// All money here is in the system currency; other currencies and demo orders are counted, never added.

export interface SpendYear extends SpendTotals {
  /** YYYY */
  year: string;
}

export interface SpendView {
  currency: string;
  /** the months of the section, YYYY-MM, both ends inclusive; a month with no order is a known zero */
  from: string;
  to: string;
  months: SpendMonth[];
  /** the month rows added up by year, so the years and the undated orders make the same total as the months */
  years: SpendYear[];
  /** the orders with no date: no month holds them, so they are in every window */
  undated: SpendTotals;
  /** the total row: the window's months and the undated orders, so the rows above add up to it */
  total: SpendTotals;
  excluded: MonthlySpend["excluded"];
  summary: SpendSummary;
  /** the purchase price per kg, only the points inside the window */
  acquisition: AcquisitionTrend;
  /** the purchase against the usage per material, inside the window */
  gaps: PriceGap[];
  hasOrders: boolean;
}

/**
 * The month rows added up by year, field by field: every field of the totals is a sum, and each order is in exactly one month.
 * From the rows and not from the orders, so a year cannot differ from the months the page shows.
 */
function yearsOf(months: SpendMonth[]): SpendYear[] {
  const byYear = new Map<string, SpendYear>();
  for (const { month, ...totals } of months) {
    const year = month.slice(0, 4);
    const sum = byYear.get(year);
    if (!sum) byYear.set(year, { year, ...totals });
    else for (const field of Object.keys(totals) as (keyof SpendTotals)[]) sum[field] += totals[field];
  }
  return [...byYear.values()];
}

/**
 * The window is the page's month window: `startMonth` null means all time (from the first month with an order), and `endMonth`
 * is the last month. `now` is the running month, YYYY-MM.
 */
export function buildSpendView(
  orders: SpendOrder[],
  usage: UsageRow[],
  currency: string,
  now: string,
  window: { startMonth: string | null; endMonth: string },
): SpendView {
  const monthly = monthlySpend(orders, currency);
  const from = window.startMonth ?? monthly.months[0]?.month ?? now;
  const to = window.endMonth;
  const inWindow = (month: string) => month >= from && month <= to;
  const acquisition = acquisitionTrend(orders, currency);
  // the orders of the window and the undated ones: the total the rows above add up to
  const scoped = orders.filter((o) => {
    const month = monthOf(o.purchasedAt);
    return month === null || inWindow(month);
  });

  const months = fillMonths(monthly.months, from, to);

  return {
    currency,
    from,
    to,
    months,
    years: yearsOf(months),
    undated: monthly.undated,
    total: monthlySpend(scoped, currency).total,
    excluded: monthly.excluded,
    summary: spendSummary(orders, now, currency),
    acquisition: { ...acquisition, points: acquisition.points.filter((p) => inWindow(p.month)) },
    gaps: purchaseVsUsage(orders, usage, currency, from, to),
    hasOrders: monthly.total.orders > 0,
  };
}
