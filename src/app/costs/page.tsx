import Link from "next/link";
import { familyColor } from "@/components/charts";
import { CostColumns, type CostColumn } from "@/components/cost-columns";
import { DataTable } from "@/components/data-table";
import { Field } from "@/components/field";
import { FilterForm } from "@/components/filter-form";
import { queryOf } from "@/lib/query";
import { Select } from "@/components/select";
import { Empty, PageHeader, Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat, safeHex, todayIso } from "@/lib/format";
import {
  hrefOf,
  isPartialYear,
  lastDayOf,
  OUTCOMES,
  parseParams,
  PERIODS,
  usageFilterOf,
  windowOf,
  type CostsParams,
} from "@/server/costs/params";
import { allUnknown, buildCostsView, COLOR_LINES, profileChoices, TOP_PRINTS, type GroupLine, type PeriodCell } from "@/server/costs/view";
import { projectSection } from "@/server/costs/projects";
import { failReasonKey } from "@/server/stock/print-waste";
import { listPrinterChoices, printLabels } from "@/server/prints";
import { loadStockRows } from "@/server/stats/stock-value";
import { profileSkus, usageRows, type UsageSummary } from "@/server/stats/usage";
import { getLowStockG } from "@/server/app-settings";
import { getMoneyScope } from "@/server/system-currency";
import { loadSpendOrders } from "@/server/stats/spend";
import { loadSupplierOrders } from "@/server/stats/suppliers";
import { buildForecastView, buildStockHistory, buildStockView } from "@/server/costs/stock-view";
import { loadHistorySpools } from "@/server/stats/stock-history";
import { buildSpendView } from "@/server/costs/spend-view";
import { buildSupplierView } from "@/server/costs/supplier-view";
import { SupplierSection } from "./supplier-section";
import { ProjectSection } from "./project-section";
import { ForecastSection } from "./forecast-section";
import { PartialMark, ScaleChips } from "./scale";
import { SpendSection } from "./spend-section";
import { StockSection } from "./stock-section";
import { Tile } from "./tile";

// The cost statistics: what the prints used and what they cost, by month, material, colour and filament, and by print. Every
// number is read from the stored print costs (see the read model); nothing is recomputed from today's prices. Read-only.

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.costs") };
}

export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { t, locale } = await getT();
  const scope = getMoneyScope();
  const f = makeFormat(locale, scope);
  const currency = scope.currency;
  const p = parseParams(sp);
  const today = todayIso();
  const win = windowOf(p, today);

  // the choices of the filters come from the window alone, so that a choice never empties the list it sits in
  const windowRows = usageRows({ from: win.from, to: win.to });
  const rows = usageRows(usageFilterOf(p, win));
  const choices = {
    materials: [...new Set(windowRows.map((r) => r.materialFamily))].sort((a, b) => a.localeCompare(b)),
    makers: [...new Set(windowRows.map((r) => r.manufacturer))].sort((a, b) => a.localeCompare(b)),
    profiles: profileChoices(windowRows, profileSkus()),
    colors: [...new Set(windowRows.map((r) => r.colorName).filter((c): c is string => c !== null && c !== ""))].sort((a, b) =>
      a.localeCompare(b),
    ),
    printers: listPrinterChoices(),
  };

  // the months of the page run from the start of the window (or the first data month, for all time) to the window's end, or this month
  const view = buildCostsView(rows, currency, {
    startMonth: win.from ? win.from.slice(0, 7) : null,
    endMonth: win.to ? win.to.slice(0, 7) : today.slice(0, 7),
  });
  const labels = printLabels(view.topPrints.map((x) => x.printId));

  // the shelf and the forecast do not depend on the period: the whole use of all time, and only the material filter applies.
  // The history of the shelf's value is the exception: the section shows the months of the period out of it
  const stockRows = loadStockRows();
  const allUse = usageRows({});
  const now = today.slice(0, 7);
  const stockView = buildStockView(stockRows, allUse, currency, now, getLowStockG(), p.material);
  const shelf = stockView.hasSpools
    ? {
        stock: stockView,
        forecast: buildForecastView(stockRows, allUse, currency, now, p.material),
        history: buildStockHistory(loadHistorySpools(stockRows), currency, now, p.material),
      }
    : null;
  // the spend uses the page's month window, like the monthly table: all time, or the period the filters choose
  const spendView = buildSpendView(loadSpendOrders(), allUse, currency, now, {
    startMonth: win.from ? win.from.slice(0, 7) : null,
    endMonth: win.to ? win.to.slice(0, 7) : now,
  });
  // the suppliers follow the page's exact day window, like the model takes it: all time is both bounds null
  const supplierView = buildSupplierView(loadSupplierOrders(), currency, { from: win.from ?? null, to: win.to ?? null });
  const filtered = Boolean(
    p.from || p.to || p.material || p.maker || p.printerProfileId || p.profileId || p.color || p.outcome !== "all" || p.period !== "12",
  );

  const filterForm = (
    <div role="search" className="card mb-5 !p-4">
      <FilterForm action="/costs" drawn={queryOf(sp)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
        <input type="hidden" name="metric" value={p.metric} />
        <input type="hidden" name="scale" value={p.scale} />
        <Field label={t("costs.filter.period")}>
          <Select name="period" defaultValue={p.period} options={PERIODS.map((v) => ({ value: v, label: t(periodKey(v)) }))} />
        </Field>
        <Field label={t("costs.filter.from")}>
          <input type="date" name="from" defaultValue={p.from} className="input" />
        </Field>
        <Field label={t("costs.filter.to")}>
          <input type="date" name="to" defaultValue={p.to} className="input" />
        </Field>
        <Field label={t("costs.filter.outcome")}>
          <Select name="outcome" defaultValue={p.outcome} options={OUTCOMES.map((v) => ({ value: v, label: t(outcomeKey(v)) }))} />
        </Field>
        <Field label={t("costs.filter.material")}>
          <Select
            name="material"
            defaultValue={p.material}
            placeholder={t("prints.filter.any")}
            options={choices.materials.map((m) => ({ value: m, label: m }))}
          />
        </Field>
        <Field label={t("costs.filter.maker")}>
          <Select
            name="maker"
            defaultValue={p.maker}
            placeholder={t("prints.filter.any")}
            options={choices.makers.map((m) => ({ value: m, label: m }))}
          />
        </Field>
        <Field label={t("costs.filter.profile")}>
          <Select
            name="profile"
            defaultValue={p.profileId === undefined ? "" : String(p.profileId)}
            placeholder={t("prints.filter.any")}
            options={choices.profiles.map(([id, label]) => ({ value: String(id), label }))}
          />
        </Field>
        <Field label={t("costs.filter.color")}>
          <Select
            name="color"
            defaultValue={p.color}
            placeholder={t("prints.filter.any")}
            options={choices.colors.map((c) => ({ value: c, label: c }))}
          />
        </Field>
        <Field label={t("costs.filter.printer")}>
          <Select
            name="printer"
            defaultValue={p.printerProfileId === undefined ? "" : String(p.printerProfileId)}
            placeholder={t("prints.filter.any")}
            options={choices.printers.map((pr) => ({
              value: String(pr.id),
              label: pr.name?.trim() ? pr.name : t("prints.printer.unnamed", { id: String(pr.id) }),
            }))}
          />
        </Field>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn">
            {t("prints.apply")}
          </button>
          {filtered ? (
            <Link href="/costs" className="link text-sm">
              {t("prints.filter.clear")}
            </Link>
          ) : null}
        </div>
      </FilterForm>
    </div>
  );

  return (
    <>
      <PageHeader eyebrow={t("costs.eyebrow")} title={t("nav.costs")} sub={t("costs.sub")} />
      <p className="mb-5 max-w-3xl text-sm text-muted">{t("costs.explain")}</p>
      {filterForm}
      {rows.length === 0 ? (
        <Empty title={filtered ? t("costs.none") : t("costs.empty.title")}>{filtered ? null : t("costs.empty.hint")}</Empty>
      ) : (
        <Body
          p={p}
          win={win}
          today={today}
          view={view}
          projects={projectSection(rows, currency)}
          f={f}
          locale={locale}
          t={t}
          labels={labels}
        />
      )}
      {shelf ? (
        <>
          <StockSection view={shelf.stock} history={{ data: shelf.history, p, win }} f={f} t={t} locale={locale} />
          <ForecastSection view={shelf.forecast} f={f} t={t} locale={locale} />
        </>
      ) : null}
      <SpendSection view={spendView} p={p} win={win} today={today} f={f} t={t} locale={locale} />
      <SupplierSection view={supplierView} f={f} t={t} />
    </>
  );
}

type T = Awaited<ReturnType<typeof getT>>["t"];
type F = ReturnType<typeof makeFormat>;

function Body({
  p,
  win,
  today,
  view,
  projects,
  f,
  locale,
  t,
  labels,
}: {
  p: CostsParams;
  win: { from?: string; to?: string };
  today: string;
  view: ReturnType<typeof buildCostsView>;
  projects: ReturnType<typeof projectSection>;
  f: F;
  locale: string;
  t: T;
  labels: Map<number, { label: string; unnamed: boolean }>;
}) {
  const s = view.summary;
  const cur = view.currency;
  const money = (v: number | null) => (v === null ? "—" : f.money(v, cur));
  // a group whose every row lacks a cost in this currency is unknown: a dash, not a zero
  const moneyOf = (x: UsageSummary) => (allUnknown(x) ? "—" : f.money(x.costAmount, cur));
  const printsHref = (over: { material?: string; cost?: string }) => {
    const q = new URLSearchParams();
    if (over.material) q.set("material", over.material);
    if (over.cost) q.set("cost", over.cost);
    if (win.from) q.set("from", win.from);
    if (win.to) q.set("to", win.to);
    const text = q.toString();
    return text ? `/prints?${text}` : "/prints";
  };
  const costNote =
    s.unknownPrintCount > 0
      ? t("costs.note.unknown", { count: s.unknownPrintCount, n: f.num(s.unknownPrintCount), grams: f.num(s.unknownGrams, 1) })
      : null;
  // count is the plain number, which picks the _one or _other form; n is the formatted number that the text shows
  const otherNote = s.otherCurrencyRows > 0 ? t("costs.note.other", { count: s.otherCurrencyRows, n: f.num(s.otherCurrencyRows) }) : null;
  const coverage = s.coverage === null ? null : t("costs.note.coverage", { percent: f.num(s.coverage * 100, 0) });
  const yearly = p.scale === "year";
  const periods = yearly ? yearRows(view, p, win, today) : monthRows(view, p, locale);
  const chartLabel = yearly
    ? t(p.metric === "cost" ? "costs.chart.yearly.cost" : "costs.chart.yearly.grams")
    : t(p.metric === "cost" ? "costs.chart.cost" : "costs.chart.grams");

  return (
    <>
      <section aria-labelledby="costs-summary" className="mb-6">
        <h2 id="costs-summary" className="sr-only">
          {t("costs.summary.title")}
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label={t("costs.tile.cost")} value={moneyOf(s)} />
          <Tile label={t("costs.tile.grams")} value={f.g(s.grams)} />
          <Tile label={t("costs.tile.rate")} value={s.usageRate === null ? "—" : `${f.num(s.usageRate, 2)} ${cur}/g`} />
          <Tile label={t("costs.tile.prints")} value={f.num(s.printCount)} />
          <Tile label={t("costs.tile.average")} value={money(s.printAverage)} />
          <Tile label={t("costs.tile.median")} value={money(s.printMedian)} />
          <Tile label={t("costs.tile.unknown")} value={f.num(s.unknownPrintCount)} />
        </dl>
        <div className="mt-3 space-y-1 text-sm text-muted">
          {coverage ? <p>{coverage}</p> : null}
          {costNote ? (
            <p>
              {costNote}{" "}
              <Link href={printsHref({ cost: "unknown" })} className="link">
                {t("costs.note.unknownLink")}
              </Link>
            </p>
          ) : null}
          {otherNote ? <p>{otherNote}</p> : null}
        </div>
      </section>

      <Section
        id="costs-monthly"
        title={t(yearly ? "costs.section.yearly.title" : "costs.section.monthly.title")}
        action={
          <span className="flex flex-wrap justify-end gap-x-4 gap-y-2 text-sm">
            <ScaleChips p={p} label={t("costs.scale.print")} t={t} />
            <span className="flex gap-2">
              <Link
                href={hrefOf(p, { metric: "cost" })}
                className={p.metric === "cost" ? "chip chip-on" : "chip"}
                aria-current={p.metric === "cost" ? "true" : undefined}
              >
                {t("costs.metric.cost")}
              </Link>
              <Link
                href={hrefOf(p, { metric: "g" })}
                className={p.metric === "g" ? "chip chip-on" : "chip"}
                aria-current={p.metric === "g" ? "true" : undefined}
              >
                {t("costs.metric.grams")}
              </Link>
            </span>
          </span>
        }
        className="mb-6"
      >
        <p className="mb-4 text-sm text-muted">{t(yearly ? "costs.section.yearly.explain" : "costs.section.monthly.explain")}</p>
        <PeriodChart view={view} periods={periods} metric={p.metric} ariaLabel={chartLabel} f={f} t={t} />
        <DataTable className="mt-4 overflow-x-auto" tableClassName="min-w-[620px]">
          <thead>
            <tr>
              <th>{t(yearly ? "costs.col.year" : "costs.col.month")}</th>
              <th className="text-right">{t("costs.col.cost")}</th>
              <th className="text-right">{t("costs.col.grams")}</th>
              <th className="text-right">{t("costs.col.waste")}</th>
              <th className="text-right">{t("costs.col.rate")}</th>
              <th className="text-right">{t("costs.col.prints")}</th>
              <th className="text-right">{t("costs.col.unknown")}</th>
            </tr>
          </thead>
          <tbody>
            {periods.map(({ key, title, href, partial, cell }) => (
              <tr key={key}>
                <td>
                  <Link href={href} className="link">
                    {title}
                  </Link>
                  {partial ? <PartialMark t={t} /> : null}
                </td>
                <td className="text-right tabular-nums">{moneyOf(cell.summary)}</td>
                <td className="text-right tabular-nums">{f.g(cell.summary.grams)}</td>
                <td className="text-right tabular-nums">
                  {f.g(cell.summary.waste.grams)}
                  {cell.summary.waste.grams > 0 ? (
                    <span className="block text-xs text-faint">{money(cell.summary.waste.costAmount)}</span>
                  ) : null}
                </td>
                <td className="text-right tabular-nums">{cell.summary.usageRate === null ? "—" : f.num(cell.summary.usageRate, 2)}</td>
                <td className="text-right tabular-nums">{f.num(cell.summary.printCount)}</td>
                <td className="text-right tabular-nums">{f.num(cell.summary.unknownPrintCount)}</td>
              </tr>
            ))}
            {view.undated ? (
              // the rows whose date reads as no month: the totals of the page, with no link and no chart column
              <tr>
                <td>{t("costs.month.undated")}</td>
                <td className="text-right tabular-nums">{moneyOf(view.undated)}</td>
                <td className="text-right tabular-nums">{f.g(view.undated.grams)}</td>
                <td className="text-right tabular-nums">
                  {f.g(view.undated.waste.grams)}
                  {view.undated.waste.grams > 0 ? (
                    <span className="block text-xs text-faint">{money(view.undated.waste.costAmount)}</span>
                  ) : null}
                </td>
                <td className="text-right tabular-nums">{view.undated.usageRate === null ? "—" : f.num(view.undated.usageRate, 2)}</td>
                <td className="text-right tabular-nums">{f.num(view.undated.printCount)}</td>
                <td className="text-right tabular-nums">{f.num(view.undated.unknownPrintCount)}</td>
              </tr>
            ) : null}
          </tbody>
        </DataTable>
        {yearly ? <p className="mt-3 text-sm text-muted">{t("costs.yearly.prints")}</p> : null}
      </Section>

      <Section id="costs-material" title={t("costs.section.material.title")} className="mb-6">
        <p className="mb-4 text-sm text-muted">{t("costs.section.material.explain")}</p>
        <LineTable
          lines={view.byMaterial}
          f={f}
          money={moneyOf}
          t={t}
          linkFor={(l) => printsHref({ material: l.label })}
          head={t("costs.col.material")}
        />
      </Section>

      <Section id="costs-maker" title={t("costs.section.maker.title")} className="mb-6">
        <p className="mb-4 text-sm text-muted">{t("costs.section.maker.explain")}</p>
        <LineTable
          lines={view.byMaker}
          f={f}
          money={moneyOf}
          t={t}
          // this page filtered to the maker, with the window, the other filters and the metric kept
          linkFor={(l) => hrefOf(p, { maker: l.label })}
          head={t("costs.col.maker")}
          dot={false}
        />
      </Section>

      <Section id="costs-color" title={t("costs.section.color.title")} className="mb-6">
        <p className="mb-4 text-sm text-muted">{t("costs.section.color.explain", { count: f.num(COLOR_LINES) })}</p>
        <LineTable
          lines={view.byColor.lines}
          f={f}
          money={moneyOf}
          t={t}
          linkFor={(l) => (l.profileId === null ? null : `/filaments/${l.profileId}`)}
          head={t("costs.col.profile")}
          swatches
          other={view.byColor.other}
        />
      </Section>

      <ProjectSection view={projects} currency={cur} p={p} win={win} f={f} t={t} />

      <Section id="costs-print" title={t("costs.section.print.title")} className="mb-6">
        <p className="mb-4 text-sm text-muted">{t("costs.section.print.explain")}</p>
        <dl className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile
            label={t("costs.print.average")}
            value={money(s.printAverage)}
            hint={t("costs.print.basis", { count: s.costedPrintCount, n: f.num(s.costedPrintCount) })}
          />
          <Tile label={t("costs.print.median")} value={money(s.printMedian)} />
          <Tile
            label={t("costs.print.failedCost")}
            value={moneyOf(view.failed)}
            hint={s.failed.costShare === null ? undefined : t("costs.print.share", { percent: f.num(s.failed.costShare * 100, 0) })}
          />
          <Tile
            label={t("costs.print.failedCount")}
            value={f.num(s.failed.printCount)}
            hint={s.failed.printShare === null ? undefined : t("costs.print.share", { percent: f.num(s.failed.printShare * 100, 0) })}
          />
        </dl>
        <h3 className="mb-3 text-sm font-semibold">{t("costs.print.top", { count: f.num(TOP_PRINTS) })}</h3>
        <DataTable className="overflow-x-auto" tableClassName="min-w-[520px]">
          <thead>
            <tr>
              <th>{t("costs.col.name")}</th>
              <th>{t("costs.col.date")}</th>
              <th className="text-right">{t("costs.col.grams")}</th>
              <th className="text-right">{t("costs.col.cost")}</th>
            </tr>
          </thead>
          <tbody>
            {view.topPrints.map((pr) => {
              const l = labels.get(pr.printId);
              return (
                <tr key={pr.printId}>
                  <td>
                    <Link href={`/prints/${pr.printId}`} className={l?.unnamed ? "italic text-faint" : "link font-medium"}>
                      {l?.label ?? String(pr.printId)}
                    </Link>{" "}
                    {pr.failed ? <span className="badge">{t("prints.failedBadge")}</span> : null}
                  </td>
                  <td className="whitespace-nowrap">{f.date(pr.at)}</td>
                  <td className="text-right tabular-nums">{f.g(pr.grams)}</td>
                  <td className="text-right tabular-nums">
                    {pr.cost === null ? <span className="italic text-faint">{t("prints.cost.unknown")}</span> : f.money(pr.cost, cur)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </Section>

      <WasteSection view={view} f={f} t={t} />
    </>
  );
}

/** The waste of the prints: in all, the failed ones by reason, and on a line of its own what the successful ones wasted. */
function WasteSection({ view, f, t }: { view: ReturnType<typeof buildCostsView>; f: F; t: T }) {
  const { waste } = view.summary;
  const ok = view.successfulWaste;
  const money = (v: number | null) => (v === null ? "—" : f.money(v, view.currency));
  const unknown = (count: number) => (count > 0 ? t("costs.waste.unknown", { count, n: f.num(count) }) : null);
  const costHint = [
    waste.costShare === null ? null : t("costs.print.share", { percent: f.num(waste.costShare * 100, 0) }),
    unknown(waste.unknownPrintCount),
  ]
    .filter((x) => x !== null)
    .join(" · ");
  const okUnknown = unknown(ok.unknownPrintCount);

  return (
    <Section id="costs-waste" title={t("costs.section.waste.title")} className="mb-6">
      <p className="mb-4 text-sm text-muted">{t("costs.section.waste.explain")}</p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t("costs.waste.grams")} value={f.g(waste.grams)} />
        <Tile label={t("costs.waste.cost")} value={money(waste.costAmount)} hint={costHint || undefined} />
      </dl>
      {view.byReason.length > 0 ? (
        <DataTable className="mt-4 overflow-x-auto" tableClassName="min-w-[520px]">
          <thead>
            <tr>
              <th>{t("prints.reason.label")}</th>
              <th className="text-right">{t("costs.col.prints")}</th>
              <th className="text-right">{t("costs.col.grams")}</th>
              <th className="text-right">{t("costs.col.cost")}</th>
              <th className="text-right">{t("costs.col.unknown")}</th>
            </tr>
          </thead>
          <tbody>
            {view.byReason.map((r) => (
              <tr key={r.reason ?? ""}>
                <td className="min-w-[10rem]">{r.reason === null ? t("prints.reason.none") : t(failReasonKey(r.reason))}</td>
                <td className="text-right tabular-nums">{f.num(r.printCount)}</td>
                <td className="text-right tabular-nums">{f.g(r.grams)}</td>
                <td className="text-right tabular-nums">{money(r.costAmount)}</td>
                <td className="text-right tabular-nums">{f.num(r.unknownPrintCount)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}
      {ok.grams > 0 ? (
        <p className="mt-3 text-sm text-muted">
          {t("costs.waste.successful", { grams: f.g(ok.grams), cost: money(ok.costAmount) })}
          {okUnknown ? ` · ${okUnknown}` : null}
        </p>
      ) : null}
    </Section>
  );
}

function LineTable({
  lines,
  f,
  money,
  t,
  linkFor,
  head,
  swatches = false,
  dot = true,
  other = null,
}: {
  lines: GroupLine[];
  f: F;
  money: (x: UsageSummary) => string;
  t: T;
  linkFor: (l: GroupLine) => string | null;
  head: string;
  swatches?: boolean;
  /** the material family's colour dot before the label; a line that is not a material family has none */
  dot?: boolean;
  other?: { profiles: number; summary: UsageSummary } | null;
}) {
  return (
    <DataTable className="overflow-x-auto" tableClassName="min-w-[640px]">
      <thead>
        <tr>
          <th>{head}</th>
          <th className="text-right">{t("costs.col.grams")}</th>
          <th className="text-right">{t("costs.col.cost")}</th>
          <th className="text-right">{t("costs.col.rate")}</th>
          <th className="text-right">{t("costs.col.prints")}</th>
          <th className="text-right">{t("costs.col.unknown")}</th>
          <th className="text-right">{t("costs.col.share")}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => {
          const href = linkFor(l);
          const hex = swatches ? safeHex(l.hex) : null;
          return (
            <tr key={l.key}>
              <td className="min-w-[10rem]">
                <span className="flex items-center gap-2">
                  {swatches ? (
                    <span
                      aria-hidden="true"
                      className="inline-block h-3 w-3 shrink-0 rounded-full border border-line"
                      style={hex ? { background: hex } : undefined}
                    />
                  ) : dot ? (
                    <span
                      aria-hidden="true"
                      className="inline-block h-3 w-3 shrink-0 rounded-full"
                      style={{ background: familyColor(l.label) }}
                    />
                  ) : null}
                  {href ? (
                    <Link href={href} className="link">
                      {l.label}
                    </Link>
                  ) : (
                    l.label
                  )}
                </span>
              </td>
              <td className="text-right tabular-nums">{f.g(l.summary.grams)}</td>
              <td className="text-right tabular-nums">{money(l.summary)}</td>
              <td className="text-right tabular-nums">{l.summary.usageRate === null ? "—" : f.num(l.summary.usageRate, 2)}</td>
              <td className="text-right tabular-nums">{f.num(l.summary.printCount)}</td>
              <td className="text-right tabular-nums">{f.num(l.summary.unknownPrintCount)}</td>
              <td className="text-right tabular-nums">{l.share === null ? "—" : `${f.num(l.share * 100, 1)} %`}</td>
            </tr>
          );
        })}
        {other ? (
          <tr>
            <td className="italic text-muted">{t("costs.color.other", { count: other.profiles, n: f.num(other.profiles) })}</td>
            <td className="text-right tabular-nums">{f.g(other.summary.grams)}</td>
            <td className="text-right tabular-nums">{money(other.summary)}</td>
            <td className="text-right tabular-nums">{other.summary.usageRate === null ? "—" : f.num(other.summary.usageRate, 2)}</td>
            <td className="text-right tabular-nums">{f.num(other.summary.printCount)}</td>
            <td className="text-right tabular-nums">{f.num(other.summary.unknownPrintCount)}</td>
            <td className="text-right tabular-nums" />
          </tr>
        ) : null}
      </tbody>
    </DataTable>
  );
}

/** One column of the chart and one row of the table below it: a month or a year of the print cost. */
interface PeriodRow {
  key: string;
  /** the short label under the column */
  label: string;
  /** the year under the label, only in the monthly chart */
  year?: string;
  title: string;
  /** where the row's name leads: the page filtered to the period */
  href: string;
  /** a year that is not whole; a month is never marked */
  partial: boolean;
  cell: PeriodCell;
}

function monthRows(view: ReturnType<typeof buildCostsView>, p: CostsParams, locale: string): PeriodRow[] {
  return view.months.map((m, i) => ({
    key: m.month,
    label: monthShort(m.month, locale),
    // the year sits under the first column and under each January: the labels stay one short word, nothing overlaps
    year: i === 0 || m.month.endsWith("-01") ? m.month.slice(0, 4) : undefined,
    title: monthTitle(m.month, locale),
    href: hrefOf(p, { from: `${m.month}-01`, to: lastDayOf(m.month) }),
    partial: false,
    cell: m,
  }));
}

function yearRows(
  view: ReturnType<typeof buildCostsView>,
  p: CostsParams,
  win: { from?: string; to?: string },
  today: string,
): PeriodRow[] {
  return view.years.map((y) => {
    // the link opens the months the row stands for: from the year's first month row to its last one, inside the window. Not the
    // whole calendar year: the running year would show the months to come as zero rows
    const months = view.months.filter((m) => m.month.startsWith(`${y.year}-`));
    const first = `${months[0].month}-01`;
    const last = lastDayOf(months[months.length - 1].month);
    const from = win.from && win.from > first ? win.from : first;
    const to = win.to && win.to < last ? win.to : last;
    return {
      key: y.year,
      label: y.year,
      title: y.year,
      href: hrefOf(p, { from, to, scale: "month" }),
      partial: isPartialYear(y.year, win, today.slice(0, 4)),
      cell: y,
    };
  });
}

function PeriodChart({
  view,
  periods,
  metric,
  ariaLabel,
  f,
  t,
}: {
  view: ReturnType<typeof buildCostsView>;
  periods: PeriodRow[];
  metric: "cost" | "g";
  ariaLabel: string;
  f: F;
  t: T;
}) {
  const columns: CostColumn[] = periods.map(({ label, year, title, cell }) => {
    const segments = view.families.map((fam) => {
      const v = cell.families[fam];
      const value = v ? (metric === "cost" ? v.costAmount : v.grams) : 0;
      return { key: fam, name: fam, value, color: familyColor(fam) };
    });
    const total = segments.reduce((a, x) => a + x.value, 0);
    const unknown = metric === "cost" && allUnknown(cell.summary);
    const valueText = unknown ? "—" : metric === "cost" ? f.money(total, view.currency) : f.g(total);
    return { label, year, title, total, valueText, segments };
  });
  return (
    <>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label={t("costs.legend")}>
        {view.families.map((fam) => (
          <li key={fam} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: familyColor(fam) }} />
            {fam}
          </li>
        ))}
      </ul>
      <CostColumns columns={columns} ariaLabel={ariaLabel} />
    </>
  );
}

function monthTitle(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-GB", { year: "numeric", month: "long" }).format(new Date(y, m - 1, 1));
}

/** The month name alone, short: the chart's labels. The year is drawn beside it where needed. */
function monthShort(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-GB", { month: "short" }).format(new Date(y, m - 1, 1));
}

function periodKey(v: string): "costs.period.3" | "costs.period.6" | "costs.period.12" | "costs.period.all" {
  return v === "3" ? "costs.period.3" : v === "6" ? "costs.period.6" : v === "12" ? "costs.period.12" : "costs.period.all";
}

function outcomeKey(v: string): "costs.outcome.all" | "costs.outcome.ok" | "costs.outcome.failed" {
  return v === "ok" ? "costs.outcome.ok" : v === "failed" ? "costs.outcome.failed" : "costs.outcome.all";
}
