"use client";

// The system currency card on the settings page (cett/filament-catalog-local#58, slice 1a). One currency for the whole database.
// Once a purchase exists the select is locked: the server refuses a change too (system_currency.locked), this only shows it.

import { useActionState } from "react";
import { saveSystemCurrencyAction } from "@/app/settings-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import { SYSTEM_CURRENCIES, type SystemCurrency } from "@/lib/system-currency";
import type { SystemCurrencySource } from "@/server/system-currency";

const INITIAL: FormState = { ok: false, errors: [] };

export function SystemCurrencyForm({
  currency,
  source,
  locked,
  outside,
}: {
  currency: SystemCurrency;
  source: SystemCurrencySource;
  locked: boolean;
  /** The purchases in another currency than the system currency; the notice shows their count. */
  outside: number;
}) {
  const t = useT();
  const [state, action, pending] = useActionState(saveSystemCurrencyAction, INITIAL);
  const id = "settings-system-currency";
  const options = SYSTEM_CURRENCIES.map((c) => ({ value: c, label: t(`settings.currency.option.${c}`) }));
  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <h2 className="text-lg font-semibold tracking-tight">{t("settings.currency.title")}</h2>
      <p className="text-sm leading-relaxed text-muted">{t("settings.currency.sub")}</p>
      <FormErrors errors={state.errors} title={t("settings.errors")} />
      {state.ok && (
        <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
          {t("settings.saved")}
        </p>
      )}
      {outside > 0 && (
        <p role="note" className="rounded-xl border border-warn/35 bg-warn/10 px-4 py-3 text-sm text-warn">
          {t("settings.currency.outside", { count: outside })}
        </p>
      )}
      {source === "purchases" && <p className="text-sm text-muted">{t("settings.currency.fromPurchases", { currency })}</p>}
      {locked && <p className="text-sm text-muted">{t("settings.currency.locked")}</p>}
      <Field label={t("settings.currency.label")} htmlFor={id}>
        <Select
          id={id}
          name="system_currency"
          options={options}
          defaultValue={state.values?.system_currency ?? currency}
          disabled={locked}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={locked || pending}>
          {t("settings.save")}
        </button>
      </div>
    </form>
  );
}
