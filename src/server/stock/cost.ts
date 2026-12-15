import { eq } from "drizzle-orm";
import type { DBX } from "@/db/client";
import { purchaseItems, purchases, spools, type Purchase, type PurchaseItem } from "@/db/schema";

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
  item: Pick<PurchaseItem, "id" | "quantity" | "unitPrice" | "shippingShare" | "discountShare">,
  purchase: Pick<Purchase, "currency" | "shippingTotal" | "discountTotal">,
  allItems: Pick<PurchaseItem, "quantity" | "unitPrice">[],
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

/**
 * The material cost of `usedG` grams taken from one spool at the spool's price NOW: spoolCost's effective price per spool times
 * the grams over the spool's initial weight. Null when any part is unknown: no spool, no purchase line, no price, or no initial
 * weight. The one rule of the stored print cost (a print_use event records it when it is written) and of the print list's sums.
 */
export function eventCost(db: DBX, spoolId: number, usedG: number): { amount: number; currency: string } | null {
  const s = db
    .select({ initialWeightG: spools.initialWeightG, purchaseItemId: spools.purchaseItemId })
    .from(spools)
    .where(eq(spools.id, spoolId))
    .get();
  if (!s || s.purchaseItemId == null || s.initialWeightG == null || s.initialWeightG <= 0) return null;
  const item = db.select().from(purchaseItems).where(eq(purchaseItems.id, s.purchaseItemId)).get();
  if (!item) return null;
  const purchase = db.select().from(purchases).where(eq(purchases.id, item.purchaseId)).get();
  if (!purchase) return null;
  const siblings = db
    .select({ quantity: purchaseItems.quantity, unitPrice: purchaseItems.unitPrice })
    .from(purchaseItems)
    .where(eq(purchaseItems.purchaseId, item.purchaseId))
    .all();
  const c = spoolCost(item, purchase, siblings.length > 0 ? siblings : [item]);
  if (c.effective === null) return null;
  return { amount: c.effective * (usedG / s.initialWeightG), currency: c.currency };
}

/**
 * The two stored cost columns of a print_use event, written together or not at all: the amount and the currency of
 * eventCost, or both null when the cost is unknown. Every writer of a print_use event takes its columns from here.
 */
export function storedEventCost(db: DBX, spoolId: number, usedG: number): { costAmount: number | null; costCurrency: string | null } {
  const c = eventCost(db, spoolId, usedG);
  return c ? { costAmount: c.amount, costCurrency: c.currency } : { costAmount: null, costCurrency: null };
}
