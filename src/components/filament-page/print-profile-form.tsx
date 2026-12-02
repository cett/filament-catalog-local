import { savePrintProfileAction } from "@/app/actions";
import { Field } from "@/components/field";
import { Select } from "@/components/select";
import { getT } from "@/i18n/server";
import { ORIGINS, originKey } from "@/lib/fields";

type PrintProfileRow = typeof import("@/db/schema").printProfiles.$inferSelect;

export async function PrintProfileForm({ profileId, pp }: { profileId: number; pp?: PrintProfileRow }) {
  const { t } = await getT();
  return (
    <form action={savePrintProfileAction} className="mt-3 grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="profileId" value={profileId} />
      {pp && <input type="hidden" name="printProfileId" value={pp.id} />}
      <Field className="sm:col-span-2" label={t("filament.ppForm.name")}>
        <input name="name" required defaultValue={pp?.name ?? ""} className="input" placeholder={t("filament.ppForm.namePlaceholder")} />
      </Field>
      <Field label={t("filament.ppForm.slicer")}>
        <input name="slicer" defaultValue={pp?.slicer ?? "Orca Slicer"} className="input" />
      </Field>
      <Field label={t("filament.ppForm.printer")}>
        <input name="printer" defaultValue={pp?.printer ?? ""} className="input" />
      </Field>
      <Field label={t("filament.ppForm.nozzleDia")}>
        <input name="nozzleDiameterMm" inputMode="decimal" defaultValue={pp?.nozzleDiameterMm ?? "0.4"} className="input" />
      </Field>
      <Field label={t("filament.ppForm.nozzleMaterial")}>
        <input name="nozzleMaterial" defaultValue={pp?.nozzleMaterial ?? ""} className="input" />
      </Field>
      <Field label={t("filament.ppForm.version")}>
        <input name="version" defaultValue={pp?.version ?? ""} className="input" />
      </Field>
      <Field label={t("specs.col.origin")}>
        <Select name="origin" defaultValue={pp?.origin ?? "own"} options={ORIGINS.map((o) => ({ value: o, label: t(originKey(o)) }))} />
      </Field>
      <Field
        className="sm:col-span-2"
        label={
          <>
            {t("filament.ppForm.values")} <span className="font-normal text-faint">{t("filament.ppForm.valuesHint")}</span>
          </>
        }
      >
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
      </Field>
      <Field className="sm:col-span-2" label={t("common.note")}>
        <textarea name="notes" rows={2} className="input" defaultValue={pp?.notes ?? ""} />
      </Field>
      <div className="sm:col-span-2">
        <button className="btn btn-primary btn-sm">{t("filament.ppForm.save")}</button>
      </div>
    </form>
  );
}
