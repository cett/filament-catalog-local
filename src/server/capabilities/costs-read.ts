import { z } from "zod";
import { getLowStockG } from "../app-settings";
import { todayIso } from "@/lib/format";
import { OUTCOMES, PERIODS, windowOf, type CostsParams } from "../costs/params";
import { buildCostsView, type CostsView } from "../costs/view";
import { buildForecastView, buildStockView } from "../costs/stock-view";
import { buildSpendView } from "../costs/spend-view";
import { buildSupplierView } from "../costs/supplier-view";
import { loadSpendOrders } from "../stats/spend";
import { loadStockRows } from "../stats/stock-value";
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
      "The cost statistics of the prints for a window and filters: the totals, the months, the material and colour lines, the most " +
      "expensive prints (with their labels) and the failed prints. Money is in the system currency; an unknown cost is null, not zero. " +
      "Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ ...windowFields, ...filterFields }),
    run: (a) => {
      const p = paramsOf(a);
      const today = todayIso();
      const win = windowOf(p, today);
      const currency = getMoneyScope().currency;
      const rows = usageRows({
        from: win.from,
        to: win.to,
        materialFamily: p.material || undefined,
        manufacturer: p.maker || undefined,
        printerProfileId: p.printerProfileId,
        outcome: p.outcome,
      }).filter((r) => (p.profileId === undefined || r.profileId === p.profileId) && (p.color === "" || r.colorName === p.color));
      const view: CostsView = buildCostsView(rows, currency, monthsOf(win, today.slice(0, 7)));
      const labels = printLabels(view.topPrints.map((x) => x.printId));
      return {
        from: win.from ?? null,
        to: win.to ?? null,
        ...view,
        topPrints: view.topPrints.map((x) => ({
          ...x,
          label: labels.get(x.printId)?.label ?? null,
          unnamed: labels.get(x.printId)?.unnamed ?? null,
        })),
      };
    },
  }),
  defineCapability({
    name: "costs_stock",
    description:
      "The filament on the shelf for a material (all when omitted): the known grams and value per material, the price of each " +
      "profile, and the forecast of the use with its replacement prices. The forecast is null when no active spool exists. Writes nothing.",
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
      if (!stock.hasSpools) return { currency, stock, forecast: null };
      const forecast = buildForecastView(stockRows, allUse, currency, now, material);
      return { currency, stock, forecast: { ...forecast, replacement: plainReplacement(forecast.replacement) } };
    },
  }),
  defineCapability({
    name: "costs_spend",
    description:
      "The money spent on filament per month for a window: the monthly rows with a total, the orders with no date, the summary, " +
      "the purchase price per kg over time and the purchase against the usage per material. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ ...windowFields }),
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
      "The sellers of the filament compared per material for a window: the ranked sellers (spend descending), the sellers with too " +
      "few orders to rank, and the orders with no seller. Money is in the system currency. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ ...windowFields }),
    run: (a) => {
      const today = todayIso();
      const win = windowOf(paramsOf(a), today);
      const currency = getMoneyScope().currency;
      return buildSupplierView(loadSupplierOrders(), currency, { from: win.from ?? null, to: win.to ?? null });
    },
  }),
];
