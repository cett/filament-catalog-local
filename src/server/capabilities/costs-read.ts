import { z } from "zod";
import { getLowStockG } from "../app-settings";
import { todayIso } from "@/lib/format";
import { OUTCOMES, PERIODS, usageFilterOf, windowOf, type CostsParams } from "../costs/params";
import { projectLines } from "../costs/projects";
import { buildCostsView, makerLine, type CostsView } from "../costs/view";
import { buildForecastView, buildStockHistory, buildStockView } from "../costs/stock-view";
import { buildSpendView } from "../costs/spend-view";
import { buildSupplierView } from "../costs/supplier-view";
import { loadSpendOrders } from "../stats/spend";
import { loadStockRows } from "../stats/stock-value";
import { loadHistorySpools, noHistoryExcluded } from "../stats/stock-history";
import { loadSupplierOrders } from "../stats/suppliers";
import { usageRows } from "../stats/usage";
import { getMoneyScope } from "../system-currency";
import { printLabels } from "../prints";
import { defineCapability } from "./types";

// The cost statistics page as reads: the same domain views, with the same window and filters, and nothing written. The page
// builds these views in src/app/costs/page.tsx; the rules of the window and the filters live in server/costs/params.ts, so the
// capability and the page cannot disagree on what a period or a filter means. A read takes a flat input (it travels as a query
// string); an invalid date or id is refused as invalid_input, not ignored as the page does with a bad address.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (v: string): boolean => {
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const day = z
  .string()
  .regex(ISO_DAY, "a date, YYYY-MM-DD")
  .refine(isRealDay, "a real calendar day, YYYY-MM-DD")
  .optional()
  .describe("first or last day, YYYY-MM-DD; when either is given, the period does not apply");
const positiveId = z.number().int().positive().optional();

/** A list that grows with the data is paged: a limit (default 50, at most 200) and an offset, with the total and has_more. */
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
function pageOf<T>(all: readonly T[], limit: number | undefined, offset: number | undefined) {
  const size = limit ?? DEFAULT_LIMIT;
  const skip = offset ?? 0;
  const items = all.slice(skip, skip + size);
  return { total: all.length, offset: skip, limit: size, has_more: skip + items.length < all.length, items };
}

/** A window that ends before it starts is refused: the page would show nothing for it, and a swapped pair is a typo to report. */
const FROM_AFTER_TO = "from is after to";
const notAfter = (a: { from?: string; to?: string }): boolean => !a.from || !a.to || a.from <= a.to;

const windowFields = {
  period: z.enum(PERIODS).optional().describe("the last N months with this one (3, 6, 12) or all time; default 12"),
  from: day,
  to: day,
};

const filterFields = {
  material: z.string().optional().describe("material family, e.g. PLA; empty or omitted: all"),
  maker: z.string().optional().describe("manufacturer; empty or omitted: all"),
  printer_profile_id: positiveId.describe("only prints made on this printer profile"),
  profile_id: positiveId.describe("only this filament profile"),
  color: z.string().optional().describe("colour name; empty or omitted: all"),
  outcome: z.enum(OUTCOMES).optional().describe("all prints, only the successful ones, or only the failed ones; default all"),
};

interface WindowInput {
  period?: (typeof PERIODS)[number];
  from?: string;
  to?: string;
}
interface FilterInput extends WindowInput {
  material?: string;
  maker?: string;
  printer_profile_id?: number;
  profile_id?: number;
  color?: string;
  outcome?: (typeof OUTCOMES)[number];
}

/** The page's state from the flat input: the same shape the page reads from its address. */
function paramsOf(a: FilterInput): CostsParams {
  return {
    period: a.period ?? "12",
    from: a.from ?? "",
    to: a.to ?? "",
    material: (a.material ?? "").trim(),
    maker: (a.maker ?? "").trim(),
    printerProfileId: a.printer_profile_id,
    profileId: a.profile_id,
    color: (a.color ?? "").trim(),
    outcome: a.outcome ?? "all",
    metric: "cost",
    scale: "month",
  };
}

/** The months of a window as the views take them: null start is all time; the end defaults to the running month. */
const monthsOf = (win: { from?: string; to?: string }, now: string) => ({
  startMonth: win.from ? win.from.slice(0, 7) : null,
  endMonth: win.to ? win.to.slice(0, 7) : now,
});

/** The Map of the forecast is a JSON object here: a Map serialises to {}, which would hide the replacement prices. */
const plainReplacement = <T>(m: Map<string, T>): Record<string, T> => Object.fromEntries(m);

export const costReadCapabilities = [
  defineCapability({
    name: "costs_summary",
    description:
      "The cost statistics of the prints for a window and filters: the totals, the months, the material, maker and colour lines, the " +
      "most expensive prints (with their labels) and the failed prints. A print with spools of two makers counts under both. The " +
      "material lines are paged with limit and offset, the maker lines with maker_limit and maker_offset. Every summary has the " +
      "waste (failed prints in full, of successful ones the part entered): grams, cost and share. byReason is the failed prints by " +
      "failure reason, successfulWaste the waste of the successful prints; together they are summary.waste. undated is the total of " +
      "the rows whose date is no month (null when there is none); they are in the summary too, and not in the months or years. " +
      "years is the figures of the months by year: a year holds only what the window holds, and its print counts are not the sum " +
      "of the months', as a print with use in two months counts once. Money is in the system currency; an unknown cost is null, " +
      "not zero. Writes nothing.",
    kind: "read",
    actions: [],
    input: z
      .object({
        ...windowFields,
        ...filterFields,
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`materials to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        offset: z.number().int().min(0).optional().describe("materials to skip; default 0"),
        maker_limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`maker lines to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        maker_offset: z.number().int().min(0).optional().describe("maker lines to skip; default 0"),
      })
      .refine(notAfter, FROM_AFTER_TO),
    run: (a) => {
      const p = paramsOf(a);
      const today = todayIso();
      const win = windowOf(p, today);
      const currency = getMoneyScope().currency;
      const view: CostsView = buildCostsView(usageRows(usageFilterOf(p, win)), currency, monthsOf(win, today.slice(0, 7)));
      const labels = printLabels(view.topPrints.map((x) => x.printId));
      return {
        from: win.from ?? null,
        to: win.to ?? null,
        ...view,
        // the domain caps the most expensive prints at TOP_PRINTS (10) and the colour lines at COLOR_LINES: those lists stay as the view
        // gives them; the material and the maker lines grow with the data, so each is paged on its own
        byMaterial: pageOf(view.byMaterial, a.limit, a.offset),
        byMaker: pageOf(view.byMaker.map(makerLine), a.maker_limit, a.maker_offset),
        topPrints: view.topPrints.map((x) => ({
          ...x,
          label: labels.get(x.printId)?.label ?? null,
          unnamed: labels.get(x.printId)?.unnamed ?? null,
        })),
      };
    },
  }),
  defineCapability({
    name: "costs_projects",
    description:
      "The cost of the prints per project, and per print name for the prints without a project, for a window and filters: the " +
      "kind of each line, its name (null for the unnamed prints), prints, grams, cost (null when unknown, not zero), prints with " +
      "an unknown price, failed prints and the first and last date; the largest cost first. Case, accents and edge spaces do not " +
      `split a group. Paged over all groups: limit 1 to ${MAX_LIMIT} (default ${DEFAULT_LIMIT}) and offset. Money is in the ` +
      "system currency. Writes nothing.",
    kind: "read",
    actions: [],
    input: z
      .object({
        ...windowFields,
        ...filterFields,
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`lines to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        offset: z.number().int().min(0).optional().describe("lines to skip; default 0"),
      })
      .refine(notAfter, FROM_AFTER_TO),
    run: (a) => {
      const p = paramsOf(a);
      const win = windowOf(p, todayIso());
      const currency = getMoneyScope().currency;
      return {
        currency,
        from: win.from ?? null,
        to: win.to ?? null,
        projects: pageOf(projectLines(usageRows(usageFilterOf(p, win)), currency), a.limit, a.offset),
      };
    },
  }),
  defineCapability({
    name: "costs_stock",
    description:
      "The filament on the shelf for a material (all when omitted): the known grams and value per material, the price of each " +
      "profile, and the forecast of the use with its replacement prices. The forecast is null when no active spool exists. The value " +
      "left on the discarded spools is given apart, in total and by the month of the discard, over all time, at the purchase price " +
      "as it is today. history is the value and the grams of the shelf at the end of each month (the running month: now), counted " +
      "back from the events of the spools at today's purchase data, at most 600 months; value is null when spools are on the shelf " +
      "and none is valued, grams is null when none of them has known grams. A spool with no price or in another currency is in the " +
      "grams but not in the value. A spool with no purchase or receipt date, or events that do not give its stored state, is left " +
      "out of the whole history. historyExcluded counts each of these with the value and the grams it keeps out now; for no date " +
      "and unexplained they are null when none on the shelf is known, and unvaluedSpools counts the spools on the shelf that are " +
      "not in the value. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      material: z.string().optional().describe("material family, e.g. PLA; empty or omitted: all"),
    }),
    run: (a) => {
      const material = (a.material ?? "").trim();
      const today = todayIso();
      const currency = getMoneyScope().currency;
      const now = today.slice(0, 7);
      const stockRows = loadStockRows();
      const allUse = usageRows({});
      const stock = buildStockView(stockRows, allUse, currency, now, getLowStockG(), material);
      if (!stock.hasSpools) return { currency, stock, forecast: null, history: [], historyExcluded: noHistoryExcluded() };
      const forecast = buildForecastView(stockRows, allUse, currency, now, material);
      return {
        currency,
        stock,
        forecast: { ...forecast, replacement: plainReplacement(forecast.replacement) },
        ...buildStockHistory(loadHistorySpools(stockRows), currency, now, material),
      };
    },
  }),
  defineCapability({
    name: "costs_spend",
    description:
      "The money spent on filament per month for a window: the monthly rows with a total, the orders with no date, the summary, " +
      "the purchase price per kg over time and the purchase against the usage per material. years is the monthly rows added up by " +
      "year: a year holds only the months of the window. Not paged: the price points are one per " +
      "material and month, so the window bounds them (at most 600 months), and the gaps are one per material. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ ...windowFields }).refine(notAfter, FROM_AFTER_TO),
    run: (a) => {
      const today = todayIso();
      const win = windowOf(paramsOf(a), today);
      const currency = getMoneyScope().currency;
      const now = today.slice(0, 7);
      return buildSpendView(loadSpendOrders(), usageRows({}), currency, now, monthsOf(win, now));
    },
  }),
  defineCapability({
    name: "costs_suppliers",
    description:
      "The sellers of the filament for a window, in the order of the page: the ranked sellers (spend descending), the sellers " +
      "with too few orders to rank (group few), then the orders with no seller (group unknown). The comparison per material is " +
      "the second list. Both lists are paged: limit 1 to 200 (default 50) and offset, with total and has_more; comparison_limit " +
      "and comparison_offset page the comparison the same way. Money is in the system currency. Writes nothing.",
    kind: "read",
    actions: [],
    input: z
      .object({
        ...windowFields,
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`sellers to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        offset: z.number().int().min(0).optional().describe("sellers to skip; default 0"),
        comparison_limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`comparison rows to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        comparison_offset: z.number().int().min(0).optional().describe("comparison rows to skip; default 0"),
      })
      .refine(notAfter, FROM_AFTER_TO),
    run: (a) => {
      const today = todayIso();
      const win = windowOf(paramsOf(a), today);
      const currency = getMoneyScope().currency;
      const view = buildSupplierView(loadSupplierOrders(), currency, { from: win.from ?? null, to: win.to ?? null });
      const sellers = [
        ...view.ranked.map((s) => ({ group: "ranked" as const, ...s })),
        ...view.few.map((s) => ({ group: "few" as const, ...s })),
        ...(view.unknown ? [{ group: "unknown" as const, ...view.unknown }] : []),
      ];
      return {
        currency,
        from: view.from,
        to: view.to,
        hasOrders: view.hasOrders,
        minRankedOrders: view.minRankedOrders,
        totals: view.totals,
        excluded: view.excluded,
        sellers: pageOf(sellers, a.limit, a.offset),
        comparison: pageOf(view.comparison, a.comparison_limit, a.comparison_offset),
      };
    },
  }),
];
