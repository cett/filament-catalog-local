import Link from "next/link";
import { Gauge, familyColor } from "@/components/charts";
import { FilterBar } from "@/components/catalog-page/filter-bar";
import { ProfileCard, countsText } from "@/components/catalog-page/profile-card";
import { EmptyStart } from "@/components/empty-start";
import { UsedForm } from "@/components/used-form";
import { DemoBadge, Empty, Flash, PageHeader, StatusBadge, StockValue, Swatch } from "@/components/ui";
import { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";
import { familyLabel } from "@/lib/fields";
import { makeFormat } from "@/lib/format";
import { catalogFacets, filterCatalog, loadCatalog, type CatalogFilters } from "@/server/catalog";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.catalog") };
}

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { t, locale } = await getT();
  const fm = makeFormat(locale);
  const f: CatalogFilters = Object.fromEntries(
    [
      "q",
      "manufacturer",
      "family",
      "color",
      "diameter",
      "status",
      "seller",
      "location",
      "effect",
      "from",
      "to",
      "nozzleMin",
      "bedMax",
      "dryMax",
      "chamber",
      "abrasive",
      "demo",
      "sort",
    ].map((k) => [k, one(sp[k])]),
  );
  const view = ["cards", "table", "spools"].includes(one(sp.view)) ? one(sp.view) : "cards";
  const all = loadCatalog();
  const facets = catalogFacets(all);
  const rows = filterCatalog(all, f);
  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, view, ...patch })) if (v) p.set(k, v);
    return `/catalog?${p.toString()}`;
  };
  const spoolRows = rows.flatMap((r) =>
    r.spools
      .filter((s) => !f.status || !["sealed", "open", "empty", "discarded"].includes(f.status) || s.status === f.status)
      .map((s) => ({ s, p: r.profile })),
  );

  return (
    <>
      <PageHeader
        eyebrow={t("catalog.eyebrow")}
        title={t("nav.catalog")}
        sub={t("catalog.sub", {
          shown: rows.length,
          total: all.length,
          spools: rows.reduce((a, r) => a + r.activeCount, 0),
          stock: fm.g(rows.reduce((a, r) => a + r.stockG, 0)),
        })}
      >
        <div className="flex rounded-lg border border-line-strong p-0.5" role="group" aria-label={t("catalog.view.aria")}>
          {(["cards", "table", "spools"] as const).map((v) => (
            <Link
              key={v}
              href={qs({ view: v })}
              aria-current={view === v ? "true" : undefined}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${view === v ? "bg-accent text-[#1a0f05]" : "text-muted hover:text-fg"}`}
            >
              {t(`catalog.view.${v}`)}
            </Link>
          ))}
        </div>
        <Link href="/filaments/new" className="btn btn-primary">
          {t("nav.newFilament")}
        </Link>
      </PageHeader>
      {/* `one` gives "" for an absent parameter; Flash is given nothing then, not an empty message */}
      <Flash ok={one(sp.ok) || undefined} err={one(sp.err) || undefined} />

      <FilterBar f={f} view={view} facets={facets} t={t} />

      {all.length === 0 ? (
        <EmptyStart title={t("catalog.empty.none")} />
      ) : rows.length === 0 ? (
        <Empty title={t("catalog.empty.title")}>
          {rich(t("catalog.empty.hint"), [
            (c) => (
              <Link className="link" href="/filaments/new">
                {c}
              </Link>
            ),
          ])}
        </Empty>
      ) : view === "cards" ? (
        <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map((r) => (
            <ProfileCard key={r.profile.id} r={r} t={t} fm={fm} />
          ))}
        </div>
      ) : view === "table" ? (
        <div className="card overflow-x-auto !p-0">
          <table className="tbl min-w-[980px]">
            <thead>
              <tr>
                <th>{t("catalog.col.filament")}</th>
                <th>{t("catalog.col.material")}</th>
                <th>{t("catalog.col.color")}</th>
                <th>Ø</th>
                <th>{t("catalog.col.nozzle")}</th>
                <th>{t("catalog.col.bed")}</th>
                <th>{t("catalog.col.drying")}</th>
                <th>{t("catalog.col.spools")}</th>
                <th>{t("catalog.col.stock")}</th>
                <th>{t("catalog.col.lastPurchase")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ profile: p, ...r }) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/filaments/${p.id}`} className="flex items-center gap-3 hover:text-accent-soft">
                      <Swatch hex={p.colorHex} size={28} />
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {p.productName} {p.isDemo && <DemoBadge />}
                        </span>
                        <span className="block text-xs text-muted">
                          {p.manufacturer}
                          {p.sku ? (
                            <>
                              {" "}
                              · <span className="mono">{p.sku}</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <span
                      className="badge"
                      style={{ borderColor: familyColor(p.materialFamily) + "66", color: familyColor(p.materialFamily) }}
                    >
                      {familyLabel(t, p.materialFamily)}
                    </span>
                  </td>
                  <td className="text-muted">{p.colorName ?? "—"}</td>
                  <td className="tabular-nums text-muted">{p.diameterMm ?? "—"}</td>
                  <td className="tabular-nums">{fm.range(p.nozzleTempMinC, p.nozzleTempMaxC, "°C")}</td>
                  <td className="tabular-nums">{fm.range(p.bedTempMinC, p.bedTempMaxC, "°C")}</td>
                  <td className="tabular-nums">
                    {p.dryingTempC != null ? `${p.dryingTempC} °C${p.dryingTimeH != null ? ` / ${p.dryingTimeH} h` : ""}` : "—"}
                  </td>
                  <td className="text-xs text-muted">{countsText(t, r.counts)}</td>
                  <td className="tabular-nums">
                    {r.activeCount ? (
                      <>
                        {r.hasEstimate ? "≈ " : ""}
                        {fm.g(r.stockG)}
                        {r.unknownStockCount ? <span className="text-faint"> +{r.unknownStockCount} ?</span> : null}
                      </>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className="text-muted">{fm.date(r.lastPurchasedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : spoolRows.length === 0 ? (
        <Empty title={t("catalog.spools.empty")} />
      ) : (
        <div className="card overflow-x-auto !p-0">
          <table className="tbl min-w-[980px]">
            <thead>
              <tr>
                <th>{t("catalog.spools.code")}</th>
                <th>{t("catalog.col.filament")}</th>
                <th>{t("catalog.filter.status")}</th>
                <th>{t("catalog.spools.remaining")}</th>
                <th className="w-32">{t("catalog.spools.fill")}</th>
                <th>{t("catalog.filter.location")}</th>
                <th>{t("catalog.spools.purchased")}</th>
                <th>{t("catalog.filter.seller")}</th>
                <th>{t("catalog.spools.effectivePrice")}</th>
                <th>
                  <span className="sr-only">{t("spool.use.button")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {spoolRows.map(({ s, p }) => (
                <tr key={s.id}>
                  <td className="mono">{s.code}</td>
                  <td>
                    <Link href={`/filaments/${p.id}#keszlet`} className="flex items-center gap-2.5 hover:text-accent-soft">
                      <Swatch hex={p.colorHex} size={24} />
                      <span>
                        <span className="font-medium">{p.productName}</span>{" "}
                        <span className="text-xs text-muted">· {p.colorName ?? p.manufacturer}</span>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <StatusBadge status={s.status} />
                  </td>
                  <td>
                    <StockValue g={s.stockG} basis={s.stockBasis} />
                  </td>
                  <td>
                    <Gauge value={s.stockG} max={s.initialWeightG} basis={s.stockBasis} />
                  </td>
                  <td className="text-muted">{s.location ?? "—"}</td>
                  <td className="text-muted">{fm.date(s.purchasedAt)}</td>
                  <td className="text-muted">{s.seller ?? "—"}</td>
                  <td className="tabular-nums">
                    {s.cost?.effective != null ? (
                      <>
                        {fm.money(s.cost.effective, s.cost.currency)}
                        {s.cost.computed && (
                          <span
                            className="badge badge-estimate ml-1.5 !px-1.5 !text-[10px] !leading-4"
                            title={t("catalog.spools.computedTitle")}
                          >
                            {t("common.computed")}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-faint">{t("common.unknown")}</span>
                    )}
                  </td>
                  <td className="text-right">
                    {(s.status === "sealed" || s.status === "open") && (
                      <UsedForm spoolId={s.id} profileId={p.id} code={s.code} returnTo={qs({})} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
