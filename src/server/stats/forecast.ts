// A simple usage forecast, shown as an estimate: the average of the last complete months, with no season and no trend.
// Pure functions: the current month comes in from the caller (there is no clock here), so the tests fix it.
//
// The running month is never part of an average and is never a forecast month: the averages use the three (and six)
// complete months before it, the forecast starts the month after it.

/** The parameters of the forecast, in one place. */
export const FORECAST = {
  /** the short window: the last complete months whose average is the expected rhythm */
  shortMonths: 3,
  /** the long window: used for the low or high end of the band, only when there are this many complete months */
  longMonths: 6,
  /** below this many complete months since the first usage, no forecast is shown */
  minMonths: 3,
  /** how many months ahead the forecast goes */
  horizonMonths: 3,
} as const;

/** YYYY-MM plus n months (n may be negative). */
export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${String(yy).padStart(4, "0")}-${String(mm + 1).padStart(2, "0")}`;
}

/** Whole months from `from` to `to` (to - from); negative when `to` is earlier. */
export function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));
}

export interface GramsByMonth {
  /** YYYY-MM */
  month: string;
  grams: number;
}

export interface ForecastMonth {
  month: string;
  grams: number;
  /** grams x the replacement price per gram; null when no replacement price is known */
  cost: number | null;
}

export type ScenarioKey = "low" | "expected" | "cautious";

export interface Forecast {
  /** false when fewer than `minMonths` complete months have passed since the first usage: nothing is shown then */
  enough: boolean;
  /** complete months from the first usage up to the month before `now` */
  completeMonths: number;
  /** the average of the last `shortMonths` complete months (zeros included), null when not enough */
  shortAverageG: number | null;
  /** the average of the last `longMonths` complete months, null when there are fewer complete months */
  longAverageG: number | null;
  /** the band the monthly rhythm lies in: low = the smaller of the two averages, high = the larger; null when not enough */
  band: { low: number; high: number } | null;
  /** three scenarios: low end, expected (the short average), cautious (the high end of the band) */
  scenarios: { key: ScenarioKey; gramsPerMonth: number; months: ForecastMonth[]; totalGrams: number; totalCost: number | null }[];
}

/**
 * The forecast from a monthly grams series. `now` is the running month (YYYY-MM), which is excluded everywhere.
 * `replacementPerG` is the price per gram a replacement is expected to cost (the caller's purchase-side figure); null leaves
 * every cost null.
 */
export function forecast(series: GramsByMonth[], now: string, replacementPerG: number | null): Forecast {
  const grams = new Map<string, number>();
  for (const p of series) grams.set(p.month, (grams.get(p.month) ?? 0) + p.grams);
  const used = [...grams.keys()].filter((m) => (grams.get(m) ?? 0) > 0 && m < now).sort();
  const first = used[0];
  const completeMonths = first === undefined ? 0 : Math.max(0, monthsBetween(first, now));
  const enough = completeMonths >= FORECAST.minMonths;
  const average = (n: number): number => {
    let sum = 0;
    for (let i = 1; i <= n; i += 1) sum += grams.get(addMonths(now, -i)) ?? 0;
    return sum / n;
  };
  if (!enough) {
    return { enough, completeMonths, shortAverageG: null, longAverageG: null, band: null, scenarios: [] };
  }
  const shortAverageG = average(FORECAST.shortMonths);
  const longAverageG = completeMonths >= FORECAST.longMonths ? average(FORECAST.longMonths) : null;
  const a = shortAverageG;
  const b = longAverageG ?? shortAverageG;
  const band = { low: Math.min(a, b), high: Math.max(a, b) };
  const make = (key: ScenarioKey, gramsPerMonth: number): Forecast["scenarios"][number] => {
    const months: ForecastMonth[] = [];
    for (let i = 1; i <= FORECAST.horizonMonths; i += 1) {
      const month = addMonths(now, i);
      months.push({ month, grams: gramsPerMonth, cost: replacementPerG === null ? null : gramsPerMonth * replacementPerG });
    }
    const totalGrams = gramsPerMonth * FORECAST.horizonMonths;
    return {
      key,
      gramsPerMonth,
      months,
      totalGrams,
      totalCost: replacementPerG === null ? null : totalGrams * replacementPerG,
    };
  };
  return {
    enough,
    completeMonths,
    shortAverageG,
    longAverageG,
    band,
    scenarios: [make("low", band.low), make("expected", a), make("cautious", band.high)],
  };
}
