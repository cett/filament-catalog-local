"use client";

// The base address of the labels on the settings page. An empty field removes it; the warnings are about the saved address.

import { useActionState } from "react";
import { saveLabelBaseUrlAction } from "@/app/settings-actions";
import { CardTitle } from "@/components/card-title";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { LabelUrlWarnings } from "@/components/label-url-warnings";
import { SavedNote } from "@/components/saved-note";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import type { LabelUrlWarning } from "@/lib/label-base-url";

const INITIAL: FormState = { ok: false, errors: [] };

export function LabelBaseUrlForm({
  stored,
  viewed,
  warnings,
}: {
  stored: string | null;
  /** the address this page is looked at: what the labels carry while nothing is saved */
  viewed: string;
  warnings: readonly LabelUrlWarning[];
}) {
  const t = useT();
  const [state, action, pending] = useActionState(saveLabelBaseUrlAction, INITIAL);
  const id = "settings-label-url";
  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <CardTitle>{t("settings.labelBaseUrl.title")}</CardTitle>
      <p className="text-sm leading-relaxed text-muted">{t("settings.labelBaseUrl.sub")}</p>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && <SavedNote>{t("settings.saved")}</SavedNote>}
      <Field
        label={t("settings.labelBaseUrl.label")}
        htmlFor={id}
        hint={t("settings.labelBaseUrl.hint", { url: viewed })}
        hintId={`${id}-hint`}
      >
        <input
          id={id}
          // the saved value is normalised by the server: the field shows it after a save
          key={stored ?? ""}
          name="label_base_url"
          className="input"
          defaultValue={state.values?.label_base_url ?? stored ?? ""}
          placeholder={viewed}
          autoComplete="off"
          inputMode="url"
          aria-describedby={`${id}-hint`}
        />
      </Field>
      <LabelUrlWarnings t={t} warnings={warnings} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("settings.save")}
        </button>
      </div>
    </form>
  );
}
