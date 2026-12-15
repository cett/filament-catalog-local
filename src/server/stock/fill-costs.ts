import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DBX } from "@/db/client";
import { purchaseItems, spoolEvents, spools } from "@/db/schema";
import { eventCost } from "./cost";

/**
 * Fills the unknown costs (NULL) of the print_use events of the given spools with the price in force now. It runs in the
 * transaction in which a spool gets its price: a purchase is created or edited, a spool is linked to a purchase line or gets
 * its initial weight, a backup is imported. A print recorded before the price was known gets its cost then. It writes only NULL
 * costs: a stored cost is a fact, and it is never overwritten.
 */
export function fillUnknownCosts(tx: DBX, spoolIds: number[]): void {
  if (spoolIds.length === 0) return;
  const unknown = tx
    .select({ id: spoolEvents.id, spoolId: spoolEvents.spoolId, deltaG: spoolEvents.deltaG })
    .from(spoolEvents)
    .where(and(inArray(spoolEvents.spoolId, spoolIds), eq(spoolEvents.type, "print_use"), isNull(spoolEvents.costAmount)))
    .all();
  for (const e of unknown) {
    if (e.deltaG === null) continue;
    const c = eventCost(tx, e.spoolId, -e.deltaG);
    if (c) tx.update(spoolEvents).set({ costAmount: c.amount, costCurrency: c.currency }).where(eq(spoolEvents.id, e.id)).run();
  }
}

/** The spools of one purchase: the ones bought on its lines. */
export function spoolIdsOfPurchase(tx: DBX, purchaseId: number): number[] {
  return tx
    .select({ id: spools.id })
    .from(spools)
    .innerJoin(purchaseItems, eq(spools.purchaseItemId, purchaseItems.id))
    .where(eq(purchaseItems.purchaseId, purchaseId))
    .all()
    .map((r) => r.id);
}
