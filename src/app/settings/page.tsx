// The settings page (cett/filament-catalog-local#58, slices 1a, 2 and 3): the language, the system currency, the low-stock limit,
// the catalogue search (its address and its on/off switch) and, collapsed, the advanced block.

import { AdvancedSettingsForm } from "@/components/advanced-settings-form";
import { CatalogSettingsForm } from "@/components/catalog-settings-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LowStockForm } from "@/components/low-stock-form";
import { SystemCurrencyForm } from "@/components/system-currency-form";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { getAdvancedValues, getCatalogAddress, getCatalogEnabled, getLowStockG } from "@/server/app-settings";
import { countPurchasesOutside, hasFinancialData, resolveSystemCurrency } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.settings") };
}

export default async function SettingsPage() {
  const { t } = await getT();
  const system = resolveSystemCurrency();
  return (
    <>
      <PageHeader eyebrow={t("settings.eyebrow")} title={t("settings.title")} sub={t("settings.sub")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card space-y-4" aria-labelledby="settings-language">
          <h2 id="settings-language" className="text-lg font-semibold tracking-tight">
            {t("settings.language.title")}
          </h2>
          <p className="text-sm leading-relaxed text-muted">{t("settings.language.sub")}</p>
          <div>
            <LanguageSwitcher />
          </div>
        </section>
        <SystemCurrencyForm
          currency={system.currency}
          source={system.source}
          locked={hasFinancialData()}
          outside={countPurchasesOutside(system.currency)}
        />
        <LowStockForm stored={getLowStockG()} />
        <CatalogSettingsForm address={getCatalogAddress()} enabled={getCatalogEnabled()} />
        <AdvancedSettingsForm stored={getAdvancedValues()} />
      </div>
    </>
  );
}
