"use client";

// The Drying thresholds card on the Equipment page (filament-catalog-local#3, slice S5). Built like the printer and dryer
// cards: useActionState for the save, a plain action for the reset, the checks on the server.

import { useActionState, useState } from "react";
import { resetDryingThresholdsAction, saveDryingThresholdsAction } from "@/app/equipment-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import { DEFAULT_DRYING_THRESHOLDS, HYGROSCOPIC_LEVELS, type HygroscopicLevel } from "@/lib/drying";
import { DRYING_FIELDS } from "@/lib/drying-thresholds";
import type { FormState } from "@/lib/form-state";

const INITIAL: FormState = { ok: false, errors: [] };

/**
 * Entry point. The fields are remounted (a new `key`) when the stored set goes from some keys to none, and after every reset:
 * a reset also clears a typed value that was never saved, and the stored set does not change in that case.
 */
export function DryingThresholdsForm({ stored }: { stored: Record<HygroscopicLevel, string | null> }) {
  const anyStored = HYGROSCOPIC_LEVELS.some((level) => stored[level] !== null);
  const [seen, setSeen] = useState({ any: anyStored, v: 0 });
  if (seen.any !== anyStored) setSeen({ any: anyStored, v: seen.v + (seen.any && !anyStored ? 1 : 0) });
  const remount = () => setSeen((s) => ({ ...s, v: s.v + 1 }));
  return <ThresholdsForm key={`t-${seen.v}`} stored={stored} onReset={remount} />;
}

function ThresholdsForm({ stored, onReset }: { stored: Record<HygroscopicLevel, string | null>; onReset: () => void }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveDryingThresholdsAction, INITIAL);
  // after the server has deleted the four keys, the fields are emptied again (a new key, see DryingThresholdsForm)
  const reset = async () => {
    await resetDryingThresholdsAction();
    onReset();
  };
  // the text that came back after a failed save wins; otherwise the stored value, or an empty field (the default applies)
  const value = (level: HygroscopicLevel) => state.values?.[level] ?? stored[level] ?? "";
  const id = (level: string) => `eq-drying-${level}`;

  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <h2 className="text-lg font-semibold tracking-tight">{t("equipment.drying.title")}</h2>
      <p className="text-sm leading-relaxed text-muted">{t("equipment.drying.sub")}</p>
      <FormErrors errors={state.errors} title={t("equipment.errors")} />
      {state.ok && (
        <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
          {t("equipment.saved")}
        </p>
      )}
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        {DRYING_FIELDS.map((f) => (
          <Field key={f.level} label={t(`drying.level.${f.level}`)} htmlFor={id(f.level)} unit={t("equipment.drying.unit")}>
            <input
              id={id(f.level)}
              name={f.level}
              className="input"
              defaultValue={value(f.level)}
              placeholder={String(DEFAULT_DRYING_THRESHOLDS[f.level])}
              autoComplete="off"
              inputMode="numeric"
            />
          </Field>
        ))}
      </div>
      <p className="text-xs text-faint">{t("equipment.drying.blankHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("equipment.save")}
        </button>
        <button type="submit" formAction={reset} formNoValidate className="btn btn-ghost" disabled={pending}>
          {t("equipment.drying.reset")}
        </button>
      </div>
    </form>
  );
}
