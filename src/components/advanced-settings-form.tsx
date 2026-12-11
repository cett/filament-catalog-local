"use client";

// The advanced block on the settings page (slice 3): four whole-number settings in a part that is closed by default. Each field has
// an "Alapérték" button that puts the default back into its box; nothing is stored until the form is sent. The check is on the
// server, which refuses the whole save when one value is out of range, so the typed values come back and nothing changes.

import { useActionState, useRef } from "react";
import { saveAdvancedSettingsAction } from "@/app/settings-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import { ADVANCED_FIELDS, type AdvancedKey, type AdvancedValues } from "@/lib/app-settings";
import type { FormState } from "@/lib/form-state";

const INITIAL: FormState = { ok: false, errors: [] };

// The translation keys of each field, and its unit (null: the field has none).
const TEXT: Record<AdvancedKey, { label: string; hint: string; unit: string | null }> = {
  cache_ttl_hours: {
    label: "settings.advanced.cacheTtl.label",
    hint: "settings.advanced.cacheTtl.hint",
    unit: "settings.advanced.cacheTtl.unit",
  },
  fit_reserve_c: {
    label: "settings.advanced.fitReserve.label",
    hint: "settings.advanced.fitReserve.hint",
    unit: "settings.advanced.fitReserve.unit",
  },
  fit_hard_ease: { label: "settings.advanced.fitHardEase.label", hint: "settings.advanced.fitHardEase.hint", unit: null },
  upload_max_mib: {
    label: "settings.advanced.uploadMax.label",
    hint: "settings.advanced.uploadMax.hint",
    unit: "settings.advanced.uploadMax.unit",
  },
};

export function AdvancedSettingsForm({ stored }: { stored: AdvancedValues }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveAdvancedSettingsAction, INITIAL);
  const inputs = useRef<Partial<Record<AdvancedKey, HTMLInputElement | null>>>({});
  const id = "settings-advanced";
  return (
    <section className="card space-y-4 lg:col-span-2" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight">
        {t("settings.advanced.title")}
      </h2>
      <p className="text-sm leading-relaxed text-muted">{t("settings.advanced.sub")}</p>
      <details>
        <summary className="cursor-pointer text-sm font-medium">{t("settings.advanced.open")}</summary>
        <form action={action} className="mt-4 space-y-5" aria-busy={pending}>
          <FormErrors errors={state.errors} title={t("settings.errors")} />
          {state.ok && (
            <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
              {t("settings.saved")}
            </p>
          )}
          {ADVANCED_FIELDS.map((f) => {
            const text = TEXT[f.key];
            const fieldId = `${id}-${f.key}`;
            const unit = text.unit === null ? undefined : t(text.unit);
            const defaultText = t("settings.advanced.default", { value: unit ? `${f.def} ${unit}` : String(f.def) });
            return (
              <div key={f.key} className="space-y-2">
                <Field
                  label={t(text.label)}
                  htmlFor={fieldId}
                  unit={unit}
                  hintId={`${fieldId}-hint`}
                  hint={
                    <>
                      {t(text.hint, { min: f.min, max: f.max })} {defaultText}
                    </>
                  }
                >
                  <input
                    id={fieldId}
                    name={f.key}
                    ref={(el) => {
                      inputs.current[f.key] = el;
                    }}
                    className="input max-w-[12rem]"
                    defaultValue={state.values?.[f.key] ?? String(stored[f.key])}
                    autoComplete="off"
                    inputMode="numeric"
                    aria-describedby={`${fieldId}-hint`}
                  />
                </Field>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const el = inputs.current[f.key];
                    if (el) el.value = String(f.def);
                  }}
                >
                  {t("settings.advanced.reset")}
                </button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {t("settings.save")}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}
