import { loadProfileOptions } from "@/app/purchases/profile-options";
import { PurchaseForm } from "@/components/purchase-form";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { pickerPlaces } from "@/server/location-view";
import { lastUsedLocationId, listPurchaseSuggestions } from "@/server/stock";
import { getSystemCurrency } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("purchases.new.title") };
}

export default async function NewPurchasePage() {
  const { t, locale } = await getT();
  const profiles = loadProfileOptions(locale);
  return (
    <>
      <PageHeader eyebrow={t("common.manualEntry")} title={t("purchases.new.title")} sub={t("purchases.new.sub")} />
      <PurchaseForm
        profiles={profiles}
        today={todayIso()}
        systemCurrency={getSystemCurrency()}
        suggestions={listPurchaseSuggestions()}
        places={pickerPlaces()}
        lastUsedPlaceId={lastUsedLocationId()}
      />
    </>
  );
}
