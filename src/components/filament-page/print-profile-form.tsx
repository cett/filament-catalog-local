import { savePrintProfileAction } from "@/app/actions";
import { getT } from "@/i18n/server";
import { ORIGINS, originKey } from "@/lib/fields";

type PrintProfileRow = typeof import("@/db/schema").printProfiles.$inferSelect;

export async function PrintProfileForm({ profileId, pp }: { profileId: number; pp?: PrintProfileRow }) {
  const { t } = await getT();
  return (
    <form action={savePrintProfileAction} className="mt-3 grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="profileId" value={profileId} />
      {pp && <input type="hidden" name="printProfileId" value={pp.id} />}
      <label className="sm:col-span-2">
        <span className="label">{t("filament.ppForm.name")}</span>
        <input name="name" required defaultValue={pp?.name ?? ""} className="input" placeholder={t("filament.ppForm.namePlaceholder")} />
      </label>
      <label>
        <span className="label">{t("filament.ppForm.slicer")}</span>
        <input name="slicer" defaultValue={pp?.slicer ?? "Orca Slicer"} className="input" />
      </label>
      <label>
        <span className="label">{t("filament.ppForm.printer")}</span>
        <input name="printer" defaultValue={pp?.printer ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("filament.ppForm.nozzleDia")}</span>
        <input name="nozzleDiameterMm" inputMode="decimal" defaultValue={pp?.nozzleDiameterMm ?? "0.4"} className="input" />
      </label>
      <label>
        <span className="label">{t("filament.ppForm.nozzleMaterial")}</span>
        <input name="nozzleMaterial" defaultValue={pp?.nozzleMaterial ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("filament.ppForm.version")}</span>
        <input name="version" defaultValue={pp?.version ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("specs.col.origin")}</span>
        <select name="origin" defaultValue={pp?.origin ?? "own"} className="input">
          {ORIGINS.map((o) => (
            <option key={o} value={o}>
              {t(originKey(o))}
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-2">
        <span className="label">
          {t("filament.ppForm.values")} <span className="font-normal text-faint">{t("filament.ppForm.valuesHint")}</span>
        </span>
        <textarea
          name="settings"
          rows={6}
          className="input mono"
          defaultValue={
            pp
              ? Object.entries(pp.settings)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join("\n")
              : "nozzle_temp_c: \nbed_temp_c: \nchamber_temp_c: \nfan_pct: \nflow_ratio: \npressure_advance: "
          }
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{t("common.note")}</span>
        <textarea name="notes" rows={2} className="input" defaultValue={pp?.notes ?? ""} />
      </label>
      <div className="sm:col-span-2">
        <button className="btn btn-primary btn-sm">{t("filament.ppForm.save")}</button>
      </div>
    </form>
  );
}
