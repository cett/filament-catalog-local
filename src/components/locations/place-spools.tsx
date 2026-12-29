// The spools of the selected place and of everything below it, ten to a page.

import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { DemoBadge, StatusBadge, StockValue, Swatch } from "@/components/ui";
import { getT } from "@/i18n/server";
import { fmtG } from "@/lib/format";
import { joinLocationPath } from "@/lib/location-path";
import type { PlaceView } from "@/server/location-view";

/** The weight a new spool usually has: another one is written next to what is left. */
const USUAL_WEIGHT_G = 1000;

export async function PlaceSpools({ view }: { view: PlaceView }) {
  const { t, locale } = await getT();
  const node = view.selected!;
  const href = (page: number) => `/locations?id=${node.id}&page=${page}`;
  return (
    <section className="card !px-2 !pb-2" aria-labelledby="place-spools">
      <h3 id="place-spools" className="h-eyebrow px-3 pb-2">
        {t("locations.spools.title", { count: node.spoolsTotal })}
      </h3>
      {view.spools.length === 0 ? (
        <p className="px-3 pb-4 pt-2 text-sm text-muted">{t("locations.spools.empty")}</p>
      ) : (
        <DataTable tableClassName="min-w-[600px]">
          <thead>
            <tr>
              <th scope="col">{t("locations.col.code")}</th>
              <th scope="col">{t("locations.col.filament")}</th>
              <th scope="col">{t("locations.col.material")}</th>
              <th scope="col">{t("locations.col.remaining")}</th>
              <th scope="col">{t("locations.col.where")}</th>
            </tr>
          </thead>
          <tbody>
            {view.spools.map((s) => {
              const gone = s.status === "empty" || s.status === "discarded";
              const name = [s.profile.manufacturer, s.profile.productName, s.profile.colorName].filter(Boolean).join(" · ");
              return (
                <tr key={s.id} className={gone ? "text-faint" : undefined}>
                  <td className="whitespace-nowrap">
                    <Link href={`/filaments/${s.profile.id}#keszlet`} className="mono link">
                      {s.code}
                    </Link>
                  </td>
                  <td>
                    <span className="flex items-center gap-2">
                      <Swatch hex={s.profile.colorHex} size={18} />
                      <span className="flex min-w-0 flex-col items-start gap-1">
                        <span className="break-words">{name}</span>
                        <span className="flex flex-wrap gap-1">
                          <StatusBadge status={s.status} />
                          {s.profile.isDemo && <DemoBadge />}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td>{s.profile.materialFamily}</td>
                  <td className="whitespace-nowrap">
                    <StockValue g={s.stockG} basis={s.stockBasis} />
                    {!gone && s.stockG !== null && s.initialWeightG !== null && s.initialWeightG !== USUAL_WEIGHT_G && (
                      <span className="text-faint"> / {fmtG(s.initialWeightG, locale)}</span>
                    )}
                  </td>
                  <td className="text-muted">{s.below.length === 0 ? t("locations.here") : joinLocationPath(s.below)}</td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
      {view.pages > 1 && (
        <nav className="flex flex-wrap items-center justify-end gap-3 px-3 py-2 text-sm" aria-label={t("locations.pages")}>
          <span className="mono text-muted">{t("paging.range", { from: view.from, to: view.to, total: node.spoolsTotal })}</span>
          {view.page > 1 && (
            <Link href={href(view.page - 1)} scroll={false} className="btn btn-sm">
              {t("paging.prev")}
            </Link>
          )}
          {view.page < view.pages && (
            <Link href={href(view.page + 1)} scroll={false} className="btn btn-sm">
              {t("paging.next")}
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
