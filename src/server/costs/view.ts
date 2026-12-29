import { groupBy, summarise, type UsageRow, type UsageSummary } from "@/server/stats/usage";
import { FAIL_REASONS, isFailReason, type FailReason } from "@/server/stock/print-waste";

// The view of the cost statistics page: the rows of the page's filters, cut into the sections the page shows. Pure: no
// database and no clock, so the tests pin every number. The sums come from the read model (summarise); this file only groups.

/** How many lines the colour and filament table lists before the rest is summed into one "other" line. */
export const COLOR_LINES = 10;
/** How many of the most expensive prints the page lists. */
export const TOP_PRINTS = 10;

/** The figures of one period, a month or a year, of the same rows cut by the period. */
export interface PeriodCell {
  /** summed over the period's own rows, so the print counts, the average and the median are the period's */
  summary: UsageSummary;
  /** per material family: its cost and grams in this period */
  families: Record<string, { costAmount: number; grams: number }>;
}

export interface MonthCell extends PeriodCell {
  /** YYYY-MM */
  month: string;
}

export interface YearCell extends PeriodCell {
  /** YYYY */
  year: string;
}

export interface GroupLine {
  key: string;
  label: string;
  /** the swatch colour, or null when the profile has none */
  hex: string | null;
  /** the profile the line is about, for the link to its page */
  profileId: number | null;
  summary: UsageSummary;
  /** this line's share of the total cost; null when the total is zero */
  share: number | null;
}

export interface PrintLine {
  printId: number;
  /** the print's cost when every row has one in the currency, else null (unknown) */
  cost: number | null;
  grams: number;
  /** the latest event date of the print, YYYY-MM-DD */
  at: string;
  failed: boolean;
}

/** The failed prints of one failure reason; `reason` null = no reason given. All of a failed print is waste. */
export interface ReasonLine {
  reason: FailReason | null;
  printCount: number;
  grams: number;
  /** null when none of the grams has a cost in the currency */
  costAmount: number | null;
  unknownPrintCount: number;
}

export interface CostsView {
  currency: string;
  summary: UsageSummary;
  /** material families, the one with the largest cost first */
  families: string[];
  /** the month cells: only the rows whose date is a month (see MONTH_KEY) */
  months: MonthCell[];
  /**
   * the rows whose date is no month (an imported row can hold any text). They are in the summary and in every other total, not
   * in the months or the years; null when there is no such row
   */
  undated: UsageSummary | null;
  /**
   * one cell per year that has a month above, in year order; a year holds only what the window holds. A print with use in two
   * months counts once in its year, so the print counts of the months do not add up to the year's
   */
  years: YearCell[];
  byMaterial: GroupLine[];
  /**
   * one line per maker, by the exact maker text (the equality of the maker filter), the largest cost first. A print with
   * spools of two makers counts under both, so the print counts do not add up to the total; the grams and the cost do
   */
  byMaker: GroupLine[];
  byColor: { lines: GroupLine[]; other: { profiles: number; summary: UsageSummary } | null };
  topPrints: PrintLine[];
  /** the failed prints alone, as a summary: its cost is unknown (a dash) when none of its rows has a cost */
  failed: UsageSummary;
  /** the failed prints by reason, the most expensive first, the ones with no reason last */
  byReason: ReasonLine[];
  /** the waste of the prints that did not fail (they have no reason): with byReason it adds up to summary.waste */
  successfulWaste: Omit<UsageSummary["waste"], "costShare">;
}

const byCostThenGrams = (a: UsageSummary, b: UsageSummary): number => b.costAmount - a.costAmount || b.grams - a.grams;

/** The failed rows cut by reason; a text this app does not know counts as no reason. */
function reasonLines(failedRows: UsageRow[], currency: string): ReasonLine[] {
  const lines: ReasonLine[] = [...groupBy(failedRows, (r) => (isFailReason(r.failReason) ? r.failReason : null))].map(([reason, list]) => {
    const s = summarise(list, currency);
    return {
      reason,
      printCount: s.printCount,
      grams: s.waste.grams,
      costAmount: s.waste.costAmount,
      unknownPrintCount: s.waste.unknownPrintCount,
    };
  });
  const order = (r: ReasonLine) => (r.reason === null ? FAIL_REASONS.length : FAIL_REASONS.indexOf(r.reason));
  return lines.sort(
    (a, b) =>
      Number(a.reason === null) - Number(b.reason === null) ||
      (b.costAmount ?? -1) - (a.costAmount ?? -1) ||
      b.grams - a.grams ||
      order(a) - order(b),
  );
}

/** The label of a profile line: maker, product and colour, as the lists show them. */
export function profileLabel(r: Pick<UsageRow, "manufacturer" | "productName" | "colorName">): string {
  return `${r.manufacturer} ${r.productName}${r.colorName ? ` · ${r.colorName}` : ""}`;
}

/**
 * The choices of the filament filter, one per profile in the rows, as [profile id, label], sorted by label. The label is the
 * one of the filament table. Profiles that would read the same get their SKU added, and those still the same (no SKU, or a
 * shared one) get the profile number, so no two choices can be mistaken for each other. The value stays the profile id.
 */
export function profileChoices(
  rows: Pick<UsageRow, "profileId" | "manufacturer" | "productName" | "colorName">[],
  skus: ReadonlyMap<number, string | null>,
): [number, string][] {
  const base = [...groupBy(rows, (r) => r.profileId)].map(([id, list]) => ({ id, label: profileLabel(list[0]) }));
  const withSku = addWhereRepeated(base, (c) => skus.get(c.id)?.trim() || null);
  const unique = addWhereRepeated(withSku, (c) => `#${c.id}`);
  return unique.sort((a, b) => a.label.localeCompare(b.label) || a.id - b.id).map((c) => [c.id, c.label]);
}

type Choice = { id: number; label: string };

/** Appends `(extra)` to every label that more than one choice carries; a choice with no extra keeps its label. */
function addWhereRepeated(choices: Choice[], extra: (c: Choice) => string | null): Choice[] {
  const seen = new Map<string, number>();
  for (const c of choices) seen.set(c.label, (seen.get(c.label) ?? 0) + 1);
  return choices.map((c) => {
    const more = (seen.get(c.label) ?? 0) > 1 ? extra(c) : null;
    return more === null ? c : { id: c.id, label: `${c.label} (${more})` };
  });
}

/** The most months the page draws: a longer range, or an explicit start far in the past, is cut to this many months ending at the end. */
export const MAX_MONTHS = 600;

/** A month key: YYYY-MM with a month from 01 to 12. A row whose date text is no such month is not a month cell (see undated). */
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * True when no row of the group has a cost in the currency, and it has rows: the group is unknown, not zero. The page shows a dash
 * for it. A group with a known zero cost is not unknown.
 */
export function allUnknown(s: UsageSummary): boolean {
  return s.rowCount > 0 && s.rowCount - s.unknownRows - s.otherCurrencyRows === 0;
}

/**
 * A maker line as the capability answers it: flat, with a null cost (not zero) when no row of the maker has a cost in the
 * currency. It only reshapes the line; the rules are the view's.
 */
export function makerLine(l: GroupLine) {
  const s = l.summary;
  return {
    maker: l.label,
    grams: s.grams,
    costAmount: allUnknown(s) ? null : s.costAmount,
    usageRate: s.usageRate,
    printCount: s.printCount,
    unknownPrintCount: s.unknownPrintCount,
    share: l.share,
  };
}

/**
 * The months of the page: from `startMonth` (null: the first month with data) to `endMonth`, both YYYY-MM and inclusive. Every
 * month of the range is a row, an empty one with zeros.
 */
export function buildCostsView(rows: UsageRow[], currency: string, range: { startMonth: string | null; endMonth: string }): CostsView {
  const summary = summarise(rows, currency);

  const byFamily = groupBy(rows, (r) => r.materialFamily);
  const familySummaries = [...byFamily].map(([family, list]) => ({ family, summary: summarise(list, currency) }));
  familySummaries.sort((a, b) => byCostThenGrams(a.summary, b.summary) || a.family.localeCompare(b.family));
  const families = familySummaries.map((f) => f.family);

  const share = (s: UsageSummary): number | null => (summary.costAmount > 0 ? s.costAmount / summary.costAmount : null);

  const byMaterial: GroupLine[] = familySummaries.map((f) => ({
    key: f.family,
    label: f.family,
    hex: null,
    profileId: null,
    summary: f.summary,
    share: share(f.summary),
  }));

  const byMaker: GroupLine[] = [...groupBy(rows, (r) => r.manufacturer)].map(([maker, list]) => {
    const s = summarise(list, currency);
    // unlike a material line, an unknown maker has no share either: a dash, not 0 %
    return { key: maker, label: maker, hex: null, profileId: null, summary: s, share: allUnknown(s) ? null : share(s) };
  });
  byMaker.sort((a, b) => byCostThenGrams(a.summary, b.summary) || a.label.localeCompare(b.label));

  const datedRows = rows.filter((r) => MONTH_KEY.test(r.month));
  const undatedRows = rows.filter((r) => !MONTH_KEY.test(r.month));
  const byMonth = groupBy(datedRows, (r) => r.month);
  const dataMonths = [...byMonth.keys()].sort();
  const startMonth = range.startMonth ?? dataMonths[0] ?? range.endMonth;
  // the index counts months from year 0, so the range is plain arithmetic; the start is clamped to MAX_MONTHS before the end
  const monthIndex = (m: string): number => {
    const [y, mo] = m.split("-").map(Number);
    return y * 12 + mo - 1;
  };
  const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  const endIndex = monthIndex(range.endMonth);
  const firstIndex = Math.max(monthIndex(startMonth), endIndex - (MAX_MONTHS - 1));
  const monthKeys: string[] = [];
  for (let i = firstIndex; i <= endIndex; i++) monthKeys.push(monthOf(i));
  // every month of the range, an empty one as a zero row; a month with data outside the range is still shown
  const inRange = new Set(monthKeys);
  for (const m of dataMonths) if (!inRange.has(m)) monthKeys.push(m);
  monthKeys.sort();
  const periodCell = (list: UsageRow[]): PeriodCell => {
    const families: PeriodCell["families"] = {};
    for (const [family, famRows] of groupBy(list, (r) => r.materialFamily)) {
      const s = summarise(famRows, currency);
      families[family] = { costAmount: s.costAmount, grams: s.grams };
    }
    return { summary: summarise(list, currency), families };
  };
  const months: MonthCell[] = monthKeys.map((month) => ({ month, ...periodCell(byMonth.get(month) ?? []) }));
  // the years of the month rows, so a year with no data between two that have some is a zero row like an empty month. Only the
  // dated rows: "2026-13" starts like 2026 and is no month of it
  const byYear = groupBy(datedRows, (r) => r.month.slice(0, 4));
  const years: YearCell[] = [...new Set(monthKeys.map((m) => m.slice(0, 4)))].map((year) => ({
    year,
    ...periodCell(byYear.get(year) ?? []),
  }));

  const byProfile = [...groupBy(rows, (r) => r.profileId)].map(([profileId, list]) => {
    const first = list[0];
    const s = summarise(list, currency);
    return {
      key: String(profileId),
      label: profileLabel(first),
      hex: first.colorHex,
      profileId,
      summary: s,
      share: share(s),
    };
  });
  const profileSummaries = [...byProfile].sort((a, b) => byCostThenGrams(a.summary, b.summary) || a.key.localeCompare(b.key));
  const shown = profileSummaries.slice(0, COLOR_LINES);
  const rest = profileSummaries.slice(COLOR_LINES);
  const restIds = new Set(rest.map((p) => p.profileId));
  const otherRows = rows.filter((r) => restIds.has(r.profileId));
  const byColor = {
    lines: shown,
    other: rest.length > 0 ? { profiles: rest.length, summary: summarise(otherRows, currency) } : null,
  };

  const topPrints: PrintLine[] = [...groupBy(rows, (r) => r.printId)].map(([printId, list]) => {
    const costed = list.every((r) => r.costAmount !== null && r.costCurrency === currency);
    return {
      printId,
      cost: costed ? list.reduce((a, r) => a + (r.costAmount ?? 0), 0) : null,
      grams: list.reduce((a, r) => a + r.grams, 0),
      at: list.reduce((a, r) => (r.at > a ? r.at : a), list[0].at),
      failed: list[0].printFailed,
    };
  });
  topPrints.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.at.localeCompare(a.at) || b.printId - a.printId);

  const failedRows = rows.filter((r) => r.printFailed);
  const ok = summarise(
    rows.filter((r) => !r.printFailed),
    currency,
  ).waste;

  return {
    currency,
    summary,
    families,
    months,
    undated: undatedRows.length > 0 ? summarise(undatedRows, currency) : null,
    years,
    byMaterial,
    byMaker,
    byColor,
    topPrints: topPrints.slice(0, TOP_PRINTS),
    failed: summarise(failedRows, currency),
    byReason: reasonLines(failedRows, currency),
    successfulWaste: { grams: ok.grams, costAmount: ok.costAmount, unknownPrintCount: ok.unknownPrintCount },
  };
}
