// The settings page: the language, the system currency, the low-stock limit,
// the catalogue search (its address and its on/off switch) and, collapsed, the advanced block.

import { AdvancedSettingsForm } from "@/components/advanced-settings-form";
import { LabelBaseUrlForm } from "@/components/label-base-url-form";
import { McpSettings } from "@/components/mcp-settings";
import { CatalogSettingsForm } from "@/components/catalog-settings-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LowStockForm } from "@/components/low-stock-form";
import { SystemCurrencyForm } from "@/components/system-currency-form";
import { PageHeader, Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { getAdvancedValues, getCatalogAddress, getCatalogEnabled, getLabelBaseUrl, getLowStockG } from "@/server/app-settings";
import { labelUrlWarnings, lanAddress } from "@/server/label-url";
import { requestOrigin } from "@/server/request-origin";
import { countPurchasesOutside, hasFinancialData, resolveSystemCurrency } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.settings") };
}

export default async function SettingsPage() {
  const { t } = await getT();
  const system = resolveSystemCurrency();
  const origin = await requestOrigin();
  const labelUrl = getLabelBaseUrl();
  return (
    <>
      <PageHeader eyebrow={t("settings.eyebrow")} title={t("settings.title")} sub={t("settings.sub")} />
      {/* grid-cols-1 is minmax(0, 1fr): the single column below lg never grows with a wide card (a table), it keeps the page width */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section size="lg" title={t("settings.language.title")} titleId="settings-language">
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-muted">{t("settings.language.sub")}</p>
            <div>
              <LanguageSwitcher />
            </div>
          </div>
        </Section>
        <SystemCurrencyForm
          currency={system.currency}
          source={system.source}
          locked={hasFinancialData()}
          outside={countPurchasesOutside(system.currency)}
        />
        <LowStockForm stored={getLowStockG()} />
        <CatalogSettingsForm address={getCatalogAddress()} enabled={getCatalogEnabled()} />
        <AdvancedSettingsForm stored={getAdvancedValues()} />
        <LabelBaseUrlForm
          stored={labelUrl}
          viewed={lanAddress() ?? origin}
          warnings={labelUrl === null ? [] : labelUrlWarnings(labelUrl)}
        />
        <McpSettings endpoint={`${origin}/api/mcp`} />
      </div>
    </>
  );
}
