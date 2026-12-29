import { addMonths } from "@/server/stats/forecast";
import type { UsageFilter } from "@/server/stats/usage";

// The address of the cost statistics page holds the whole state of its filters, so a link can be shared and the back button
// works. Every value is read here, once, and an invalid one is ignored (the default applies), never shown as an error.

export const PERIODS = ["3", "6", "12", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const OUTCOMES = ["all", "ok", "failed"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface CostsParams {
  period: Period;
  /** explicit dates, YYYY-MM-DD; when either is set, the period does not apply */
  from: string;
  to: string;
  material: string;
  maker: string;
  printerProfileId: number | undefined;
  profileId: number | undefined;
  color: string;
  outcome: Outcome;
  /** the monthly chart shows the cost (default) or the grams */
  metric: "cost" | "g";
  /** the print cost and the spend by month (default) or by year; one choice for both sections */
  scale: "month" | "year";
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day as YYYY-MM-DD, or "": 2026-02-31 and 2026-13-01 are not days. */
const day = (v: string | undefined): string => {
  if (!v || !ISO_DAY.test(v)) return "";
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? v : "";
};
const positive = (v: string | undefined): number | undefined => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** The state of the page from its address. `today` is the server's local day (YYYY-MM-DD). */
export function parseParams(sp: Record<string, string | undefined>): CostsParams {
  const period = (PERIODS as readonly string[]).includes(sp.period ?? "") ? (sp.period as Period) : "12";
  const outcome = (OUTCOMES as readonly string[]).includes(sp.outcome ?? "") ? (sp.outcome as Outcome) : "all";
  return {
    period,
    from: day(sp.from),
    to: day(sp.to),
    material: (sp.material ?? "").trim(),
    maker: (sp.maker ?? "").trim(),
    printerProfileId: positive(sp.printer),
    profileId: positive(sp.profile),
    color: (sp.color ?? "").trim(),
    outcome,
    metric: sp.metric === "g" ? "g" : "cost",
    scale: sp.scale === "year" ? "year" : "month",
  };
}

/**
 * The date window of the page. Explicit dates win over the period. A period of N months is the running month and the N - 1
 * before it, so "12" is the last twelve months with this one. "all" has no start.
 */
export function windowOf(p: CostsParams, today: string): { from?: string; to?: string } {
  if (p.from || p.to) return { from: p.from || undefined, to: p.to || undefined };
  if (p.period === "all") return {};
  const thisMonth = today.slice(0, 7);
  return { from: `${addMonths(thisMonth, -(Number(p.period) - 1))}-01` };
}

/**
 * The filter of the usage rows for the page's state and its window. The page and the cost capabilities build it here, so they
 * cut the same rows.
 */
export function usageFilterOf(p: CostsParams, win: { from?: string; to?: string }): UsageFilter {
  return {
    from: win.from,
    to: win.to,
    materialFamily: p.material || undefined,
    manufacturer: p.maker || undefined,
    printerProfileId: p.printerProfileId,
    profileId: p.profileId,
    color: p.color || undefined,
    outcome: p.outcome,
  };
}

/** The query string of the page for the given state; the default values are left out, so the plain address stays short. */
export function hrefOf(p: CostsParams, over: Partial<CostsParams> = {}): string {
  const s = { ...p, ...over };
  const q = new URLSearchParams();
  if (s.period !== "12") q.set("period", s.period);
  if (s.from) q.set("from", s.from);
  if (s.to) q.set("to", s.to);
  if (s.material) q.set("material", s.material);
  if (s.maker) q.set("maker", s.maker);
  if (s.printerProfileId !== undefined) q.set("printer", String(s.printerProfileId));
  if (s.profileId !== undefined) q.set("profile", String(s.profileId));
  if (s.color) q.set("color", s.color);
  if (s.outcome !== "all") q.set("outcome", s.outcome);
  if (s.metric !== "cost") q.set("metric", s.metric);
  if (s.scale !== "month") q.set("scale", s.scale);
  const text = q.toString();
  return text ? `/costs?${text}` : "/costs";
}

/**
 * True when a year's figures do not stand for the whole year: the window starts after 1 January or ends before 31 December of
 * it, or the year is not over yet (the running one, or a later one an explicit end reaches into).
 */
export function isPartialYear(year: string, win: { from?: string; to?: string }, runningYear: string): boolean {
  if (year >= runningYear) return true;
  return (win.from !== undefined && win.from > `${year}-01-01`) || (win.to !== undefined && win.to < `${year}-12-31`);
}

/** The last day of a YYYY-MM month, as YYYY-MM-DD. */
export function lastDayOf(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, "0")}`;
}
