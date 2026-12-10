import type { Fmt } from "@/components/catalog-page/profile-card";
import type { TFn } from "@/i18n/core";
import type { DryingAdvice } from "@/lib/drying-advice";
import type { HygroscopicLevel } from "@/lib/drying";

/** What the use form needs from the advice of a spool: the days, or null when nothing is advised. */
export function noticeOf(advice: DryingAdvice | undefined): { days: number } | null {
  return advice ? { days: advice.days } : null;
}

/**
 * "Moisture sensitivity: Medium (drying advised after 7 days)": the line under a profile's name on the filament page and on its
 * catalog card. The same text in both places; the days come from the thresholds in effect (the Equipment page can change them).
 */
export function moistureLine(t: TFn, m: { level: HygroscopicLevel; days: number }): string {
  return t("drying.moisture.line", { level: t(`drying.level.${m.level}`), count: m.days });
}

/**
 * "Drying advised (N days)" under a spool's status, in the catalog's spool table and on the filament page. Renders nothing unless
 * the spool has advice. The tooltip gives the level, the threshold and the date the age counts from.
 */
export function DryingBadge({ advice, t, fm }: { advice: DryingAdvice | null; t: TFn; fm: Fmt }) {
  if (!advice) return null;
  const title = t(advice.reference === "dried" ? "drying.advised.titleDried" : "drying.advised.titleOpened", {
    count: advice.threshold,
    level: t(`drying.level.${advice.level}`),
    date: fm.date(advice.date),
  });
  return (
    <span className="badge badge-warn mt-1" title={title}>
      {t("drying.advised.badge", { count: advice.days })}
    </span>
  );
}
