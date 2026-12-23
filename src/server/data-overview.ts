import path from "node:path";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { getDb, resolveDbFile, resolveUploadDir, schema } from "@/db/client";
import type { AuditSource } from "./request-context";

/**
 * Where the data lives, for the Data page: the folder of the database file, the upload directory, and whether the
 * uploads sit OUTSIDE the data folder (then they are not in a copy of that folder and the page names them separately).
 */
export function dataLocations() {
  const dataDir = path.dirname(resolveDbFile());
  const uploadDir = resolveUploadDir();
  const rel = path.relative(dataDir, uploadDir);
  const uploadsOutside = rel.startsWith("..") || path.isAbsolute(rel);
  return { dataDir, uploadDir, uploadsOutside };
}

/** The audit sources the Data page can filter by, in the order of its filter. */
export const AUDIT_SOURCES: readonly AuditSource[] = ["ui", "mcp", "rest"];

/** The value of the `source` query parameter as a source; anything else (missing, unknown, repeated) is no filter. */
export function parseAuditSource(raw: unknown): AuditSource | null {
  return typeof raw === "string" ? (AUDIT_SOURCES.find((s) => s === raw) ?? null) : null;
}

export interface AuditFilter {
  /** only the rows written from this surface; absent: all */
  source?: AuditSource | null;
  /** only the rows of this actor (the name of an agent's token); absent: all */
  actor?: string | null;
}

/** The one filter the list AND the count use, so a page of the list and its total can never disagree. */
function auditWhere(f: AuditFilter): SQL | undefined {
  const parts: SQL[] = [];
  if (f.source) parts.push(eq(schema.auditEvents.source, f.source));
  if (f.actor) parts.push(eq(schema.auditEvents.actor, f.actor));
  return parts.length ? and(...parts) : undefined;
}

/** One page of the audit events, newest first. */
export function listAuditEvents({ limit, offset, ...filter }: { limit: number; offset: number } & AuditFilter) {
  return getDb()
    .select()
    .from(schema.auditEvents)
    .where(auditWhere(filter))
    .orderBy(desc(schema.auditEvents.id))
    .limit(limit)
    .offset(offset)
    .all();
}

export function countAuditEvents(filter: AuditFilter = {}): number {
  return getDb().select({ n: count() }).from(schema.auditEvents).where(auditWhere(filter)).get()?.n ?? 0;
}
