// Shared by the storage-place tests: a fresh database for each test, and short ways to build places and read what was written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { closeDb, getDb, schema } from "@/db/client";
import type { LocationKind } from "@/lib/location-path";
import { createLocation } from "@/server/locations";

const dirs: string[] = [];

/** Points the app at a new, empty database. */
export function freshDb(): void {
  closeDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-locations-"));
  dirs.push(dir);
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
}

export function removeDbs(): void {
  closeDb();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

export const place = (name: string, parentId: number | null = null, kind: LocationKind = "other") =>
  createLocation({ name, parentId, kind }).id;

export const spoolRow = (id: number) => getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;

/** Where a spool is: the link and the text. */
export const whereIs = (id: number) => {
  const s = spoolRow(id);
  return { locationId: s.locationId, location: s.location };
};

export const movesOf = (spoolId: number) =>
  getDb().select().from(schema.spoolMoves).where(eq(schema.spoolMoves.spoolId, spoolId)).orderBy(asc(schema.spoolMoves.id)).all();

export const allMoves = () => getDb().select().from(schema.spoolMoves).orderBy(asc(schema.spoolMoves.id)).all();
