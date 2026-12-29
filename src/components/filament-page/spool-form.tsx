import { addSpoolAction, updateSpoolAction } from "@/app/actions";
import { Field } from "@/components/field";
import { SpoolPlaceField } from "@/components/locations/place-picker";
import { Select } from "@/components/select";
import { getT } from "@/i18n/server";
import { SPOOL_STATUSES, spoolStatusKey } from "@/lib/fields";
import type { PickerPlace } from "@/lib/location-rules";
import type { Spool } from "@/server/profiles";

export async function SpoolForm({
  s,
  profileId,
  defaultWeight,
  places,
}: {
  s?: Spool;
  profileId: number;
  defaultWeight?: number | null;
  /** the storage places; with none the location stays a plain text field */
  places: readonly PickerPlace[];
}) {
  const { t } = await getT();
  const tree = places.length > 0;
  // with a tree the picker takes half a row, so the two fields after it share the next one
  const half = tree ? "sm:col-span-2" : undefined;
  return (
    <form action={s ? updateSpoolAction : addSpoolAction} className="mt-3 grid gap-2 sm:grid-cols-4">
      <input type="hidden" name="profileId" value={profileId} />
      {s && <input type="hidden" name="spoolId" value={s.id} />}
      <Field label={t("spool.form.status")}>
        <Select
          name="status"
          defaultValue={s?.status ?? "sealed"}
          options={SPOOL_STATUSES.map((x) => ({ value: x, label: t(spoolStatusKey(x)) }))}
        />
      </Field>
      <Field label={t("spool.form.initialWeight")}>
        <input name="initialWeightG" inputMode="decimal" defaultValue={s?.initialWeightG ?? defaultWeight ?? ""} className="input" />
      </Field>
      <Field label={t("spool.form.remaining")}>
        <input
          name="remainingG"
          inputMode="decimal"
          defaultValue={s?.remainingG ?? ""}
          className="input"
          placeholder={t("spool.form.remainingPlaceholder")}
        />
      </Field>
      <Field label={t("spool.form.remainingBasis")}>
        <Select
          name="remainingOrigin"
          defaultValue={s?.remainingOrigin ?? ""}
          placeholder="—"
          options={[
            { value: "measured", label: t("spool.form.measured") },
            { value: "estimate", label: t("common.estimate") },
          ]}
        />
      </Field>
      <Field label={t("spool.form.receivedAt")}>
        <input type="date" name="receivedAt" defaultValue={s?.receivedAt?.slice(0, 10) ?? ""} className="input" />
      </Field>
      <Field label={t("spool.form.openedAt")}>
        <input type="date" name="openedAt" defaultValue={s?.openedAt?.slice(0, 10) ?? ""} className="input" />
      </Field>
      {tree ? (
        <SpoolPlaceField
          // a saved (or moved) place shows at once: the picker holds its own choice
          key={`${s?.locationId ?? ""}|${s?.location ?? ""}`}
          className="min-w-0 sm:col-span-2"
          places={places}
          locationId={s?.locationId ?? null}
          location={s?.location ?? null}
          label={t("spool.location")}
          hint={s ? t("picker.hint.spool") : undefined}
        />
      ) : (
        <Field label={t("spool.location")}>
          <input name="location" defaultValue={s?.location ?? ""} className="input" placeholder={t("spool.locationPlaceholder")} />
        </Field>
      )}
      <Field className={half} label={t("spool.form.storage")}>
        <input
          name="storageMethod"
          defaultValue={s?.storageMethod ?? ""}
          className="input"
          placeholder={t("spool.form.storagePlaceholder")}
        />
      </Field>
      <Field className="sm:col-span-2" label={t("spool.moisture")}>
        <input name="moistureState" defaultValue={s?.moistureState ?? ""} className="input" />
      </Field>
      <Field className={tree ? "sm:col-span-4" : "sm:col-span-2"} label={t("common.note")}>
        <input name="notes" defaultValue={s?.notes ?? ""} className="input" />
      </Field>
      <div className="sm:col-span-4">
        <button className="btn btn-primary btn-sm">{s ? t("spool.form.save") : t("spool.form.add")}</button>
      </div>
    </form>
  );
}
