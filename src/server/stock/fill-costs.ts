import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DBX } from "@/db/client";
import * as S from "@/db/schema";
import { eventCost } from "./cost";

/**
 * Fills the unknown costs (NULL) of the print_use events of the given spools with the price in force now. It runs in the
 * transaction in which a spool gets its price: a purchase is created or edited, a spool is linked to a purchase line or gets
 * its initial weight, a backup is imported. A print recorded before the price was known gets its cost then. It writes only NULL
 * costs, and only the two cost columns: a stored cost is a fact, and it is never overwritten.
 */
export function fillUnknownCosts(tx: DBX, spoolIds: number[]): void {
  if (spoolIds.length === 0) return;
  const unknown = tx
    .select({ id: S.spoolEvents.id, spoolId: S.spoolEvents.spoolId, deltaG: S.spoolEvents.deltaG })
    .from(S.spoolEvents)
    .where(and(inArray(S.spoolEvents.spoolId, spoolIds), eq(S.spoolEvents.type, "print_use"), isNull(S.spoolEvents.costAmount)))
    .all();
  for (const e of unknown) {
    if (e.deltaG === null) continue;
    const c = eventCost(tx, e.spoolId, -e.deltaG);
    if (c) tx.update(S.spoolEvents).set({ costAmount: c.amount, costCurrency: c.currency }).where(eq(S.spoolEvents.id, e.id)).run();
  }
}

/** The spools of one purchase: the ones bought on its lines. */
export function spoolIdsOfPurchase(tx: DBX, purchaseId: number): number[] {
  return tx
    .select({ id: S.spools.id })
    .from(S.spools)
    .innerJoin(S.purchaseItems, eq(S.spools.purchaseItemId, S.purchaseItems.id))
    .where(eq(S.purchaseItems.purchaseId, purchaseId))
    .all()
    .map((r) => r.id);
}
