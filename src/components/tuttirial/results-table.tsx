import { DataTable } from "@/components/data-table";
import { FitBadge } from "@/components/tuttirial/fit";
import { range } from "@/components/tuttirial/filtering";
import type { TutEntry } from "@/data/tuttirial";
import type { LocalizedTuttirial } from "@/data/tuttirial-i18n";
import { useT } from "@/i18n/client";
import type { FitResult } from "@/lib/fit";

/** The results as one table row per entry; a click on a row hands the entry to `onPick`. */
export function ResultsTable({
  list,
  L,
  fits,
  stock,
  onPick,
}: {
  list: TutEntry[];
  L: LocalizedTuttirial;
  fits: Map<string, FitResult>;
  stock: Record<string, number>;
  onPick: (e: TutEntry) => void;
}) {
  const t = useT();
  return (
    <DataTable className="card overflow-x-auto !p-0" tableClassName="min-w-[1100px]">
      <thead>
        <tr>
          <th>{t("tut.col.filament")}</th>
          <th>{t("tut.col.group")}</th>
          <th>{t("tut.col.fit")}</th>
          <th>{t("tut.col.nozzle")}</th>
          <th>{t("tut.col.bed")}</th>
          <th>{t("tut.col.chamber")}</th>
          <th>{t("tut.col.fan")}</th>
          <th>{t("tut.col.drying")}</th>
          <th>{t("tut.col.nozzleType")}</th>
          <th>{t("tut.col.heat")}</th>
          <th>{t("tut.col.stock")}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((e) => (
          <tr key={e.id} className="cursor-pointer" onClick={() => onPick(e)}>
            <td>
              <span className="font-medium">{e.name}</span>
              <span className="block text-xs text-faint">{e.aliases.slice(0, 2).join(", ")}</span>
            </td>
            <td className="text-xs text-muted">{L.sub(e.sub)}</td>
            <td>{fits.get(e.id)!.fit ? <FitBadge fit={fits.get(e.id)!.fit} /> : <span className="text-faint">—</span>}</td>
            <td className="tabular-nums">{range(e.nozzle, "°C")}</td>
            <td className="tabular-nums">{range(e.bed, "°C")}</td>
            <td className="tabular-nums text-xs">
              {e.chamber && e.chamber[1] > 0
                ? range([Math.min(e.chamber[0] || e.chamber[1], 999), e.chamber[1]], "°C")
                : e.chamberMode === "open"
                  ? t("tut.chamber.offOpen")
                  : t("tut.chamber.off")}
            </td>
            <td className="tabular-nums">{range(e.fan, "%")}</td>
            <td className="tabular-nums">{e.dry[2] ? `${e.dry[0]} °C · ${e.dry[1]}–${e.dry[2]} h` : "—"}</td>
            <td>
              {e.hardened ? (
                <span className="badge badge-danger">{t("tut.nozzle.hardened")}</span>
              ) : (
                <span className="text-faint">{t("tut.nozzle.plain")}</span>
              )}
            </td>
            <td className="text-xs tabular-nums text-muted">{e.hdt}</td>
            <td>
              {stock[e.family] ? (
                <span className="badge badge-ok">{t("common.spools", { count: stock[e.family] })}</span>
              ) : (
                <span className="text-faint">—</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
