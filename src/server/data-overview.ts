import path from "node:path";
import { desc } from "drizzle-orm";
import { getDb, resolveDbFile, resolveUploadDir, schema } from "@/db/client";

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

/** The newest audit events, newest first. The Data page shows the last 60. */
export function recentAuditEvents(limit = 60) {
  return getDb().select().from(schema.auditEvents).orderBy(desc(schema.auditEvents.id)).limit(limit).all();
}
