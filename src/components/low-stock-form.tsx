"use client";

// The low-stock limit card on the settings page (cett/filament-catalog-local#58, slice 1a). useActionState for the save; the
// check is on the server, and a failed save hands the typed text back.

import { useActionState } from "react";
import { saveLowStockAction } from "@/app/settings-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import { LOW_STOCK_MAX_G, LOW_STOCK_MIN_G } from "@/lib/app-settings";

const INITIAL: FormState = { ok: false, errors: [] };

export function LowStockForm({ stored }: { stored: number }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveLowStockAction, INITIAL);
  const id = "settings-low-stock";
  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <h2 className="text-lg font-semibold tracking-tight">{t("settings.lowStock.title")}</h2>
      <p className="text-sm leading-relaxed text-muted">{t("settings.lowStock.sub")}</p>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && (
        <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
          {t("settings.saved")}
        </p>
      )}
      <Field label={t("settings.lowStock.label")} htmlFor={id} unit={t("settings.lowStock.unit")}>
        <input
          id={id}
          name="low_stock_g"
          className="input"
          defaultValue={state.values?.low_stock_g ?? String(stored)}
          placeholder={String(stored)}
          autoComplete="off"
          inputMode="numeric"
          aria-describedby={`${id}-hint`}
        />
      </Field>
      <p id={`${id}-hint`} className="text-xs text-faint">
        {t("settings.lowStock.hint", { min: LOW_STOCK_MIN_G, max: LOW_STOCK_MAX_G })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("settings.save")}
        </button>
      </div>
    </form>
  );
}
