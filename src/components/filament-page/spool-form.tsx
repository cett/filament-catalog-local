import { addSpoolAction, updateSpoolAction } from "@/app/actions";
import { getT } from "@/i18n/server";
import { SPOOL_STATUSES, spoolStatusKey } from "@/lib/fields";

export async function SpoolForm({
  s,
  profileId,
  defaultWeight,
}: {
  s?: import("@/db/schema").Spool;
  profileId: number;
  defaultWeight?: number | null;
}) {
  const { t } = await getT();
  return (
    <form action={s ? updateSpoolAction : addSpoolAction} className="mt-3 grid gap-2 sm:grid-cols-4">
      <input type="hidden" name="profileId" value={profileId} />
      {s && <input type="hidden" name="spoolId" value={s.id} />}
      <label>
        <span className="label">{t("spool.form.status")}</span>
        <select name="status" defaultValue={s?.status ?? "sealed"} className="input">
          {SPOOL_STATUSES.map((x) => (
            <option key={x} value={x}>
              {t(spoolStatusKey(x))}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">{t("spool.form.initialWeight")}</span>
        <input name="initialWeightG" inputMode="decimal" defaultValue={s?.initialWeightG ?? defaultWeight ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("spool.form.remaining")}</span>
        <input
          name="remainingG"
          inputMode="decimal"
          defaultValue={s?.remainingG ?? ""}
          className="input"
          placeholder={t("spool.form.remainingPlaceholder")}
        />
      </label>
      <label>
        <span className="label">{t("spool.form.remainingBasis")}</span>
        <select name="remainingOrigin" defaultValue={s?.remainingOrigin ?? ""} className="input">
          <option value="">—</option>
          <option value="measured">{t("spool.form.measured")}</option>
          <option value="estimate">{t("common.estimate")}</option>
        </select>
      </label>
      <label>
        <span className="label">{t("spool.form.receivedAt")}</span>
        <input type="date" name="receivedAt" defaultValue={s?.receivedAt?.slice(0, 10) ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("spool.form.openedAt")}</span>
        <input type="date" name="openedAt" defaultValue={s?.openedAt?.slice(0, 10) ?? ""} className="input" />
      </label>
      <label>
        <span className="label">{t("spool.location")}</span>
        <input name="location" defaultValue={s?.location ?? ""} className="input" placeholder={t("spool.locationPlaceholder")} />
      </label>
      <label>
        <span className="label">{t("spool.form.storage")}</span>
        <input
          name="storageMethod"
          defaultValue={s?.storageMethod ?? ""}
          className="input"
          placeholder={t("spool.form.storagePlaceholder")}
        />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{t("spool.moisture")}</span>
        <input name="moistureState" defaultValue={s?.moistureState ?? ""} className="input" />
      </label>
      <label className="sm:col-span-2">
        <span className="label">{t("common.note")}</span>
        <input name="notes" defaultValue={s?.notes ?? ""} className="input" />
      </label>
      <div className="sm:col-span-4">
        <button className="btn btn-primary btn-sm">{s ? t("spool.form.save") : t("spool.form.add")}</button>
      </div>
    </form>
  );
}
