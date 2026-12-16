import { and, eq, isNull } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { eventCost } from "@/server/stock/cost";
import * as schema from "./schema";

/** The settings key that records the one run of the backfill (its value holds the counts of that run). */
export const PRINT_COST_BACKFILL_KEY = "print_cost_backfill_done";

/**
 * Once per database: gives every print_use event that was recorded before the stored cost existed the cost of the price in force
 * now, which is what the print list showed until then. Idempotent: the settings key records a run that had rows to fill, and a later
 * open reads the key and writes nothing. The record holds only the counts (rows, filled, unknown), so a dump of the settings table
 * stays the same from run to run. Runs after the migrations, in one transaction.
 */
export function backfillPrintCosts(db: BetterSQLite3Database<typeof schema>): void {
  if (db.select().from(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).get()) return;
  db.transaction((tx) => {
    const rows = tx
      .select({ id: schema.spoolEvents.id, spoolId: schema.spoolEvents.spoolId, deltaG: schema.spoolEvents.deltaG })
      .from(schema.spoolEvents)
      .where(and(eq(schema.spoolEvents.type, "print_use"), isNull(schema.spoolEvents.costAmount)))
      .all();
    // a database with no print_use row to fill keeps no record: nothing was done, and an empty database stays empty
    if (rows.length === 0) return;
    let filled = 0;
    for (const e of rows) {
      if (e.deltaG === null) continue;
      const c = eventCost(tx, e.spoolId, -e.deltaG);
      if (!c) continue;
      tx.update(schema.spoolEvents).set({ costAmount: c.amount, costCurrency: c.currency }).where(eq(schema.spoolEvents.id, e.id)).run();
      filled++;
    }
    const counts = { rows: rows.length, filled, unknown: rows.length - filled };
    tx.insert(schema.settings)
      .values({ key: PRINT_COST_BACKFILL_KEY, value: JSON.stringify(counts) })
      .run();
  });
}
