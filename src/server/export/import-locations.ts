import { eq } from "drizzle-orm";
import { schema, type DBX } from "@/db/client";
import type { TFn } from "@/i18n/core";
import { AppError, translateError } from "@/i18n/errors";
import { cleanLocationName, isLocationCode, isLocationKind, locationNameKey } from "@/lib/location-path";
import { dryerNameKey } from "../equipment";
import { createLocation, listLocations } from "../locations";
import type { exportFileSchema } from "./import-schema";

// The storage places of an imported file. A place is matched to a stored one by its code, then by its parent and name; a
// stored place is never changed. A place that breaks a rule is left out and named; the file is not refused for it, and its
// spools keep their place as a text.

type FilePlace = ReturnType<typeof exportFileSchema.parse>["locations"][number];

/** A printer profile by its name; a name no profile has here is none. */
function printerId(name: string | null | undefined, db: DBX) {
  if (!name) return null;
  const T = schema.printerProfiles;
  return db.select({ id: T.id }).from(T).where(eq(T.name, name)).get()?.id ?? null;
}

/** A dryer by its name, compared the way the dryer list compares names. */
function dryerId(name: string | null | undefined, db: DBX) {
  const key = dryerNameKey(name ?? null);
  if (!key) return null;
  const T = schema.dryerProfiles;
  return (
    db
      .select({ id: T.id, name: T.name })
      .from(T)
      .all()
      .find((d) => dryerNameKey(d.name) === key)?.id ?? null
  );
}

/** Brings the places in (parents first, whatever the order of the file) and returns which stored place each file ref is. */
export function importLocations(places: FilePlace[], tx: DBX, errors: string[], t: TFn): Map<number, number> {
  const byRef = new Map<number, number>();
  const childrenOf = new Map<number | null, FilePlace[]>();
  for (const p of places) {
    const parent = p.parent_ref ?? null;
    const list = childrenOf.get(parent);
    if (list) list.push(p);
    else childrenOf.set(parent, [p]);
  }
  // the stored places, by code and by (parent, name): read once, the places created here are added as they come
  const byCode = new Map<string, number>();
  const bySibling = new Map<string, number>();
  const siblingKey = (parentId: number | null, nameKey: string) => `${parentId ?? 0}|${nameKey}`;
  for (const l of listLocations(tx)) {
    byCode.set(l.code, l.id);
    bySibling.set(siblingKey(l.parentId, l.nameKey), l.id);
  }
  const seen = new Set<FilePlace>();
  const queue = [...(childrenOf.get(null) ?? [])];
  // a level is only queued once its parent is in: what a broken or looping parent holds is never reached
  for (const place of queue) {
    if (seen.has(place)) continue;
    seen.add(place);
    const parentRef = place.parent_ref ?? null;
    const parentId = parentRef === null ? null : (byRef.get(parentRef) as number);
    const key = siblingKey(parentId, locationNameKey(cleanLocationName(place.name)));
    let id = (place.code ? byCode.get(place.code) : undefined) ?? bySibling.get(key);
    if (id === undefined) {
      try {
        const created = createLocation(
          {
            name: place.name,
            kind: isLocationKind(place.kind) ? place.kind : "other",
            parentId,
            sortOrder: place.sort_order ?? 0,
            notes: place.notes ?? null,
            printerProfileId: printerId(place.printer, tx),
            dryerProfileId: dryerId(place.dryer, tx),
          },
          tx,
          { code: place.code && isLocationCode(place.code) ? place.code : undefined, log: false },
        );
        id = created.id;
        byCode.set(created.code, id);
        bySibling.set(key, id);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        errors.push(t("import.error.location", { ref: place.ref, message: translateError(e, t)[0] }));
        continue;
      }
    }
    // the first place of a ref keeps it: a second one with the same ref would otherwise carry its children away
    if (byRef.has(place.ref)) continue;
    byRef.set(place.ref, id);
    queue.push(...(childrenOf.get(place.ref) ?? []));
  }
  for (const place of places)
    if (!seen.has(place)) errors.push(t("import.error.location", { ref: place.ref, message: t("import.error.locationParent") }));
  return byRef;
}
