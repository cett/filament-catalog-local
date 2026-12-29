import { desc, inArray } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";

// The reader of the place history (spool_moves). The rows are written by server/stock/spool-location.ts only; this file reads them.
// The paths are the snapshots stored with each row, so a place renamed or removed later keeps its old path in the history.

/** The history rows of the given spools, newest first (by `at`, then by id). An empty list of spools reads nothing. */
export function spoolMovesOf(spoolIds: readonly number[], db: DBX = getDb()) {
  if (spoolIds.length === 0) return [];
  return db
    .select()
    .from(schema.spoolMoves)
    .where(inArray(schema.spoolMoves.spoolId, [...spoolIds]))
    .orderBy(desc(schema.spoolMoves.at), desc(schema.spoolMoves.id))
    .all();
}
