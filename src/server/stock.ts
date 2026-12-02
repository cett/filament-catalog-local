import type { schema } from "@/db/client";
export { addSpool, addSpoolEvent, deleteSpool, nextSpoolCode, spoolEventInput, spoolInput, updateSpool } from "./stock/spools";
export { createPurchase, deletePurchase, listPurchases, purchaseInput, purchaseItemInput } from "./stock/purchases";
export type { PurchaseCreated, PurchaseInput } from "./stock/purchases";

// ---- költségszámítás: ISMERT vs. SZÁMÍTOTT ----------------------------------------------

export interface SpoolCost {
  /** ismert, rögzített egységár (null = nem ismert) */
  unitPrice: number | null;
  shippingPerSpool: number | null;
  discountPerSpool: number | null;
  /** tényleges tekercsenkénti ár, ha számítható */
  effective: number | null;
  /** igaz, ha az effektív ár bármely összetevője számított (arányosított) érték */
  computed: boolean;
  currency: string;
}

export function spoolCost(
  item: Pick<schema.PurchaseItem, "id" | "quantity" | "unitPrice" | "shippingShare" | "discountShare">,
  purchase: Pick<schema.Purchase, "currency" | "shippingTotal" | "discountTotal">,
  allItems: Pick<schema.PurchaseItem, "quantity" | "unitPrice">[],
): SpoolCost {
  let computed = false;
  const totalQty = allItems.reduce((a, i) => a + i.quantity, 0);
  let ship = item.shippingShare;
  if (ship === null && purchase.shippingTotal !== null && totalQty > 0) {
    ship = purchase.shippingTotal / totalQty;
    computed = true;
  }
  let disc = item.discountShare;
  if (disc === null && purchase.discountTotal !== null && item.unitPrice !== null && allItems.every((i) => i.unitPrice !== null)) {
    const value = allItems.reduce((a, i) => a + (i.unitPrice as number) * i.quantity, 0);
    if (value > 0) {
      disc = (purchase.discountTotal * item.unitPrice) / value;
      computed = true;
    }
  }
  const effective = item.unitPrice === null ? null : item.unitPrice + (ship ?? 0) - (disc ?? 0);
  return {
    unitPrice: item.unitPrice,
    shippingPerSpool: ship,
    discountPerSpool: disc,
    effective,
    computed: effective !== null && computed,
    currency: purchase.currency,
  };
}
