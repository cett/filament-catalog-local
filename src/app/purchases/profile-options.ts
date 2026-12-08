import type { ProfileOption } from "@/components/purchase-form";
import type { Locale } from "@/i18n/core";
import { norm } from "@/lib/normalize";
import { loadCatalog } from "@/server/catalog";

/** The filament choices of the purchase form (new and edit): label, search text and net weight, sorted by label. */
export function loadProfileOptions(locale: Locale): ProfileOption[] {
  return loadCatalog()
    .map(({ profile: p }) => ({
      id: p.id,
      label: [p.manufacturer, p.productName, p.colorName, p.netWeightG ? `${p.netWeightG} g` : null, p.sku ? `[${p.sku}]` : null]
        .filter(Boolean)
        .join(" · "),
      search: norm([p.manufacturer, p.brand, p.productName, p.colorName, p.sku, p.materialFamily, p.materialNameRaw].join(" ")),
      netWeightG: p.netWeightG,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}
