import { forecast, type MaterialGrams } from "./forecast";
import type { StockRow } from "./stock-value";

// How long the stock lasts at the current pace ("supply"), per material and in all. The stock is the grams on the shelf by the
// app's one stock rule (StockRow.stockG); the pace is the expected monthly rhythm of the usage forecast (the average of the last
// three complete months, the running month never in it). The result is a planning figure in months, not a cost, and it is
// shown as an estimate. It does not predict WHEN to buy (purchases come in lumps: sales, many spools in one order): the months
// of supply is what it says instead.
//
// Pure functions: the running month comes in from the caller, there is no clock here.

export type SupplyStatus =
  /** a rhythm is known and positive: `months` is the stock over the rhythm */
  | "ok"
  /** fewer complete months of usage than the forecast needs: no months, never a guess from a short history */
  | "notEnoughData"
  /** enough history, but the rhythm is zero: nothing was used lately, so no number is made up */
  | "noUsage";

export interface Supply {
  /** null for the row of all materials together */
  materialFamily: string | null;
  /** active (sealed, open) spools of the material */
  activeSpools: number;
  /** the known grams on the shelf; the spools whose grams are unknown are not in it, they are counted apart */
  stockG: number;
  unknownStockSpools: number;
  /** true when some of the grams are an estimated remainder: the months are an estimate on an estimate */
  hasEstimate: boolean;
  /** open spools at or under the low-stock limit (the catalogue's own rule: an open spool with a known stock) */
  lowSpools: number;
  /** the expected monthly use in grams, null when there is not enough history */
  rhythmGPerMonth: number | null;
  /** stockG / rhythmGPerMonth, null unless status is "ok" */
  months: number | null;
  status: SupplyStatus;
}

function supplyOf(materialFamily: string | null, spools: StockRow[], series: MaterialGrams[], now: string, lowStockG: number): Supply {
  const active = spools.filter((s) => s.status === "sealed" || s.status === "open");
  const known = active.filter((s) => s.stockG !== null);
  const stockG = known.reduce((a, s) => a + (s.stockG as number), 0);
  const f = forecast(series, now, null);
  const rhythm = f.enough ? f.shortAverageG : null;
  const status: SupplyStatus = rhythm === null ? "notEnoughData" : rhythm > 0 ? "ok" : "noUsage";
  return {
    materialFamily,
    activeSpools: active.length,
    stockG,
    unknownStockSpools: active.length - known.length,
    hasEstimate: known.some((s) => s.stockBasis === "estimate"),
    lowSpools: active.filter((s) => s.status === "open" && s.stockG !== null && s.stockG <= lowStockG).length,
    rhythmGPerMonth: rhythm,
    months: status === "ok" ? stockG / (rhythm as number) : null,
    status,
  };
}

/**
 * The supply of every material that has an active spool or a usage history, and of all of them together. Demo spools are left
 * out as soon as a real spool exists (the rule of the rest of the stock model). The pooled row uses the pooled series, so its
 * rhythm is the sum of the materials' rhythms.
 */
export function supply(spools: StockRow[], usage: MaterialGrams[], now: string, lowStockG: number): { total: Supply; materials: Supply[] } {
  const rows = spools.some((s) => !s.isDemo) ? spools.filter((s) => !s.isDemo) : spools;
  const families = new Set<string>([...rows.map((s) => s.materialFamily), ...usage.map((u) => u.materialFamily)]);
  const materials = [...families].sort().map((family) =>
    supplyOf(
      family,
      rows.filter((s) => s.materialFamily === family),
      usage.filter((u) => u.materialFamily === family),
      now,
      lowStockG,
    ),
  );
  return { total: supplyOf(null, rows, usage, now, lowStockG), materials };
}
