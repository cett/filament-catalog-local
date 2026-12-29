import Link from "next/link";
import { Gauge } from "@/components/charts";
import type { Fmt } from "@/components/catalog-page/profile-card";
import { DataTable } from "@/components/data-table";
import { DryingBadge, noticeOf } from "@/components/drying-badge";
import { StatusBadge, StockValue, Swatch } from "@/components/ui";
import { UsedForm } from "@/components/used-form";
import type { TFn } from "@/i18n/core";
import type { DryingAdvice } from "@/lib/drying-advice";
import { lastDryingLine } from "@/lib/last-drying";
import type { CatalogRow } from "@/server/catalog";
import { SelectAllCheck, SpoolCheck } from "./spool-selection";

export type SpoolRow = { s: CatalogRow["spools"][number]; p: CatalogRow["profile"] };

/** The last drying of a spool under its status badge; renders nothing when the spool has none. */
function LastDrying({ s, t, fm }: { s: SpoolRow["s"]; t: TFn; fm: Fmt }) {
  const line = lastDryingLine(s, fm.date);
  if (!line) return null;
  return (
    <div className="mt-1 text-xs text-muted">
      {t("spool.lastDrying")}: {line}
    </div>
  );
}

/**
 * Where a spool is, in one word under its place text: in a bag, in a slot, or the text is not a place of the tree. A spool with no
 * place text at all shows nothing (the dash says it), and a place of another kind shows nothing extra.
 */
export function PlaceBadge({ s, t }: { s: SpoolRow["s"]; t: TFn }) {
  const label =
    s.location === null
      ? null
      : s.locationId === null
        ? t("catalog.place.none")
        : s.locationKind === "vacbag"
          ? t("catalog.place.inBag")
          : s.locationKind === "slot"
            ? t("catalog.place.inSlot")
            : null;
  if (!label) return null;
  return <span className="badge ml-1.5 !px-1.5 !text-[10px] !leading-4">{label}</span>;
}

/**
 * The spools table of the catalog: one row per spool; `returnTo` is where the use form of a row sends the user back; `advice` holds
 * the drying advice of the spools that have some (the others are absent).
 */
export function SpoolsTable({
  spoolRows,
  returnTo,
  advice,
  t,
  fm,
}: {
  spoolRows: SpoolRow[];
  returnTo: string;
  advice: ReadonlyMap<number, DryingAdvice>;
  t: TFn;
  fm: Fmt;
}) {
  return (
    <DataTable className="card overflow-x-auto !p-0" tableClassName="min-w-[980px]">
      <thead>
        <tr>
          <th className="w-10">
            <SelectAllCheck visible={spoolRows.map((r) => r.s.id)} />
          </th>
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
            <td>
              <SpoolCheck id={s.id} code={s.code} />
            </td>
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
              <LastDrying s={s} t={t} fm={fm} />
              <DryingBadge advice={advice.get(s.id) ?? null} t={t} fm={fm} />
            </td>
            <td>
              <StockValue g={s.stockG} basis={s.stockBasis} />
            </td>
            <td>
              <Gauge value={s.stockG} max={s.initialWeightG} basis={s.stockBasis} />
            </td>
            <td className="text-muted">
              {s.location ?? "—"}
              <PlaceBadge s={s} t={t} />
            </td>
            <td className="text-muted">{fm.date(s.purchasedAt)}</td>
            <td className="text-muted">{s.seller ?? "—"}</td>
            <td className="tabular-nums">
              {s.cost?.effective != null ? (
                <>
                  {fm.money(s.cost.effective, s.cost.currency)}
                  {s.cost.computed && (
                    <span className="badge badge-estimate ml-1.5 !px-1.5 !text-[10px] !leading-4" title={t("catalog.spools.computedTitle")}>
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
                <UsedForm spoolId={s.id} profileId={p.id} code={s.code} returnTo={returnTo} drying={noticeOf(advice.get(s.id))} />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
