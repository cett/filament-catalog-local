import { getDb, schema, type DBX } from "@/db/client";
import { currentRequestContext, noteAuditRow } from "./request-context";

/**
 * Writes one audit row. The source (ui, mcp or rest) and the actor come from the request context: a capability call sets it, so
 * a domain function labels its rows without knowing who called it. Outside a capability call the row is `ui` with no actor.
 */
export function audit(entity: string, entityId: number | null, action: string, summary: string, db: DBX = getDb()): void {
  const { source, actor } = currentRequestContext();
  db.insert(schema.auditEvents)
    .values({ entity, entityId, action, summary: summary.slice(0, 500), source, actor })
    .run();
  noteAuditRow();
}
