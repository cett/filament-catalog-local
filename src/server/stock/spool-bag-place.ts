import { and, eq, isNull } from "drizzle-orm";
import { schema, type DBX } from "@/db/client";
import { locationNameKey } from "@/lib/location-path";
import { createLocation } from "../locations";
import { storedT } from "../settings";

// A bag is a storage place of kind vacbag: the spools in it are one place of the tree. This file only makes the place; the
// spools go in through the batch move (spool-move.ts) and the bag service (spool-bags.ts).

/** The first "Bag N" (in the stored language) that no sibling of `parentId` has yet, numbered from 0001. */
export function defaultBagName(parentId: number | null, db: DBX): string {
  const t = storedT(db);
  for (let n = 1; ; n++) {
    const name = t("location.bag.defaultName", { n: String(n).padStart(4, "0") });
    const taken = db
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(
        and(
          parentId === null ? isNull(schema.locations.parentId) : eq(schema.locations.parentId, parentId),
          eq(schema.locations.nameKey, locationNameKey(name)),
        ),
      )
      .get();
    if (!taken) return name;
  }
}

/** A new bag under `parentId` (null: the top level). Without a name the bag gets the default one. */
export function newBagPlace(parentId: number | null, name: string | undefined, db: DBX): number {
  const label = name?.trim() ? name.trim() : defaultBagName(parentId, db);
  return createLocation({ name: label, kind: "vacbag", parentId }, db).id;
}
