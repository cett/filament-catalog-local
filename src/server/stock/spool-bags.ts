import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { assertLocationExists, deleteLocation, locationPath } from "../locations";
import { spoolIdByCode } from "./spool-event-add";
import { defaultBagName, newBagPlace } from "./spool-bag-place";
import { occupiesSlot } from "./spool-location";
import { homeLocationsOf, moveSpools } from "./spool-move";

// Bags (vacuum bags): a bag is a storage place of kind vacbag. Making one puts the given spools into it; opening one moves its
// spools out and removes the place. Both are one transaction, and both write through the batch move, so the history rows, the
// audit lines and the search index are the same as for any other move.

const inTransaction = <T>(db: DBX, write: (tx: DBX) => T): T => ("rollback" in db ? write(db) : db.transaction((tx) => write(tx)));

interface SpoolAt {
  id: number;
  code: string;
  status: string;
  locationId: number | null;
}

function spoolAt(code: string, db: DBX): SpoolAt {
  const id = spoolIdByCode(code, db);
  return db
    .select({
      id: schema.spools.id,
      code: schema.spools.code,
      status: schema.spools.status,
      locationId: schema.spools.locationId,
    })
    .from(schema.spools)
    .where(eq(schema.spools.id, id))
    .get()!;
}

/** The place a bag stands in when `locationId` is a bag, else `locationId` itself: a new bag never goes under a bag. */
function outsideBag(locationId: number | null, db: DBX): number | null {
  if (locationId === null) return null;
  const place = db
    .select({ kind: schema.locations.kind, parentId: schema.locations.parentId })
    .from(schema.locations)
    .where(eq(schema.locations.id, locationId))
    .get();
  return place?.kind === "vacbag" ? place.parentId : locationId;
}

/**
 * The place a new bag goes into when the caller names none: the place of the first spool. A spool in a slot is judged by its
 * home place, a spool in a bag by that bag's parent. No place at all: the top level.
 */
function placeOf(spool: Pick<SpoolAt, "id" | "locationId">, db: DBX): number | null {
  if (spool.locationId === null) return null;
  const place = db
    .select({ kind: schema.locations.kind, parentId: schema.locations.parentId })
    .from(schema.locations)
    .where(eq(schema.locations.id, spool.locationId))
    .get();
  if (!place) return null;
  if (place.kind === "slot") return outsideBag(homeLocationsOf([spool.id], db).get(spool.id) ?? null, db);
  if (place.kind === "vacbag") return place.parentId;
  return spool.locationId;
}

/**
 * The parent a new bag of each spool would get when no parent is named (the place the domain picks: the spool's own place, a
 * slot's home, a bag's parent), read once for a page. null: the top level. A spool id that is not known is left out.
 */
export function bagParentsOf(spoolIds: readonly number[], db: DBX = getDb()): Map<number, number | null> {
  const out = new Map<number, number | null>();
  if (spoolIds.length === 0) return out;
  const rows = db
    .select({ id: schema.spools.id, locationId: schema.spools.locationId })
    .from(schema.spools)
    .where(inArray(schema.spools.id, [...spoolIds]))
    .all();
  for (const r of rows) out.set(r.id, placeOf(r, db));
  return out;
}

/** The default name of a new bag under each of the given parents (null: the top level), read once for a page. */
export function bagNamesOf(parentIds: readonly (number | null)[], db: DBX = getDb()): Map<number | null, string> {
  return new Map(parentIds.map((id) => [id, defaultBagName(id, db)] as const));
}

export interface CreateBagInput {
  /** 1 to 50 different spool codes, each sealed or open */
  spoolCodes: string[];
  /** left out: the default name of the parent's next free bag */
  name?: string;
  /** undefined: where the first spool is (see placeOf); null: the top level */
  parentId?: number | null;
}

/**
 * Makes a bag and puts the spools into it. Refused as a whole when a spool is named twice or is empty or discarded. The 1 to 50
 * count is the capability's to check (an empty list would make an empty bag, which the caller must not ask for).
 */
export function createBag(input: CreateBagInput, db: DBX = getDb()): { locationId: number; spoolIds: number[] } {
  return inTransaction(db, (tx) => {
    const seen = new Set<string>();
    const spools = input.spoolCodes.map((code) => {
      if (seen.has(code)) throw new AppError("location.error.bagSpoolTwice", { code });
      seen.add(code);
      const spool = spoolAt(code, tx);
      if (!occupiesSlot(spool.status)) throw new AppError("location.error.bagSpoolState", { code: spool.code });
      return spool;
    });
    const parentId = input.parentId !== undefined ? input.parentId : placeOf(spools[0]!, tx);
    if (parentId !== null) assertLocationExists(parentId, tx);
    const locationId = newBagPlace(parentId, input.name, tx);
    moveSpools({ moves: spools.map((s) => ({ spoolCode: s.code, toLocationId: locationId })) }, tx);
    return { locationId, spoolIds: spools.map((s) => s.id) };
  });
}

/**
 * Opens a bag: its spools go to the bag's parent (to no place, at the top level) and the bag is removed with its place code.
 * Refused when the place is not a bag, or when places are still in it (they would be lost with it).
 */
export function openBag(locationId: number, db: DBX = getDb()): { spoolIds: number[] } {
  return inTransaction(db, (tx) => {
    const bag = tx
      .select({ id: schema.locations.id, kind: schema.locations.kind, parentId: schema.locations.parentId })
      .from(schema.locations)
      .where(eq(schema.locations.id, locationId))
      .get();
    if (!bag) throw new AppError("location.error.notFound");
    if (bag.kind !== "vacbag") throw new AppError("location.error.bagNotBag");
    const child = tx.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.parentId, locationId)).get();
    if (child) throw new AppError("location.error.bagHasChildren");
    const inside = tx
      .select({ id: schema.spools.id, code: schema.spools.code })
      .from(schema.spools)
      .where(eq(schema.spools.locationId, locationId))
      .orderBy(asc(schema.spools.code))
      .all();
    if (inside.length > 0) moveSpools({ moves: inside.map((s) => ({ spoolCode: s.code, toLocationId: bag.parentId })) }, tx);
    deleteLocation(locationId, tx);
    return { spoolIds: inside.map((s) => s.id) };
  });
}

/**
 * Puts ticked spools (by code) into an existing bag, as one batch: only a sealed or open spool goes in, and the place must be a bag.
 * The catalog's bulk form uses it; the same batch writer as any move, so the history and the audit lines are the same.
 */
export function moveIntoBag(spoolCodes: string[], bagId: number, db: DBX = getDb()): void {
  const bag = db.select({ kind: schema.locations.kind }).from(schema.locations).where(eq(schema.locations.id, bagId)).get();
  if (!bag || bag.kind !== "vacbag") throw new AppError("catalog.bulk.error.notBag");
  const statuses = db.select({ status: schema.spools.status }).from(schema.spools).where(inArray(schema.spools.code, spoolCodes)).all();
  if (statuses.length !== spoolCodes.length || statuses.some((s) => s.status !== "sealed" && s.status !== "open"))
    throw new AppError("catalog.bulk.error.notBagged");
  moveSpools({ moves: spoolCodes.map((spoolCode) => ({ spoolCode, toLocationId: bagId })) }, db);
}

/** Opens several bags in one transaction: all of them or none. Returns how many bags were opened. */
export function openBags(locationIds: number[], db: DBX = getDb()): number {
  inTransaction(db, (tx) => {
    for (const id of locationIds) openBag(id, tx);
  });
  return locationIds.length;
}

/** The bag a spool is in, as its card shows it. */
export interface BagOf {
  bagId: number;
  /** the bag's own name (its last level of the path) */
  name: string;
  /** the place the bag's spools go to when they are taken out; null: the top level */
  parentId: number | null;
  /** the time the spool was carried into this bag: the latest row that did it, a container row (the bag's own place moved) does not count */
  since: string | null;
  /** the whole days from `since` to `now` (null without a `since`) */
  days: number | null;
  /** the codes of the other spools of the bag */
  mates: string[];
}

/** The bag of each of the given spools (only those in a bag have an entry). Reads only. */
export function bagsOfSpools(spoolIds: readonly number[], db: DBX = getDb(), now: Date = new Date()): Map<number, BagOf> {
  const out = new Map<number, BagOf>();
  if (spoolIds.length === 0) return out;
  const rows = db
    .select({ id: schema.spools.id, code: schema.spools.code, locationId: schema.spools.locationId })
    .from(schema.spools)
    .where(inArray(schema.spools.id, [...spoolIds]))
    .all();
  const bagIds = [...new Set(rows.map((r) => r.locationId).filter((x): x is number => x !== null))];
  if (bagIds.length === 0) return out;
  const bags = new Map(
    db
      .select()
      .from(schema.locations)
      .where(inArray(schema.locations.id, bagIds))
      .all()
      .filter((l) => l.kind === "vacbag")
      .map((l) => [l.id, l]),
  );
  const mates = new Map<number, string[]>();
  for (const r of db
    .select({ id: schema.spools.id, code: schema.spools.code, locationId: schema.spools.locationId })
    .from(schema.spools)
    .where(inArray(schema.spools.locationId, [...bags.keys()]))
    .all())
    mates.set(r.locationId!, [...(mates.get(r.locationId!) ?? []), r.code]);
  for (const r of rows) {
    const bag = r.locationId === null ? undefined : bags.get(r.locationId);
    if (!bag) continue;
    const carried = db
      .select({ at: schema.spoolMoves.at, reason: schema.spoolMoves.reason, toLocationId: schema.spoolMoves.toLocationId })
      .from(schema.spoolMoves)
      .where(eq(schema.spoolMoves.spoolId, r.id))
      .orderBy(desc(schema.spoolMoves.id))
      .all()
      .find((m) => m.toLocationId === bag.id && m.reason !== "container");
    out.set(r.id, {
      bagId: bag.id,
      name: bag.name,
      parentId: bag.parentId,
      since: carried?.at ?? null,
      days: carried ? Math.floor((now.getTime() - Date.parse(carried.at)) / 86_400_000) : null,
      mates: (mates.get(bag.id) ?? []).filter((code) => code !== r.code).sort(),
    });
  }
  return out;
}

/** What opening a bag would do, for the `confirm_required` answer. Only reads; never throws. */
export function bagOpenText(locationId: number, db: DBX = getDb()): string {
  try {
    const bag = db
      .select({ parentId: schema.locations.parentId, kind: schema.locations.kind })
      .from(schema.locations)
      .where(eq(schema.locations.id, locationId))
      .get();
    // the same check the opening itself makes: a place that is not a bag is refused, so the text promises no removal for it
    if (bag?.kind !== "vacbag") return "This place is not a bag: opening it is refused and nothing is removed.";
    const count = db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.locationId, locationId)).all().length;
    const target = bag.parentId == null ? "no place" : `"${locationPath(bag.parentId, db)}"`;
    return `Bag "${locationPath(locationId, db)}" is removed with its place code. ${count} ${count === 1 ? "spool" : "spools"} go to ${target}.`;
  } catch {
    // by design: a reader that fails must not break the confirmation gate; the general text still asks for confirm, and says the
    // refusal too, so no text promises a removal that the opening would not make
    return "Opening a bag removes it and moves its spools out. A place that is not a bag is refused, and nothing is removed.";
  }
}
