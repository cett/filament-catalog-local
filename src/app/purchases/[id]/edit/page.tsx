import { notFound } from "next/navigation";
import { loadProfileOptions } from "@/app/purchases/profile-options";
import { PurchaseForm, type PurchaseEditInit } from "@/components/purchase-form";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { pickerPlaces } from "@/server/location-view";
import { listPurchaseSuggestions, loadPurchaseEdit } from "@/server/stock";
import { getSystemCurrency } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("purchases.edit.title") };
}

const text = (v: string | number | null): string => (v === null ? "" : String(v));

export default async function EditPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { t, locale } = await getT();
  const view = /^\d+$/.test(id) ? loadPurchaseEdit(Number(id)) : null;
  if (!view) notFound();
  const { purchase: p } = view;
  const edit: PurchaseEditInit = {
    id: p.id,
    header: {
      purchasedAt: text(p.purchasedAt),
      seller: text(p.seller),
      sellerUrl: text(p.sellerUrl),
      orderReference: text(p.orderReference),
      currency: p.currency,
      shippingTotal: text(p.shippingTotal),
      discountTotal: text(p.discountTotal),
      orderTotal: text(p.orderTotal),
      notes: text(p.notes),
    },
    items: view.items.map((i) => ({
      id: i.row.id,
      profileId: String(i.row.profileId),
      variant: text(i.row.variant),
      quantity: String(i.row.quantity),
      unitPrice: text(i.row.unitPrice),
      shippingShare: text(i.row.shippingShare),
      discountShare: text(i.row.discountShare),
      touchedCodes: i.touchedCodes,
      minQuantity: i.minQuantity,
    })),
  };
  return (
    <>
      <PageHeader eyebrow={t("purchases.eyebrow")} title={t("purchases.edit.title")} sub={t("purchases.edit.sub")} />
      <PurchaseForm
        profiles={loadProfileOptions(locale)}
        today={todayIso()}
        edit={edit}
        systemCurrency={getSystemCurrency()}
        suggestions={listPurchaseSuggestions()}
        places={pickerPlaces()}
      />
    </>
  );
}
