import { DataTable } from "@/components/data-table";
import { Section } from "@/components/ui";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import { FORECAST, type ForecastByMaterial } from "@/server/stats/forecast";
import { REPLACEMENT_PURCHASES } from "@/server/stats/stock-value";
import { roundSig, type ForecastView } from "@/server/costs/stock-view";

// The forecast: how much will probably be used in the next months, and what replacing it costs. An ESTIMATE from the present
// pace (the average of the last complete months, no season, no trend), shown as a band and rounded, with its assumptions beside
// it. It is not a buying advice. The running month is never in an average; it is shown on its own line.

type F = ReturnType<typeof makeFormat>;

/** The name of a month in the page's language: "December 2026" / "2026. december". */
function monthName(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-GB", { year: "numeric", month: "long" }).format(new Date(y, m - 1, 1));
}

const SCENARIO_KEYS = ["low", "expected", "cautious"] as const;

export function ForecastSection({ view, f, t, locale }: { view: ForecastView; f: F; t: TFn; locale: string }) {
  const cur = view.currency;
  const fc = view.forecast;

  if (!fc.enough) {
    return (
      <Section id="costs-forecast" title={t("forecast.title")} className="mb-6">
        <p className="text-sm text-muted">{t("forecast.notEnough", { n: f.num(FORECAST.minMonths) })}</p>
      </Section>
    );
  }

  // rounded for display: a band is a range of two rounded figures, one figure when they round to the same
  const gram = (v: number) => f.g(roundSig(v));
  const money = (v: number | null) => (v === null ? "—" : f.money(roundSig(v), cur));
  const band = (lo: number, hi: number, show: (v: number) => string) => {
    const a = roundSig(lo);
    const b = roundSig(hi);
    return a === b ? show(lo) : t("forecast.range", { low: show(lo), high: show(hi) });
  };
  const about = (value: string) => t("forecast.about", { value });
  const [low, expected, cautious] = SCENARIO_KEYS.map((k) => fc.totals.find((x) => x.key === k));

  return (
    <Section id="costs-forecast" title={t("forecast.title")} className="mb-6">
      <p className="mb-3 max-w-3xl text-sm text-muted">{t("forecast.explain")}</p>
      <p className="mb-1 text-sm">
        {t("forecast.rhythm", {
          band: about(band((low?.gramsPerMonth ?? 0) as number, (cautious?.gramsPerMonth ?? 0) as number, gram)),
        })}
      </p>
      <p className="mb-4 text-sm text-muted">
        {t("forecast.running", { month: monthName(view.runningMonth, locale), grams: f.g(view.runningGrams) })}
      </p>

      <DataTable className="overflow-x-auto" tableClassName="min-w-[520px]">
        <thead>
          <tr>
            <th>{t("forecast.col.scenario")}</th>
            <th className="text-right">{t("forecast.col.perMonth")}</th>
            <th className="text-right">{t("forecast.col.grams", { n: f.num(FORECAST.horizonMonths) })}</th>
            <th className="text-right">{t("forecast.col.cost", { n: f.num(FORECAST.horizonMonths) })}</th>
          </tr>
        </thead>
        <tbody>
          {[low, expected, cautious].map((s, i) =>
            s ? (
              <tr key={s.key}>
                <td className="min-w-[10rem]">
                  <span className="font-medium">{t(scenarioLabel(SCENARIO_KEYS[i]))}</span>
                  <span className="block text-xs text-faint">{t(scenarioHint(SCENARIO_KEYS[i]))}</span>
                </td>
                <td className="text-right tabular-nums">{about(gram(s.gramsPerMonth))}</td>
                <td className="text-right tabular-nums">{about(gram(s.totalGrams))}</td>
                <td className="text-right tabular-nums">{s.totalCost === null ? "—" : about(money(s.totalCost))}</td>
              </tr>
            ) : null,
          )}
        </tbody>
      </DataTable>
      <p className="mt-2 text-xs text-faint">{t("forecast.total.basis")}</p>
      {fc.materialsWithoutPrice.length > 0 ? (
        <p className="mt-1 text-sm text-muted">
          {t("forecast.note.noPrice", {
            count: fc.materialsWithoutPrice.length,
            n: f.num(fc.materialsWithoutPrice.length),
            materials: fc.materialsWithoutPrice.join(", "),
          })}
        </p>
      ) : null}
      {view.pricedFloor !== null ? (
        <p className="mt-1 text-sm text-muted">
          {t("forecast.note.pricedFloor", { value: about(money(view.pricedFloor)), n: f.num(FORECAST.horizonMonths) })}
        </p>
      ) : null}
      {fc.skippedMaterials.length > 0 ? (
        <p className="mt-1 text-sm text-muted">
          {t("forecast.note.skipped", {
            count: fc.skippedMaterials.length,
            n: f.num(fc.skippedMaterials.length),
            materials: fc.skippedMaterials.join(", "),
            months: f.num(FORECAST.minMonths),
          })}
        </p>
      ) : null}

      <h3 className="mb-2 mt-6 text-sm font-semibold">{t("forecast.byMaterial")}</h3>
      <DataTable className="overflow-x-auto" tableClassName="min-w-[640px]">
        <thead>
          <tr>
            <th>{t("costs.col.material")}</th>
            <th className="text-right">{t("forecast.col.perMonth")}</th>
            <th className="text-right">{t("forecast.col.grams", { n: f.num(FORECAST.horizonMonths) })}</th>
            <th className="text-right">{t("forecast.col.cost", { n: f.num(FORECAST.horizonMonths) })}</th>
            <th className="text-right">{t("forecast.col.price")}</th>
          </tr>
        </thead>
        <tbody>
          {fc.materials.map((m) => {
            const lo = m.forecast.scenarios[0];
            const hi = m.forecast.scenarios[m.forecast.scenarios.length - 1];
            const basis = view.replacement.get(m.materialFamily);
            return (
              <tr key={m.materialFamily}>
                <td className="min-w-[10rem]">{m.materialFamily}</td>
                <td className="text-right tabular-nums">{about(band(lo.gramsPerMonth, hi.gramsPerMonth, gram))}</td>
                <td className="text-right tabular-nums">{about(band(lo.totalGrams, hi.totalGrams, gram))}</td>
                <td className="text-right tabular-nums">
                  {lo.totalCost === null ? "—" : about(band(lo.totalCost, hi.totalCost as number, (v) => money(v)))}
                </td>
                <td className="text-right tabular-nums">
                  {m.replacementPerG === null ? "—" : f.num(m.replacementPerG, 2)}
                  {basis ? (
                    <span className="block text-xs text-faint">
                      {t("forecast.price.basis", { count: basis.purchases, n: f.num(basis.purchases) })}
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </DataTable>

      <h3 className="mb-2 mt-6 text-sm font-semibold">{t("forecast.assume.title")}</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>{t("forecast.assume.pace", { short: f.num(FORECAST.shortMonths), long: f.num(FORECAST.longMonths) })}</li>
        <li>{t("forecast.assume.running")}</li>
        <li>{t("forecast.assume.price", { n: f.num(REPLACEMENT_PURCHASES) })}</li>
        <li>{t("forecast.assume.estimate")}</li>
      </ul>
    </Section>
  );
}

function scenarioLabel(
  k: ForecastByMaterial["totals"][number]["key"],
): "forecast.scenario.low" | "forecast.scenario.expected" | "forecast.scenario.cautious" {
  return k === "low" ? "forecast.scenario.low" : k === "expected" ? "forecast.scenario.expected" : "forecast.scenario.cautious";
}

function scenarioHint(
  k: ForecastByMaterial["totals"][number]["key"],
): "forecast.scenario.lowHint" | "forecast.scenario.expectedHint" | "forecast.scenario.cautiousHint" {
  return k === "low" ? "forecast.scenario.lowHint" : k === "expected" ? "forecast.scenario.expectedHint" : "forecast.scenario.cautiousHint";
}
