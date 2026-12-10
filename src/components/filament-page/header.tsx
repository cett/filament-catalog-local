import Link from "next/link";
import type { ReactNode } from "react";
import { familyColor } from "@/components/charts";
import { DemoBadge, OriginBadge, Swatch } from "@/components/ui";
import type { getT } from "@/i18n/server";
import { ORIGINS, familyLabel, originKey } from "@/lib/fields";
import type { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The card at the top of the filament page: swatch, names, badges, the action links, the six setting tiles and the legend of
 * the origin badges. `O` renders the origin badge of a field (the page builds it from the provenance of the profile).
 */
export function FilamentHeader({
  p,
  t,
  fm,
  O,
  moisture,
}: {
  p: ProfileFull["profile"];
  t: T;
  fm: ReturnType<typeof makeFormat>;
  O: (k: string) => ReactNode;
  /** The moisture sensitivity line, or null when the profile has no level (then no line at all). */
  moisture: string | null;
}) {
  const fc = familyColor(p.materialFamily);
  const tiles = [
    { k: t("filament.tile.nozzle"), v: fm.range(p.nozzleTempMinC, p.nozzleTempMaxC, "°C"), o: "nozzleTempMinC" },
    { k: t("filament.tile.bed"), v: fm.range(p.bedTempMinC, p.bedTempMaxC, "°C"), o: "bedTempMinC" },
    { k: t("filament.tile.chamber"), v: fm.range(p.chamberTempMinC, p.chamberTempMaxC, "°C"), o: "chamberTempMinC" },
    { k: t("filament.tile.fan"), v: fm.range(p.fanMinPct, p.fanMaxPct, "%"), o: "fanMinPct" },
    {
      k: t("filament.tile.flow"),
      v: p.maxVolumetricFlowMm3s != null ? `${fm.num(p.maxVolumetricFlowMm3s, 1)} mm³/s` : "—",
      o: "maxVolumetricFlowMm3s",
    },
    {
      k: t("filament.tile.drying"),
      v: p.dryingTempC != null ? `${p.dryingTempC} °C${p.dryingTimeH != null ? ` · ${p.dryingTimeH} h` : ""}` : "—",
      o: "dryingTempC",
    },
  ];

  return (
    <header className="card relative mb-5 overflow-hidden animate-fade">
      <span
        className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-20 blur-3xl"
        style={{ background: p.colorHex && /^#[0-9a-f]{3,6}$/i.test(p.colorHex) ? p.colorHex : fc }}
      />
      <div className="relative flex flex-wrap items-start gap-5">
        <Swatch hex={p.colorHex} size={88} label={p.colorName ?? undefined} />
        <div className="min-w-[15rem] flex-1">
          <p className="text-sm text-muted">
            {p.manufacturer}
            {p.brand && p.brand !== p.manufacturer ? ` · ${p.brand}` : ""}
            {p.productType ? ` · ${p.productType}` : ""}
          </p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight sm:text-3xl">{p.productName}</h1>
          <p className="mt-1 text-sm text-muted">
            {p.colorName ?? t("filament.noColor")}
            {p.colorCode ? ` (${p.colorCode})` : ""}
            {p.sku ? (
              <>
                {" "}
                · SKU <span className="mono text-fg">{p.sku}</span>
              </>
            ) : null}
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className="badge" style={{ borderColor: fc + "66", color: fc }}>
              {familyLabel(t, p.materialFamily)}
            </span>
            {p.materialNameRaw && p.materialNameRaw !== p.materialFamily && (
              <span className="badge" title={t("field.materialNameRaw")}>
                {p.materialNameRaw}
              </span>
            )}
            {p.diameterMm != null && (
              <span className="badge">
                Ø {p.diameterMm} mm{p.diameterToleranceMm != null ? ` ± ${p.diameterToleranceMm}` : ""}
              </span>
            )}
            {p.netWeightG != null && <span className="badge">{t("filament.netBadge", { g: fm.g(p.netWeightG) })}</span>}
            {p.effect && <span className="badge">{p.effect}</span>}
            {p.finish && <span className="badge">{p.finish}</span>}
            {p.abrasive && <span className="badge badge-danger">{t("filament.abrasiveBadge")}</span>}
            {p.isDemo && <DemoBadge />}
          </div>
          {moisture && <p className="mt-2 text-sm text-muted">{moisture}</p>}
        </div>
        <div className="flex w-full flex-wrap gap-2 no-print 2xl:w-auto">
          <Link href={`/tuttirial?q=${encodeURIComponent(p.materialNameRaw ?? p.materialFamily)}`} className="btn btn-ghost">
            {t("filament.btn.tuttirial", { family: p.materialFamily })}
          </Link>
          <Link href={`/compare?ids=${p.id}`} className="btn">
            {t("nav.compare")}
          </Link>
          <Link href={`/filaments/new?from=${p.id}`} className="btn">
            {t("filament.btn.copy")}
          </Link>
          <Link href={`/filaments/${p.id}/edit`} className="btn btn-primary">
            {t("filament.btn.edit")}
          </Link>
        </div>
      </div>
      <dl className="relative mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.k} className="bg-surface px-4 py-3">
            <dt className="flex items-center justify-between gap-2 text-[10.5px] uppercase tracking-wider text-faint">
              {tile.k} {O(tile.o)}
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{tile.v}</dd>
          </div>
        ))}
      </dl>
      <p className="relative mt-3 text-[11px] text-faint">
        {t("filament.legend")}{" "}
        {ORIGINS.map((o) => (
          <span key={o} className="mr-2 inline-flex items-center gap-1">
            <OriginBadge origin={o} /> {t(originKey(o))}
          </span>
        ))}
      </p>
    </header>
  );
}
