import Link from "next/link";
import { familyColor } from "@/components/charts";
import { countsText, type Fmt } from "@/components/catalog-page/profile-card";
import { DemoBadge, Swatch } from "@/components/ui";
import type { TFn } from "@/i18n/core";
import { familyLabel } from "@/lib/fields";
import type { CatalogRow } from "@/server/catalog";

/** The profiles table of the catalog: one row per profile, in its scroll wrapper. */
export function ProfilesTable({ rows, t, fm }: { rows: CatalogRow[]; t: TFn; fm: Fmt }) {
  return (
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
                <span className="badge" style={{ borderColor: familyColor(p.materialFamily) + "66", color: familyColor(p.materialFamily) }}>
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
  );
}
