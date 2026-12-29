import Link from "next/link";
import type { ReactNode } from "react";
import { CostColumns, type CostColumn } from "@/components/cost-columns";
import { DataTable } from "@/components/data-table";
import { Section } from "@/components/ui";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import type { SpendTotals } from "@/server/stats/spend";
import { valueState } from "@/lib/spend-value";
import { isPartialYear, lastDayOf, type CostsParams } from "@/server/costs/params";
import type { SpendView } from "@/server/costs/spend-view";
import { PartialMark, ScaleChips } from "./scale";

// The spend: what the orders cost, by the month or the year of purchase. A section of its own, in its own colour, never mixed with
// the cost of use. Read only. An unknown value is a dash in every cell; a partly known one is "at least" its known part; a known
// zero is "0". The months (or the years) and the undated orders add up to the total.

type F = ReturnType<typeof makeFormat>;

const SPEND_COLOR = "#b45309";

function monthTitle(month: string, locale: string): string {
  // noon, so the local time zone cannot move the day across the month
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(new Date(`${month}-01T12:00:00`));
}

function monthShort(month: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(`${month}-01T12:00:00`));
}

/** A ratio as a signed whole percentage: 0.25 = "+25 %". Only shown for a complete figure, by the caller. */
function signedPercent(ratio: number, f: F): string {
  return `${ratio > 0 ? "+" : ""}${f.num(ratio * 100, 0)} %`;
}

function SpendRow({ label, row, f, cur, t, strong }: { label: ReactNode; row: SpendTotals; f: F; cur: string; t: TFn; strong?: boolean }) {
  const state = valueState(row);
  const money = (v: number) => (state === "unknown" ? "—" : f.money(v, cur));
  const spendText =
    state === "unknown" ? "—" : state === "partly" ? t("spend.partial", { value: f.money(row.spend, cur) }) : money(row.spend);
  return (
    <tr className={strong ? "font-medium" : undefined}>
      <td className="min-w-[10rem]">{label}</td>
      <td className="text-right tabular-nums">{spendText}</td>
      <td className="text-right tabular-nums">{money(row.shipping)}</td>
      <td className="text-right tabular-nums">{money(row.discount)}</td>
      <td className="text-right tabular-nums">{f.num(row.orders)}</td>
      <td className="text-right tabular-nums">{f.num(row.ordersWithValue - row.enteredOrders)}</td>
      <td className="text-right tabular-nums">{f.num(row.unknownValueOrders)}</td>
    </tr>
  );
}

/** One column of the chart and one row of the table: a month or a year of the spend. */
interface SpendPeriodRow {
  key: string;
  label: string;
  year?: string;
  title: string;
  partial: boolean;
  totals: SpendTotals;
}

function periodRows(view: SpendView, p: CostsParams, win: { from?: string; to?: string }, today: string, locale: string) {
  if (p.scale === "month") {
    return view.months.map((m, i): SpendPeriodRow => ({
      key: m.month,
      label: monthShort(m.month, locale),
      year: i === 0 || m.month.slice(5, 7) === "01" ? m.month.slice(0, 4) : undefined,
      title: monthTitle(m.month, locale),
      partial: false,
      totals: m,
    }));
  }
  // the spend is cut by whole months, so a window that starts inside January still holds all of it
  const wholeMonths = {
    from: win.from ? `${win.from.slice(0, 7)}-01` : undefined,
    to: win.to ? lastDayOf(win.to.slice(0, 7)) : undefined,
  };
  return view.years.map((y): SpendPeriodRow => ({
    key: y.year,
    label: y.year,
    title: y.year,
    partial: isPartialYear(y.year, wholeMonths, today.slice(0, 4)),
    totals: y,
  }));
}

export function SpendSection({
  view,
  p,
  win,
  today,
  f,
  t,
  locale,
}: {
  view: SpendView;
  p: CostsParams;
  win: { from?: string; to?: string };
  today: string;
  f: F;
  t: TFn;
  locale: string;
}) {
  const cur = view.currency;
  const yearly = p.scale === "year";

  if (!view.hasOrders) {
    return (
      <Section id="costs-spend" title={t("spend.title")} className="mb-6">
        <p className="text-sm text-muted">{t("spend.empty")}</p>
      </Section>
    );
  }

  const unknownCount = view.total.unknownValueOrders;
  const summedCount = view.total.ordersWithValue - view.total.enteredOrders;
  const periods = periodRows(view, p, win, today, locale);
  const columns: CostColumn[] = periods.map(({ label, year, title, totals }) => {
    const state = valueState(totals);
    const money = f.money(totals.spend, cur);
    return {
      label,
      year,
      title,
      total: state === "unknown" ? 0 : totals.spend,
      valueText: state === "unknown" ? "—" : state === "partly" ? t("spend.partial", { value: money }) : money,
      segments:
        totals.spend > 0 && state !== "unknown"
          ? [{ key: "spend", name: t("spend.col.spend"), value: totals.spend, color: SPEND_COLOR }]
          : [],
    };
  });

  const notes: string[] = [];
  if (summedCount > 0) notes.push(t("spend.note.summed", { count: summedCount, n: f.num(summedCount) }));
  if (view.excluded.otherCurrency > 0) {
    notes.push(t("spend.note.otherCurrency", { count: view.excluded.otherCurrency, n: f.num(view.excluded.otherCurrency) }));
  }
  if (view.excluded.demo > 0) notes.push(t("spend.note.demo", { count: view.excluded.demo, n: f.num(view.excluded.demo) }));
  if (view.undated.orders > 0) notes.push(t(yearly ? "spend.note.undatedSumYearly" : "spend.note.undatedSum"));
  if (view.acquisition.linesWithoutFigure > 0) {
    notes.push(
      t("spend.note.linesWithoutFigure", { count: view.acquisition.linesWithoutFigure, n: f.num(view.acquisition.linesWithoutFigure) }),
    );
  }

  return (
    <Section
      id="costs-spend"
      title={t("spend.title")}
      action={
        <span className="flex text-sm">
          <ScaleChips p={p} label={t("costs.scale.spend")} t={t} />
        </span>
      }
      className="mb-6"
    >
      <p className="mb-4 text-sm text-muted">{t(yearly ? "spend.explainYearly" : "spend.explain")}</p>
      <CostColumns columns={columns} ariaLabel={t("spend.title")} />
      <DataTable className="mt-4 overflow-x-auto" tableClassName="min-w-[640px]">
        <thead>
          <tr>
            <th>{t(yearly ? "costs.col.year" : "costs.col.month")}</th>
            <th className="text-right">{t("spend.col.spend")}</th>
            <th className="text-right">{t("spend.col.shipping")}</th>
            <th className="text-right">{t("spend.col.discount")}</th>
            <th className="text-right">{t("spend.col.orders")}</th>
            <th className="text-right">{t("spend.col.summed")}</th>
            <th className="text-right">{t("spend.col.unknown")}</th>
          </tr>
        </thead>
        <tbody>
          {periods.map(({ key, title, partial, totals }) => (
            <SpendRow
              key={key}
              label={
                <>
                  {title}
                  {partial ? <PartialMark t={t} /> : null}
                </>
              }
              row={totals}
              f={f}
              cur={cur}
              t={t}
            />
          ))}
          {view.undated.orders > 0 ? <SpendRow label={t("spend.undated")} row={view.undated} f={f} cur={cur} t={t} /> : null}
          <SpendRow label={t("spend.total")} row={view.total} f={f} cur={cur} t={t} strong />
        </tbody>
      </DataTable>
      <div className="mt-3 space-y-1 text-sm text-muted">
        {unknownCount > 0 ? (
          <p>
            {t("spend.note.unknownValue", { count: unknownCount, n: f.num(unknownCount) })}{" "}
            <Link href="/purchases" className="link">
              {t("spend.link.purchases")}
            </Link>
          </p>
        ) : null}
        {notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>

      {view.acquisition.points.length > 0 ? (
        <>
          <h3 className="mb-1 mt-6 font-medium">{t("spend.acq.title")}</h3>
          <p className="mb-3 text-sm text-muted">{t("spend.acq.explain")}</p>
          <DataTable className="overflow-x-auto" tableClassName="min-w-[480px]">
            <thead>
              <tr>
                <th>{t("spend.acq.col.material")}</th>
                <th>{t("costs.col.month")}</th>
                <th className="text-right">{t("spend.acq.col.perKg")}</th>
                <th>{t("spend.acq.col.coverage")}</th>
              </tr>
            </thead>
            <tbody>
              {view.acquisition.points.map((p) => (
                <tr key={`${p.materialFamily}-${p.month}`}>
                  <td className="min-w-[10rem]">{p.materialFamily}</td>
                  <td>{monthTitle(p.month, locale)}</td>
                  <td className="text-right tabular-nums">{f.money(p.costPerKg, cur)}</td>
                  <td>{t("spend.acq.coverage", { used: f.num(p.itemsUsed), total: f.num(p.itemsTotal) })}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </>
      ) : null}

      {view.gaps.length > 0 ? (
        <>
          <h3 className="mb-1 mt-6 font-medium">{t("spend.gap.title")}</h3>
          <p className="mb-3 text-sm text-muted">{t("spend.gap.explain")}</p>
          <DataTable className="overflow-x-auto" tableClassName="min-w-[640px]">
            <thead>
              <tr>
                <th>{t("spend.acq.col.material")}</th>
                <th className="text-right">{t("spend.gap.col.purchase")}</th>
                <th className="text-right">{t("spend.gap.col.usage")}</th>
                <th className="text-right">{t("spend.gap.col.gap")}</th>
                <th>{t("spend.gap.col.purchaseCoverage")}</th>
                <th>{t("spend.gap.col.usageCoverage")}</th>
              </tr>
            </thead>
            <tbody>
              {view.gaps.map((g) => (
                <tr key={g.materialFamily}>
                  <td className="min-w-[10rem]">{g.materialFamily}</td>
                  <td className="text-right tabular-nums">{f.money(g.purchasePerKg, cur)}</td>
                  <td className="text-right tabular-nums">{g.usageKg > 0 ? f.money(g.usagePerKg, cur) : "—"}</td>
                  <td className="text-right tabular-nums">
                    {g.usageKg > 0 && Number.isFinite(g.gapRatio) ? signedPercent(g.gapRatio, f) : "—"}
                  </td>
                  <td>{t("spend.gap.purchaseCoverage", { used: f.num(g.purchaseItemsUsed), total: f.num(g.purchaseItemsTotal) })}</td>
                  <td>{t("spend.gap.usageCoverage", { known: f.num(g.usageGramsKnown, 0), all: f.num(g.usageGramsAll, 0) })}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </>
      ) : null}
    </Section>
  );
}
