import Link from "next/link";
import { useT } from "@/i18n/client";
import type { Equipment } from "@/lib/equipment";
import { chamberKind } from "@/lib/fit";

/** A felhasználó nyomtatója és szárítója – vagy felszólítás a megadásukra (az űrlap a beállítás oldalon lesz). */
export function EquipmentCards({ equipment }: { equipment: Equipment }) {
  const t = useT();
  const { printer: p, dryer: d } = equipment;
  const na = t("fit.unknownMark");
  const deg = (v: number | null) => (v === null ? na : `${v} °C`);
  const kind = p ? chamberKind(p) : "unknown";
  const stats = (rows: [string, string][]) => (
    <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4 lg:grid-cols-2 2xl:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-bg/50 px-2 py-2">
          <dt className="text-[10px] uppercase tracking-wider text-faint">{k}</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card">
        <div className="flex items-center justify-between gap-2">
          <p className="h-eyebrow">{t("tut.equipment.printer")}</p>
          <Link href="/equipment" className="link text-xs">
            {t("tut.equipment.edit")}
          </Link>
        </div>
        {p ? (
          <>
            <h2 className="mt-1 text-lg font-semibold">{p.name ?? t("tut.equipment.unnamed")}</h2>
            {stats([
              [t("tut.equipment.maxNozzle"), deg(p.maxNozzleC)],
              [t("tut.equipment.maxBed"), deg(p.maxBedC)],
              [
                t("tut.equipment.chamber"),
                kind === "active" && p.maxChamberC !== null ? `${p.maxChamberC} °C` : t(`tut.equipment.chamber.${kind}`),
              ],
              [t("tut.equipment.toolheads"), p.heatedToolheads === null ? na : String(p.heatedToolheads)],
            ])}
          </>
        ) : (
          <p className="mt-2 text-sm leading-relaxed text-muted">{t("tut.equipment.setupPrinter")}</p>
        )}
      </div>
      <div className="card">
        <div className="flex items-center justify-between gap-2">
          <p className="h-eyebrow">{t("tut.equipment.dryer")}</p>
          <Link href="/equipment" className="link text-xs">
            {t("tut.equipment.edit")}
          </Link>
        </div>
        {d ? (
          <>
            <h2 className="mt-1 text-lg font-semibold">{d.name ?? t("tut.equipment.unnamed")}</h2>
            {stats([
              [t("tut.equipment.range"), d.minC === null && d.maxC === null ? na : `${d.minC ?? "?"}–${d.maxC ?? "?"} °C`],
              [t("tut.equipment.zones"), d.zones === null ? na : String(d.zones)],
              [t("tut.equipment.capacity"), d.capacitySpools === null ? na : t("tut.equipment.capacityValue", { count: d.capacitySpools })],
              [t("tut.equipment.power"), d.powerW === null ? na : `${d.powerW} W`],
            ])}
          </>
        ) : (
          <p className="mt-2 text-sm leading-relaxed text-muted">{t("tut.equipment.setupDryer")}</p>
        )}
      </div>
    </div>
  );
}
