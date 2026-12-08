import { getSqlite } from "@/db/client";

// The two operations the API routes need on the raw connection, so no route imports the database layer itself.

/** Throws when the database does not answer. Used by GET /api/health. */
export function pingDatabase(): void {
  getSqlite().prepare("SELECT 1").get();
}

/** A consistent copy of the live database in `dest` (SQLite's online backup, safe while the app runs). */
export function backupDatabaseTo(dest: string): Promise<unknown> {
  return getSqlite().backup(dest);
}
