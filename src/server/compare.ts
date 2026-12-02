import { inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";

/**
 * The technical specs and the field provenance of the profiles a comparison shows. The compare page reads these two
 * lists; it does not touch the database layer itself. An empty selection reads nothing.
 */
export function loadCompareDetails(profileIds: number[]) {
  if (profileIds.length === 0) return { specs: [], prov: [] };
  const db = getDb();
  return {
    specs: db.select().from(schema.technicalSpecs).where(inArray(schema.technicalSpecs.profileId, profileIds)).all(),
    prov: db.select().from(schema.fieldProvenance).where(inArray(schema.fieldProvenance.profileId, profileIds)).all(),
  };
}
