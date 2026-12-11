"use client";

// The catalogue card on the settings page (cett/filament-catalog-local#58, slice 2): the address of the SpoolmanDB list and the
// on/off switch. useActionState for the save; the check is on the server, and a failed save hands the typed values back.

import { useActionState } from "react";
import { saveCatalogSettingsAction } from "@/app/settings-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";

const INITIAL: FormState = { ok: false, errors: [] };

export function CatalogSettingsForm({ address, enabled }: { address: string; enabled: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveCatalogSettingsAction, INITIAL);
  const id = "settings-catalog";
  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <h2 className="text-lg font-semibold tracking-tight">{t("settings.catalog.title")}</h2>
      <p className="text-sm leading-relaxed text-muted">{t("settings.catalog.sub")}</p>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && (
        <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
          {t("settings.saved")}
        </p>
      )}
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="catalog_enabled"
          value="on"
          className="mt-1 h-4 w-4"
          defaultChecked={state.values ? state.values.catalog_enabled === "on" : enabled}
          aria-describedby={`${id}-enabled-hint`}
        />
        <span>
          <span className="font-medium">{t("settings.catalog.enabled")}</span>
          <span id={`${id}-enabled-hint`} className="mt-1 block text-xs text-faint">
            {t("settings.catalog.enabled.hint")}
          </span>
        </span>
      </label>
      <Field label={t("settings.catalog.label")} htmlFor={`${id}-address`}>
        <input
          id={`${id}-address`}
          name="catalog_address"
          className="input"
          defaultValue={state.values ? state.values.catalog_address : address}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
        />
      </Field>
      <p id={`${id}-hint`} className="text-xs text-faint">
        {t("settings.catalog.hint")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("settings.save")}
        </button>
      </div>
    </form>
  );
}
