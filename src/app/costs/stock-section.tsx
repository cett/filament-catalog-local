import Link from "next/link";
import { CostColumns, type CostColumn } from "@/components/cost-columns";
import { DataTable } from "@/components/data-table";
import { Section } from "@/components/ui";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import type { Supply } from "@/server/stats/coverage";
import { Tile } from "./tile";
import { PRICE_LINES, UNASSIGNED_LINES, type StockView } from "@/server/costs/stock-view";
import type { CostsParams } from "@/server/costs/params";
import { historyByYear, type ExcludedSpools, type StockHistory, type StockHistoryMonth } from "@/server/stats/stock-history";
import { ScaleChips } from "./scale";

// The shelf: what the spools are worth, how long they last, what left a spool without a print, and what a gram of each filament
// cost to buy. Read only, and independent of the period of the page (only the material filter applies), except the history of
// the value, which shows the months of the period. An unknown value is a dash, a known zero is "0": in every cell, not only on
// the tiles.

type F = ReturnType<typeof makeFormat>;

/** How long a supply lasts, as the table and the cards word it. Never a number where the model has none. */
function SupplyText({ s, t, f }: { s: Supply; t: TFn; f: F }) {
  if (s.status === "ok" && s.months !== null) {
    return <>{t("stock.supply.months", { count: Math.round(s.months * 10) / 10, n: f.num(s.months, 1) })}</>;
  }
  return <span className="italic text-faint">{s.status === "noUsage" ? t("stock.supply.noUsage") : t("stock.supply.notEnough")}</span>;
}

/** "2026-07" as the month's name and year; noon, so the local time zone cannot move the day across the month. */
function monthTitle(month: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(new Date(`${month}-01T12:00:00`));
}

/** The loss of the discarded spools, a line per month. Nothing to show without a discard. */
function DiscardedMonths({ view, f, t, locale }: { view: StockView; f: F; t: TFn; locale: string }) {
  const months = view.stock.discardedByMonth;
  if (months.length === 0) return null;
  return (
    <div className="mb-6">
      <h3 className="mb-2 text-sm font-semibold">{t("stock.discardedMonths.title")}</h3>
      <p className="mb-3 max-w-3xl text-sm text-muted">{t("stock.discardedMonths.explain")}</p>
      <DataTable className="overflow-x-auto" tableClassName="min-w-[420px]">
        <thead>
          <tr>
            <th>{t("costs.col.month")}</th>
            <th className="text-right">{t("stock.col.spools")}</th>
            <th className="text-right">{t("costs.col.grams")}</th>
            <th className="text-right">{t("stock.col.value")}</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month ?? ""}>
              <td className="min-w-[10rem]">{m.month === null ? t("stock.discardedMonths.noDate") : monthTitle(m.month, locale)}</td>
              <td className="text-right tabular-nums">{f.num(m.spools)}</td>
              <td className="text-right tabular-nums">{m.grams === null ? "—" : f.g(m.grams)}</td>
              <td className="text-right tabular-nums">
                {m.value === null ? "—" : f.money(m.value, view.currency)}
                {m.value !== null && m.unknownSpools > 0 ? (
                  <span className="block text-xs text-faint">
                    {t("stock.discardedMonths.unknown", { count: m.unknownSpools, n: f.num(m.unknownSpools) })}
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

/** What the history needs on top of the shelf: the data, and the page's state for its switch and its period. */
export interface HistoryProps {
  data: StockHistory;
  p: CostsParams;
  win: { from?: string; to?: string };
}

const HISTORY_COLOR = "#0f766e";

function monthShort(month: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(`${month}-01T12:00:00`));
}

/** One column of the chart and one row of the table: a month, or a year at its last month of the period. */
interface HistoryRow extends Omit<StockHistoryMonth, "month"> {
  key: string;
  label: string;
  year?: string;
  title: string;
  /** a year whose figures are not of December: which month they are of */
  asOf?: string;
}

/** The months of the page's period, or the years made of them. */
function historyRows({ data, p, win }: HistoryProps, t: TFn, locale: string): HistoryRow[] {
  const from = win.from?.slice(0, 7);
  const to = win.to?.slice(0, 7);
  const months = data.history.filter((m) => (!from || m.month >= from) && (!to || m.month <= to));
  if (p.scale === "month") {
    return months.map((m, i) => ({
      ...m,
      key: m.month,
      label: monthShort(m.month, locale),
      year: i === 0 || m.month.endsWith("-01") ? m.month.slice(0, 4) : undefined,
      title: monthTitle(m.month, locale),
    }));
  }
  return historyByYear(months).map((y) => ({
    ...y,
    key: y.year,
    label: y.year,
    year: undefined,
    title: y.year,
    asOf: y.month.endsWith("-12") ? undefined : t("stock.history.asOf", { month: monthTitle(y.month, locale) }),
  }));
}

/** The spools left out of the history, a sentence per reason. */
function historyNotes({ data }: HistoryProps, f: F, t: TFn, cur: string): string[] {
  const { noPrice, otherCurrency, noDate, unexplained } = data.historyExcluded;
  const count = (spools: number) => ({ count: spools, n: f.num(spools) });
  const notes: string[] = [];
  if (noPrice.spools > 0) notes.push(t("stock.history.noPrice", count(noPrice.spools)));
  if (otherCurrency.spools > 0) notes.push(t("stock.history.otherCurrency", count(otherCurrency.spools)));
  // the sentence of a reason that keeps spools off the shelf out: an unknown figure is a dash, and a sum of the known ones only says so
  const keptOut = (key: "stock.history.noDate" | "stock.history.unexplained", x: ExcludedSpools) => {
    if (x.spools === 0) return;
    const value = x.value === null ? "—" : f.money(x.value, cur);
    const sentence = t(key, { ...count(x.spools), grams: f.g(x.grams), value });
    const partial = x.grams !== null && x.unvaluedSpools > 0 ? ` ${t("stock.history.partial", count(x.unvaluedSpools))}` : "";
    notes.push(sentence + partial);
  };
  keptOut("stock.history.noDate", noDate);
  keptOut("stock.history.unexplained", unexplained);
  return notes;
}

/** The value of the shelf over time: the one part of the stock section that follows the period of the page. */
function History({ history, cur, f, t, locale }: { history: HistoryProps; cur: string; f: F; t: TFn; locale: string }) {
  const yearly = history.p.scale === "year";
  const rows = historyRows(history, t, locale);
  const notes = historyNotes(history, f, t, cur);
  const money = (v: number | null) => (v === null ? "—" : f.money(v, cur));
  const columns: CostColumn[] = rows.map((r) => ({
    label: r.label,
    year: r.year,
    title: r.asOf ? `${r.title}, ${r.asOf}` : r.title,
    total: r.value ?? 0,
    valueText: money(r.value),
    segments: r.value ? [{ key: "stock", name: t("stock.col.value"), value: r.value, color: HISTORY_COLOR }] : [],
  }));

  return (
    <div className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("stock.history.title")}</h3>
        <span className="flex text-sm">
          <ScaleChips p={history.p} label={t("costs.scale.stock")} t={t} />
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t(history.data.history.length === 0 ? "stock.history.empty" : "stock.history.emptyPeriod")}</p>
      ) : (
        <>
          <p className="mb-3 max-w-3xl text-sm text-muted">{t(yearly ? "stock.history.explainYearly" : "stock.history.explain")}</p>
          <CostColumns columns={columns} ariaLabel={t(yearly ? "stock.history.chartYearly" : "stock.history.chartMonthly")} />
          <DataTable className="mt-4 overflow-x-auto" tableClassName="min-w-[480px]">
            <thead>
              <tr>
                <th>{t(yearly ? "costs.col.year" : "costs.col.month")}</th>
                <th className="text-right">{t("stock.col.value")}</th>
                <th className="text-right">{t("costs.col.grams")}</th>
                <th className="text-right">{t("stock.history.col.spools")}</th>
                <th className="text-right">{t("stock.history.col.unknown")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="min-w-[10rem]">
                    {r.title}
                    {r.asOf ? <span className="block text-xs text-faint">{r.asOf}</span> : null}
                  </td>
                  <td className="text-right tabular-nums">{money(r.value)}</td>
                  <td className="text-right tabular-nums">{r.grams === null ? "—" : f.g(r.grams)}</td>
                  <td className="text-right tabular-nums">{f.num(r.valuedSpools)}</td>
                  <td className="text-right tabular-nums">{f.num(r.unknownSpools)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </>
      )}
      {notes.length > 0 ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function StockSection({ view, history, f, t, locale }: { view: StockView; history: HistoryProps; f: F; t: TFn; locale: string }) {
  const { stock, total, unassigned, prices } = view;
  const cur = view.currency;
  const money = (v: number | null) => (v === null ? "—" : f.money(v, cur));
  // no active spool at all is a known zero (an empty shelf); spools of which none can be valued are an unknown value
  const valueKnown = stock.activeSpools === 0 || stock.valuedSpools > 0;
  const gramsKnown = total.activeSpools === 0 || total.unknownStockSpools < total.activeSpools;

  const notes: string[] = [];
  if (stock.unknownStockSpools > 0) {
    notes.push(t("stock.note.unknownStock", { count: stock.unknownStockSpools, n: f.num(stock.unknownStockSpools) }));
  }
  if (stock.unknownPriceSpools > 0) {
    notes.push(
      t("stock.note.unknownPrice", {
        count: stock.unknownPriceSpools,
        n: f.num(stock.unknownPriceSpools),
        grams: f.num(stock.unknownPriceGrams, 0),
      }),
    );
  }
  if (stock.otherCurrencySpools > 0) {
    notes.push(t("stock.note.otherCurrency", { count: stock.otherCurrencySpools, n: f.num(stock.otherCurrencySpools) }));
  }
  if (view.excludedDemoSpools > 0) {
    notes.push(t("stock.note.demo", { count: view.excludedDemoSpools, n: f.num(view.excludedDemoSpools) }));
  }
  if (stock.discarded.spools > 0) {
    const valueText = stock.discarded.unknownSpools === stock.discarded.spools ? "—" : f.money(stock.discarded.value, cur);
    notes.push(t("stock.note.discarded", { count: stock.discarded.spools, n: f.num(stock.discarded.spools), value: valueText }));
    if (stock.discarded.unknownSpools > 0) {
      notes.push(t("stock.note.discardedUnknown", { count: stock.discarded.unknownSpools, n: f.num(stock.discarded.unknownSpools) }));
    }
  }
  if (total.hasEstimate) notes.push(t("stock.note.estimate"));

  return (
    <Section id="costs-stock" title={t("stock.title")} className="mb-6">
      <p className="mb-4 text-sm text-muted">{t("stock.explain")}</p>
      <dl className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label={t("stock.tile.value")}
          value={valueKnown ? f.money(stock.value, cur) : "—"}
          hint={stock.estimatedSpools > 0 ? t("stock.tile.estimated", { value: f.money(stock.estimatedValue, cur) }) : undefined}
        />
        <Tile
          label={t("stock.tile.spools")}
          value={f.num(stock.activeSpools)}
          hint={
            stock.activeSpools > 0 ? t("stock.tile.valued", { valued: f.num(stock.valuedSpools), n: f.num(stock.activeSpools) }) : undefined
          }
        />
        <Tile label={t("stock.tile.grams")} value={gramsKnown ? f.g(total.stockG) : "—"} />
        <Tile label={t("stock.tile.supply")} value={total.status === "ok" ? supplyShort(total, t, f) : "—"} hint={supplyHint(total, t)} />
      </dl>
      {notes.length > 0 ? (
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      <DiscardedMonths view={view} f={f} t={t} locale={locale} />

      <DataTable className="overflow-x-auto" tableClassName="min-w-[560px]">
        <thead>
          <tr>
            <th>{t("costs.col.material")}</th>
            <th className="text-right">{t("stock.col.spools")}</th>
            <th className="text-right">{t("costs.col.grams")}</th>
            <th className="text-right">{t("stock.col.value")}</th>
            <th className="text-right">{t("stock.col.supply")}</th>
          </tr>
        </thead>
        <tbody>
          {view.lines.map((l) => (
            <tr key={l.materialFamily}>
              <td className="min-w-[10rem]">{l.materialFamily}</td>
              <td className="text-right tabular-nums">{f.num(l.spools)}</td>
              <td className="text-right tabular-nums">
                {l.grams === null ? "—" : f.g(l.grams)}
                {l.unknownStockSpools > 0 && l.grams !== null ? (
                  <span className="block text-xs text-faint">
                    {t("stock.cell.unknownStock", { count: l.unknownStockSpools, n: f.num(l.unknownStockSpools) })}
                  </span>
                ) : null}
              </td>
              <td className="text-right tabular-nums">{money(l.value)}</td>
              <td className="text-right tabular-nums">
                <SupplyText s={l.supply} t={t} f={f} />
              </td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="min-w-[10rem]">{t("stock.total.stock")}</td>
            <td className="text-right tabular-nums">{f.num(stock.activeSpools)}</td>
            <td className="text-right tabular-nums">{gramsKnown ? f.g(total.stockG) : "—"}</td>
            <td className="text-right tabular-nums">{money(valueKnown ? stock.value : null)}</td>
            <td className="text-right tabular-nums">
              <SupplyText s={total} t={t} f={f} />
            </td>
          </tr>
        </tbody>
      </DataTable>
      <p className="mt-2 text-xs text-faint">{t("stock.total.basis")}</p>

      <History history={history} cur={cur} f={f} t={t} locale={locale} />

      <h3 className="mb-2 mt-6 text-sm font-semibold">{t("stock.lost.title")}</h3>
      <p className="mb-3 max-w-3xl text-sm text-muted">{t("stock.lost.explain")}</p>
      {unassigned.spoolsChecked === 0 ? (
        <p className="text-sm text-muted">{t("stock.lost.none")}</p>
      ) : (
        <>
          <dl className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={t("stock.lost.grams")} value={f.g(unassigned.lostGrams)} />
            <Tile
              label={t("stock.lost.value")}
              value={unassigned.lostValuedSpools > 0 ? f.money(unassigned.lostValue, cur) : "—"}
              hint={
                unassigned.lostValuedSpools < unassigned.spools.length
                  ? t("stock.lost.valued", { valued: f.num(unassigned.lostValuedSpools), n: f.num(unassigned.spools.length) })
                  : undefined
              }
            />
            <Tile label={t("stock.lost.checked")} value={f.num(unassigned.spoolsChecked)} />
          </dl>
          {unassigned.spoolsSkipped > 0 ? (
            <p className="mb-3 text-sm text-muted">
              {t("stock.lost.skipped", { count: unassigned.spoolsSkipped, n: f.num(unassigned.spoolsSkipped) })}
            </p>
          ) : null}
          {unassigned.spools.length > 0 ? (
            <DataTable className="overflow-x-auto" tableClassName="min-w-[420px]">
              <thead>
                <tr>
                  <th>{t("stock.lost.col.spool")}</th>
                  <th className="text-right">{t("costs.col.grams")}</th>
                  <th className="text-right">{t("stock.col.value")}</th>
                </tr>
              </thead>
              <tbody>
                {unassigned.spools.slice(0, UNASSIGNED_LINES).map((s) => (
                  <tr key={s.spoolId}>
                    <td className="min-w-[10rem]">{s.profileLabel}</td>
                    <td className="text-right tabular-nums">{f.g(s.grams)}</td>
                    <td className="text-right tabular-nums">{money(s.value)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          ) : null}
          {unassigned.spools.length > UNASSIGNED_LINES ? (
            <p className="mt-2 text-xs text-faint">
              {t("stock.lost.more", {
                count: unassigned.spools.length - UNASSIGNED_LINES,
                n: f.num(unassigned.spools.length - UNASSIGNED_LINES),
              })}
            </p>
          ) : null}
        </>
      )}
      {unassigned.negative.length > 0 ? (
        <div role="note" className="mt-4 rounded-xl border border-warn/35 bg-warn/10 px-4 py-3 text-sm text-warn">
          <p>{t("stock.lost.negative", { count: unassigned.negative.length, n: f.num(unassigned.negative.length) })}</p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5">
            {unassigned.negative.slice(0, UNASSIGNED_LINES).map((s) => (
              <li key={s.spoolId}>
                {s.profileLabel}: {f.num(s.grams, 0)} g
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <h3 className="mb-2 mt-6 text-sm font-semibold">{t("stock.price.title")}</h3>
      <p className="mb-3 max-w-3xl text-sm text-muted">{t("stock.price.explain")}</p>
      {prices.lines.length === 0 ? (
        <p className="text-sm text-muted">{t("stock.price.none")}</p>
      ) : (
        <DataTable className="overflow-x-auto" tableClassName="min-w-[640px]">
          <thead>
            <tr>
              <th>{t("costs.col.profile")}</th>
              <th className="text-right">{t("stock.price.min", { currency: cur })}</th>
              <th className="text-right">{t("stock.price.latest", { currency: cur })}</th>
              <th className="text-right">{t("stock.price.average", { currency: cur })}</th>
              <th className="text-right">{t("stock.price.coverage")}</th>
            </tr>
          </thead>
          <tbody>
            {prices.lines.map((p) => (
              <tr key={p.profileId}>
                <td className="min-w-[10rem]">
                  <Link href={`/filaments/${p.profileId}`} className="link">
                    {p.profileLabel}
                  </Link>
                </td>
                <td className="text-right tabular-nums">{f.num(p.min, 2)}</td>
                <td className="text-right tabular-nums">{f.num(p.latest, 2)}</td>
                <td className="text-right tabular-nums">{f.num(p.average, 2)}</td>
                <td className="text-right tabular-nums">
                  {f.num(p.pricedSpools)} / {f.num(p.spools)}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {prices.hidden > 0 ? (
        <p className="mt-2 text-xs text-faint">
          {t("stock.price.hidden", { count: prices.hidden, n: f.num(prices.hidden), lines: f.num(PRICE_LINES) })}
        </p>
      ) : null}
      {prices.otherCurrencySpools > 0 ? (
        <p className="mt-2 text-xs text-faint">
          {t("stock.price.otherCurrency", { count: prices.otherCurrencySpools, n: f.num(prices.otherCurrencySpools) })}
        </p>
      ) : null}
    </Section>
  );
}

/** "about 4.5 months": the tile's figure, for a supply that has one. */
function supplyShort(s: Supply, t: TFn, f: F): string {
  return t("stock.supply.months", { count: Math.round((s.months as number) * 10) / 10, n: f.num(s.months as number, 1) });
}

/** The line under the supply tile: why there is no number, or nothing. */
function supplyHint(s: Supply, t: TFn): string | undefined {
  if (s.status === "notEnoughData") return t("stock.supply.notEnough");
  if (s.status === "noUsage") return t("stock.supply.noUsage");
  return undefined;
}
