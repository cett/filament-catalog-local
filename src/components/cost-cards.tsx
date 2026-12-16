import Link from "next/link";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import type { CostCards } from "@/server/stats/dashboard-cards";

// The cost cards of the start page: three links into the Costs page, or a guide when no print has a stored cost yet.
// Plain markup, no client code. An unknown value is a dash, never a zero.

type F = ReturnType<typeof makeFormat>;

/** A month as the card's label names it: "2026. dec." in Hungarian, "Dec 2026" in English. */
function monthName(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-GB", { year: "numeric", month: "short" }).format(new Date(y, m - 1, 1));
}

export function CostCardRow({ cards, t, f, locale }: { cards: CostCards; t: TFn; f: F; locale: string }) {
  const cur = cards.currency;
  const money = (v: number | null) => (v === null ? "—" : f.money(v, cur));

  if (!cards.hasCosts) {
    return (
      <div className="card !p-4 text-sm">
        <p className="font-semibold">{t("dash.cost.empty.title")}</p>
        <p className="mt-1 text-muted">{t("dash.cost.empty.hint")}</p>
        <p className="mt-3 flex flex-wrap gap-4">
          <Link href="/purchases" className="link">
            {t("dash.cost.empty.purchases")}
          </Link>
          <Link href="/prints" className="link">
            {t("dash.cost.empty.prints")}
          </Link>
        </p>
      </div>
    );
  }

  const monthCard = cards.thisMonth;
  const rateCard = cards.rate;
  const printCard = cards.print;
  const fmtRange = (x: { family: string; value: number } | null) => (x ? `${x.family} ${f.num(x.value, 2)} ${cur}/g` : "—");

  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      <li>
        <Link href="/costs#costs-monthly" className="card card-hover block !p-4">
          <p className="h-eyebrow">{t("dash.cost.month.label", { month: monthName(monthCard.month, locale) })}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-[28px]">{money(monthCard.cost)}</p>
          <p className="mt-1 text-xs text-muted">
            {f.g(monthCard.grams)} · {t("dash.cost.month.sofar")}
          </p>
          {monthCard.unknownPrintCount > 0 ? (
            <p className="mt-1 text-xs text-muted">
              {t("dash.cost.month.unknown", { count: monthCard.unknownPrintCount, n: f.num(monthCard.unknownPrintCount) })}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted">{t("dash.cost.month.prev", { cost: money(cards.previousMonth.cost) })}</p>
        </Link>
      </li>
      <li>
        <Link href="/costs#costs-material" className="card card-hover block !p-4">
          <p className="h-eyebrow">{t("dash.cost.rate.label")}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-[28px]">
            {rateCard.value === null ? "—" : `${f.num(rateCard.value, 2)} ${cur}/g`}
          </p>
          <p className="mt-1 text-xs text-muted">{t("dash.cost.window")}</p>
          <p className="mt-1 text-xs text-muted">
            {t("dash.cost.rate.range", { low: fmtRange(rateCard.low), high: fmtRange(rateCard.high) })}
          </p>
        </Link>
      </li>
      <li>
        <Link href="/costs#costs-print" className="card card-hover block !p-4">
          <p className="h-eyebrow">{t("dash.cost.perPrint.label")}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-[28px]">{money(printCard.average)}</p>
          <p className="mt-1 text-xs text-muted">{t("dash.cost.window")}</p>
          <p className="mt-1 text-xs text-muted">
            {t("dash.cost.perPrint.sub", {
              median: money(printCard.median),
              failed: printCard.failedShare === null ? "—" : f.num(printCard.failedShare * 100, 0),
            })}
          </p>
        </Link>
      </li>
    </ul>
  );
}
