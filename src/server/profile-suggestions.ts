import { and, count, eq, isNotNull } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { getDb, schema, type DBX } from "@/db/client";
import { FIELDS } from "@/lib/fields";
import { rankSpellings } from "@/lib/rank-spellings";

/** At most this many suggested values per field. */
export const SUGGESTION_LIMIT = 100;

/** The column of the profile table that has the field's name. */
function columnOf(key: string): SQLiteColumn {
  return (schema.materialProfiles as unknown as Record<string, SQLiteColumn>)[key];
}

/**
 * The values the new and edit forms offer for each flagged text field: what the user's own profiles already hold (demo
 * profiles left out). Values that differ only in case or at the ends are one suggestion, shown in the spelling that occurs
 * most often (a tie goes to the alphabetically first spelling). Most used first, then alphabetically; at most 100 per field.
 * A field nobody uses has an empty list.
 */
export function listProfileSuggestions(db: DBX = getDb()): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const f of FIELDS) {
    if (f.suggest) out[f.key] = valuesOf(f.key, db);
  }
  return out;
}

function valuesOf(key: string, db: DBX): string[] {
  const col = columnOf(key);
  // one row per distinct stored spelling: the grouping is over the values, not over the whole catalog
  const rows = db
    .select({ value: col, n: count() })
    .from(schema.materialProfiles)
    .where(and(eq(schema.materialProfiles.isDemo, false), isNotNull(col)))
    .groupBy(col)
    .all();

  return rankSpellings(rows, SUGGESTION_LIMIT);
}
