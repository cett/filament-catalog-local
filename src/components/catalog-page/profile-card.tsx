import Link from "next/link";
import { Gauge, familyColor } from "@/components/charts";
import { moistureLine } from "@/components/drying-badge";
import { DemoBadge, Swatch } from "@/components/ui";
import type { TFn } from "@/i18n/core";
import { moistureOf, type DryingThresholds } from "@/lib/drying";
import { familyLabel } from "@/lib/fields";
import type { makeFormat } from "@/lib/format";
import type { CatalogRow } from "@/server/catalog";

export type Fmt = ReturnType<typeof makeFormat>;

/** The spool counts of a profile as one line: sealed and open, and empty only when there are some. Shared with the profiles table. */
export const countsText = (t: TFn, c: { sealed: number; open: number; empty: number }) =>
  c.empty
    ? t("catalog.counts.withEmpty", { sealed: c.sealed, open: c.open, empty: c.empty })
    : t("catalog.counts", { sealed: c.sealed, open: c.open });

export function ProfileCard({ r, t, fm, thresholds }: { r: CatalogRow; t: TFn; fm: Fmt; thresholds: DryingThresholds }) {
  const p = r.profile;
  const fc = familyColor(p.materialFamily);
  const moisture = moistureOf(p, thresholds);
  const nominal = r.spools.filter((s) => s.status === "sealed" || s.status === "open").reduce((a, s) => a + (s.initialWeightG ?? 0), 0);
  return (
    <Link href={`/filaments/${p.id}`} className="card card-hover group relative block overflow-hidden !p-0">
      <span className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${fc}, transparent)` }} />
      <div className="flex items-start gap-4 p-4 pb-3">
        <Swatch hex={p.colorHex} size={54} label={p.colorName ?? undefined} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted">
            {p.manufacturer}
            {p.brand && p.brand !== p.manufacturer ? ` · ${p.brand}` : ""}
          </p>
          <h3 className="truncate text-[15px] font-semibold tracking-tight group-hover:text-accent-soft">{p.productName}</h3>
          <p className="mt-0.5 truncate text-xs text-muted">
            {p.colorName ?? t("catalog.card.noColor")}
            {p.sku ? (
              <>
                {" "}
                · <span className="mono">{p.sku}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 px-4">
        <span className="badge" style={{ borderColor: fc + "66", color: fc }}>
          {p.materialNameRaw ?? familyLabel(t, p.materialFamily)}
        </span>
        {p.diameterMm != null && <span className="badge">Ø {p.diameterMm} mm</span>}
        {p.effect && <span className="badge">{p.effect}</span>}
        {p.abrasive && <span className="badge badge-danger">{t("catalog.card.abrasive")}</span>}
        {(p.chamberTempMinC != null || p.chamberTempMaxC != null) && (
          <span className="badge badge-accent">{t("catalog.card.chamber")}</span>
        )}
        {p.isDemo && <DemoBadge />}
      </div>
      {moisture && <p className="px-4 pt-2 text-xs text-muted">{moistureLine(t, moisture)}</p>}
      <dl className="mt-3 grid grid-cols-3 gap-px border-t border-line bg-line text-center text-xs">
        {[
          [t("catalog.col.nozzle"), fm.range(p.nozzleTempMinC, p.nozzleTempMaxC, "°C")],
          [t("catalog.col.bed"), fm.range(p.bedTempMinC, p.bedTempMaxC, "°C")],
          [t("catalog.col.drying"), p.dryingTempC != null ? `${p.dryingTempC} °C` : "—"],
        ].map(([k, v]) => (
          <div key={k} className="bg-surface px-2 py-2">
            <dt className="text-[10px] uppercase tracking-wider text-faint">{k}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="p-4 pt-3">
        <div className="mb-1.5 flex items-baseline justify-between text-xs">
          <span className="text-muted">{countsText(t, r.counts)}</span>
          <span className="font-medium tabular-nums">
            {r.activeCount === 0 ? (
              <span className="text-faint">{t("catalog.card.outOfStock")}</span>
            ) : (
              <>
                {r.hasEstimate ? "≈ " : ""}
                {fm.g(r.stockG)}
                {r.unknownStockCount ? (
                  <span className="text-faint"> {t("catalog.card.unmeasured", { n: r.unknownStockCount })}</span>
                ) : null}
              </>
            )}
          </span>
        </div>
        <Gauge
          value={r.activeCount && r.unknownStockCount < r.activeCount ? r.stockG : r.activeCount ? null : 0}
          max={nominal || null}
          basis={r.hasEstimate ? "estimate" : "measured"}
        />
      </div>
    </Link>
  );
}
