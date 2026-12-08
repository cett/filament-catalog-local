import { Field } from "@/components/field";
import { Select } from "@/components/select";
import type { TFn } from "@/i18n/core";
import { SPOOL_EVENT_TYPES, SPOOL_STATUSES, spoolEventKey, spoolStatusKey } from "@/lib/fields";

/** The values of the event form as text: what the inputs hold (the add form starts with the defaults, the edit form with the stored event). */
export interface EventFormValues {
  type: string;
  at: string;
  remainingG: string;
  usedG: string;
  isEstimate: boolean;
  dryTempC: string;
  dryHours: string;
  newStatus: string;
  note: string;
}

export const EMPTY_EVENT_FORM: EventFormValues = {
  type: "measure",
  at: "",
  remainingG: "",
  usedG: "",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "",
};

/** An empty value renders no `value` attribute at all (the markup of the add form stays what it always was). */
const opt = (v: string) => (v === "" ? undefined : v);

/**
 * The input cells of the spool event form, shared by the form that records a new event and the form that edits a stored one:
 * ONE set of labels, so every label and hint is the same text in both. Pure markup with the translator passed in, so a server
 * component (the add form) and a client component (the edit form) render the very same fields. The caller owns the `<form>`,
 * its grid (six columns on wide screens) and the submit cell.
 */
export function SpoolEventFields({ t, values }: { t: TFn; values: EventFormValues }) {
  return (
    <>
      <Field label={t("spool.event.type")}>
        <Select name="type" defaultValue={values.type} options={SPOOL_EVENT_TYPES.map((x) => ({ value: x, label: t(spoolEventKey(x)) }))} />
      </Field>
      <Field label={t("common.date")}>
        <input type="date" name="at" defaultValue={values.at} className="input" required />
      </Field>
      <Field label={t("spool.event.remaining")}>
        <input
          name="remainingG"
          inputMode="decimal"
          className="input"
          defaultValue={opt(values.remainingG)}
          placeholder={t("spool.event.remainingPlaceholder")}
        />
      </Field>
      <Field label={t("spool.event.used")}>
        <input
          name="usedG"
          inputMode="decimal"
          className="input"
          defaultValue={opt(values.usedG)}
          placeholder={t("spool.event.usedPlaceholder")}
        />
      </Field>
      <label>
        <span className="label">{t("spool.event.dry")}</span>
        <span className="flex gap-1">
          <input
            name="dryTempC"
            inputMode="decimal"
            className="input"
            defaultValue={opt(values.dryTempC)}
            placeholder="°C"
            aria-label={t("field.dryingTempC")}
          />
          <input
            name="dryHours"
            inputMode="decimal"
            className="input"
            defaultValue={opt(values.dryHours)}
            placeholder="h"
            aria-label={t("field.dryingTimeH")}
          />
        </span>
      </label>
      <Field label={t("spool.event.newStatus")}>
        <Select
          name="newStatus"
          defaultValue={opt(values.newStatus)}
          placeholder={"\u2014"}
          options={SPOOL_STATUSES.map((x) => ({ value: x, label: t(spoolStatusKey(x)) }))}
        />
      </Field>
      <Field className="sm:col-span-4" label={t("common.note")}>
        <input name="note" className="input" defaultValue={opt(values.note)} />
      </Field>
      <label className="flex items-center gap-2 self-end pb-2 text-xs text-muted">
        <input
          type="checkbox"
          name="isEstimate"
          defaultChecked={values.isEstimate || undefined}
          className="h-4 w-4 accent-[var(--color-accent)]"
        />{" "}
        {t("spool.event.onlyEstimate")}
      </label>
    </>
  );
}
