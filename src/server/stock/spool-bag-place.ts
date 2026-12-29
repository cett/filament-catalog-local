import { eq, isNull } from "drizzle-orm";
import { schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { freeBagName } from "../location-convert";
import { createLocation } from "../locations";
import { storedT } from "../settings";

// A bag is a storage place of kind vacbag: the spools in it are one place of the tree. This file only makes the place; the
// spools go in through the batch move (spool-move.ts) and the bag service (spool-bags.ts).

/** The first "Bag N" (in the stored language) that no sibling of `parentId` has yet: the namer of the convert step, on the siblings. */
export function defaultBagName(parentId: number | null, db: DBX): string {
  const siblings = db
    .select({ nameKey: schema.locations.nameKey })
    .from(schema.locations)
    .where(parentId === null ? isNull(schema.locations.parentId) : eq(schema.locations.parentId, parentId))
    .all();
  return freeBagName(new Set(siblings.map((s) => s.nameKey)), storedT(db));
}

/**
 * A new bag under `parentId` (null: the top level). Without a name the bag gets the default one. A bag never goes under a bag,
 * whoever asks: the one check every path that makes a bag goes through.
 */
export function newBagPlace(parentId: number | null, name: string | undefined, db: DBX): number {
  if (parentId !== null) {
    const parent = db.select({ kind: schema.locations.kind }).from(schema.locations).where(eq(schema.locations.id, parentId)).get();
    if (parent?.kind === "vacbag") throw new AppError("location.error.bagInBag");
  }
  const label = name?.trim() ? name.trim() : defaultBagName(parentId, db);
  return createLocation({ name: label, kind: "vacbag", parentId }, db).id;
}
