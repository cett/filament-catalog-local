// The settings page: the language, the system currency, the low-stock limit,
// the catalogue search (its address and its on/off switch) and, collapsed, the advanced block.

import { headers } from "next/headers";
import { AdvancedSettingsForm } from "@/components/advanced-settings-form";
import { McpSettings } from "@/components/mcp-settings";
import { CatalogSettingsForm } from "@/components/catalog-settings-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LowStockForm } from "@/components/low-stock-form";
import { SystemCurrencyForm } from "@/components/system-currency-form";
import { PageHeader, Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { getAdvancedValues, getCatalogAddress, getCatalogEnabled, getLowStockG } from "@/server/app-settings";
import { countPurchasesOutside, hasFinancialData, resolveSystemCurrency } from "@/server/system-currency";

/**
 * The address of the MCP endpoint as this page was reached (for the hint on the card). The Host header is the one the host filter
 * (src/proxy.ts) has already accepted, so it is a name of this machine or one the operator listed; the scheme is the proxy's, or http.
 */
async function endpointUrl(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") === "https" ? "https" : "http";
  return `${proto}://${h.get("host") ?? "127.0.0.1"}/api/mcp`;
}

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
        <McpSettings endpoint={await endpointUrl()} />
      </div>
    </>
  );
}
