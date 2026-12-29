import { addSpoolEventAction } from "@/app/actions";
import { Field } from "@/components/field";
import { Select } from "@/components/select";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { PROJECT_LIST_ID, PROJECT_MAX } from "@/server/stock/print-project";
import { failReasonOptions } from "@/server/stock/print-waste";

/**
 * „Használtam” gomb + kis űrlap egy tekercshez: felhasznált gramm (a szeletelő becslése), dátum, megjegyzés.
 * A meglévő `addSpoolEventAction`-t hívja „print_use” típussal; a maradék becslésként frissül, a bontatlan tekercs „bontott” lesz.
 * JS nélkül is működik (<details>). `returnTo`: a katalógusból indítva oda tér vissza.
 * `drying`: ha a tekercs szárítást javasol, a gomb fölött egy halk megjegyzés áll; a form ettől nem változik (nem kötelező, nem tiltja a gombot).
 */
export async function UsedForm({
  spoolId,
  profileId,
  code,
  returnTo,
  drying,
}: {
  spoolId: number;
  profileId: number;
  code: string;
  returnTo?: string;
  drying?: { days: number } | null;
}) {
  const { t } = await getT();
  return (
    <details className="group relative">
      <summary className="btn btn-sm inline-flex cursor-pointer list-none" aria-label={t("spool.use.aria", { code })}>
        {t("spool.use.button")}
      </summary>
      <form
        action={addSpoolEventAction}
        className="mt-2 grid w-64 max-w-full gap-2 rounded-xl border border-line-strong bg-surface p-3 text-left"
      >
        <input type="hidden" name="profileId" value={profileId} />
        <input type="hidden" name="spoolId" value={spoolId} />
        <input type="hidden" name="type" value="print_use" />
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        <p className="text-sm font-semibold">{t("spool.use.title")}</p>
        <Field label={t("spool.use.grams")}>
          <input
            name="usedG"
            inputMode="decimal"
            className="input"
            placeholder={t("spool.use.gramsPlaceholder")}
            required
            autoComplete="off"
          />
          <span className="mt-1 block text-[11px] leading-snug text-faint">{t("spool.use.gramsHint")}</span>
        </Field>
        <Field label={t("spool.use.date")}>
          <input type="date" name="at" defaultValue={todayIso()} className="input" />
        </Field>
        {/* the print's name is the `note` field the action reads (a print_use event's name); the note and the flag are the print's own */}
        <Field label={t("spool.use.name")}>
          <input name="note" required maxLength={200} className="input" placeholder={t("spool.use.namePlaceholder")} />
        </Field>
        <Field label={t("spool.use.note")}>
          <input name="printNote" className="input" placeholder={t("spool.use.notePlaceholder")} maxLength={500} />
        </Field>
        <Field label={t("prints.project")}>
          <input name="printProject" list={PROJECT_LIST_ID} className="input" maxLength={PROJECT_MAX} autoComplete="off" />
        </Field>
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" name="printFailed" value="on" className="mt-0.5" />
          <span>
            {t("spool.use.failed")}
            <span className="block text-[11px] leading-snug text-faint">{t("spool.use.failedHint")}</span>
          </span>
        </label>
        {/* both are here, the form works without JavaScript: the action reads the one the failed box allows */}
        <Field label={t("prints.waste.label")}>
          <input name="printWasteG" inputMode="decimal" className="input" autoComplete="off" />
          <span className="mt-1 block text-[11px] leading-snug text-faint">{t("prints.waste.hint")}</span>
        </Field>
        <Field label={t("prints.reason.label")}>
          <Select name="printFailReason" placeholder={t("prints.reason.none")} options={failReasonOptions(t)} />
          <span className="mt-1 block text-[11px] leading-snug text-faint">{t("prints.reason.hint")}</span>
        </Field>
        <p className="text-[11px] leading-snug text-faint">{t("spool.use.hint")}</p>
        {drying && <p className="text-[11px] leading-snug text-muted">{t("drying.advised.notice", { count: drying.days })}</p>}
        <button className="btn btn-primary btn-sm">{t("spool.use.submit")}</button>
      </form>
    </details>
  );
}
