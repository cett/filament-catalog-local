import Link from "next/link";
import { Gauge } from "@/components/charts";
import type { Fmt } from "@/components/catalog-page/profile-card";
import { StatusBadge, StockValue, Swatch } from "@/components/ui";
import { UsedForm } from "@/components/used-form";
import type { TFn } from "@/i18n/core";
import type { CatalogRow } from "@/server/catalog";

export type SpoolRow = { s: CatalogRow["spools"][number]; p: CatalogRow["profile"] };

/** The spools table of the catalog: one row per spool; `returnTo` is where the use form of a row sends the user back. */
export function SpoolsTable({ spoolRows, returnTo, t, fm }: { spoolRows: SpoolRow[]; returnTo: string; t: TFn; fm: Fmt }) {
  return (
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
                  <UsedForm spoolId={s.id} profileId={p.id} code={s.code} returnTo={returnTo} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
