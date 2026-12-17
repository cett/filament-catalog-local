import type { TFn } from "@/i18n/core";
import type { BulkImportReport } from "./import-csv";

/**
 * The status line after an import. "Matching" is only the exact matches: the uncertain ones are part of `skipped` too, but they
 * get their own sentence with their count and the first few profile names (the same shape as the error list).
 */
export function importSummary(r: BulkImportReport & { spools: number; purchases: number }, t: TFn): string {
  const uncertain = r.uncertain;
  const counts = { created: r.created, purchases: r.purchases, spools: r.spools, skipped: r.skipped - (uncertain?.count ?? 0) };
  let msg = r.errors.length
    ? t("data.import.summaryWithErrors", { ...counts, count: r.errors.length, list: r.errors.slice(0, 3).join(" | ") })
    : t("data.import.summary", counts);
  if (uncertain) msg += ". " + t("data.import.uncertain", { count: uncertain.count, list: uncertain.names.join(" | ") });
  if (r.otherCurrency) msg += ". " + t("data.import.otherCurrency", { ...r.otherCurrency });
  return msg;
}

/**
 * The colour of the status line after an import: red only when the import brought in nothing at all (no profile, no purchase, no
 * spool) and there is at least one error line. With something imported, the error lines are a warning beside a partial success
 * (a purchase that came in without its shop address, a purchase left out), so the line stays neutral. A file with no errors is
 * never red, even when it brought in nothing new (everything was already stored).
 */
export function importFlashKind(r: { created: number; purchases: number; spools: number; errors: readonly unknown[] }): "ok" | "err" {
  return r.created + r.purchases + r.spools === 0 && r.errors.length > 0 ? "err" : "ok";
}
