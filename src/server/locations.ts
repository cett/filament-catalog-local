import { randomInt } from "node:crypto";
import { and, asc, count, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import {
  cleanLocationName,
  isLocationKind,
  isLocationName,
  joinLocationPath,
  LOCATION_CODE_ALPHABET,
  LOCATION_CODE_LENGTH,
  LOCATION_NAME_MAX,
  LOCATION_PATH_MAX,
  locationNameKey,
  locationPathKeys,
  type LocationKind,
} from "@/lib/location-path";
import { audit } from "./audit";
import { reindexProfile } from "./search";
import { storedT } from "./settings";
import { setSpoolLocation, SLOT_OCCUPYING_STATUSES } from "./stock/spool-location";

// The tree of storage places. Every change is one transaction. The text copy a spool keeps of its place (spools.location) is
// kept right here too: a rename or a move of a place rewrites it for every spool below, through the one spool writer.

export type Location = typeof schema.locations.$inferSelect;

export interface LocationFields {
  name: string;
  kind: LocationKind;
  sortOrder?: number;
  notes?: string | null;
  printerProfileId?: number | null;
  dryerProfileId?: number | null;
}

export interface CreateLocationOptions {
  /** a code to take over (the import): used when no place has it yet */
  code?: string;
  /** false: no audit line of its own (the import logs itself as a whole) */
  log?: boolean;
}

const inTransaction = <T>(db: DBX, write: (tx: DBX) => T): T => ("rollback" in db ? write(db) : db.transaction((tx) => write(tx)));

function requireLocation(id: number, db: DBX): Location {
  const row = db.select().from(schema.locations).where(eq(schema.locations.id, id)).get();
  if (!row) throw new AppError("location.error.notFound");
  return row;
}

export function listLocations(db: DBX = getDb()): Location[] {
  return db.select().from(schema.locations).orderBy(asc(schema.locations.sortOrder), asc(schema.locations.nameKey)).all();
}

/** The places from the root down to `id`, both included. */
function chainOf(id: number, db: DBX): Location[] {
  const chain: Location[] = [];
  const seen = new Set<number>();
  let next: number | null = id;
  // `seen` only ends a loop a hand-edited database could hold: the writers here never make one
  while (next !== null && !seen.has(next)) {
    seen.add(next);
    const row: Location = requireLocation(next, db);
    chain.unshift(row);
    next = row.parentId;
  }
  return chain;
}

/** The path text of a place, outermost level first. */
export function locationPath(id: number, db: DBX = getDb()): string {
  return joinLocationPath(chainOf(id, db).map((l) => l.name));
}

/** The ids of a place and of everything below it. */
export function locationSubtreeIds(id: number, db: DBX = getDb()): number[] {
  const childrenOf = new Map<number, number[]>();
  for (const l of db.select({ id: schema.locations.id, parentId: schema.locations.parentId }).from(schema.locations).all()) {
    if (l.parentId === null) continue;
    const list = childrenOf.get(l.parentId) ?? [];
    list.push(l.id);
    childrenOf.set(l.parentId, list);
  }
  const ids = new Set([id]);
  for (const x of ids) for (const child of childrenOf.get(x) ?? []) ids.add(child);
  return [...ids];
}

/** The ids of a place and of everything below it; null when there is no such place (a filter on it then filters nothing). */
export function placeSubtreeIds(id: number | null, db: DBX = getDb()): Set<number> | null {
  if (id === null || !db.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.id, id)).get()) return null;
  return new Set(locationSubtreeIds(id, db));
}

const sibling = (parentId: number | null, nameKey: string) =>
  and(sql`coalesce(${schema.locations.parentId}, 0) = ${parentId ?? 0}`, eq(schema.locations.nameKey, nameKey));

/** A place with what a list of places shows: its path and how many spools are in it. */
export interface LocationNode extends Location {
  path: string;
  /** the spools linked to the place itself, the empty and the discarded ones too */
  spoolsDirect: number;
  /** the same for the place and everything below it */
  spoolsTotal: number;
}

/**
 * The whole tree, depth first (siblings in the order of `listLocations`), with paths and spool counts. Two queries whatever the
 * size of the tree: `locationPath` and `locationSubtreeIds` called for each place would walk the database once per place.
 */
export function locationTree(db: DBX = getDb()): LocationNode[] {
  const childrenOf = new Map<number | null, Location[]>();
  for (const l of listLocations(db)) childrenOf.set(l.parentId, [...(childrenOf.get(l.parentId) ?? []), l]);
  const counted = db
    .select({ id: schema.spools.locationId, n: count() })
    .from(schema.spools)
    .where(isNotNull(schema.spools.locationId))
    .groupBy(schema.spools.locationId)
    .all();
  const direct = new Map(counted.map((r) => [r.id, r.n]));
  const out: LocationNode[] = [];
  // the walk starts at the roots, so a loop a hand-edited database could hold is not reached and cannot run for ever
  const walk = (parentId: number | null, above: string[]): number => {
    let sum = 0;
    for (const l of childrenOf.get(parentId) ?? []) {
      const names = [...above, l.name];
      const node: LocationNode = { ...l, path: joinLocationPath(names), spoolsDirect: direct.get(l.id) ?? 0, spoolsTotal: 0 };
      out.push(node);
      node.spoolsTotal = node.spoolsDirect + walk(l.id, names);
      sum += node.spoolsTotal;
    }
    return sum;
  };
  walk(null, []);
  return out;
}

/** Refuses an id no place has (`location.error.notFound`): for a write that would otherwise store nothing of it. */
export function assertLocationExists(id: number, db: DBX = getDb()): void {
  requireLocation(id, db);
}

/** A slot is filled from the Slots tab, never by a move: a bulk move that names one is refused. */
export function assertNotSlot(id: number, db: DBX = getDb()): void {
  const place = db.select({ kind: schema.locations.kind }).from(schema.locations).where(eq(schema.locations.id, id)).get();
  if (place?.kind === "slot") throw new AppError("catalog.bulk.error.slotTarget");
}

/** The place a full path names, from the top level down, or null. A part of a path names nothing. */
export function resolveLocationPath(text: string, db: DBX = getDb()): number | null {
  const keys = locationPathKeys(text);
  if (!keys) return null;
  let found: number | null = null;
  for (const key of keys) {
    const row = db.select({ id: schema.locations.id }).from(schema.locations).where(sibling(found, key)).get();
    if (!row) return null;
    found = row.id;
  }
  return found;
}

/**
 * The place a text names, or null: first the text read as a full path, then as the name of exactly one place anywhere in the
 * tree. A name two places have names none.
 */
export function resolveLocationText(text: string, db: DBX = getDb()): number | null {
  if (!locationPathKeys(text)) return null;
  const found = resolveLocationPath(text, db);
  if (found !== null) return found;
  const named = db
    .select({ id: schema.locations.id })
    .from(schema.locations)
    .where(eq(schema.locations.nameKey, locationNameKey(text)))
    .limit(2)
    .all();
  return named.length === 1 ? named[0].id : null;
}

function checkedName(raw: string): { name: string; nameKey: string } {
  const name = cleanLocationName(raw);
  if (!isLocationName(name)) throw new AppError("location.error.name", { max: LOCATION_NAME_MAX });
  return { name, nameKey: locationNameKey(name) };
}

function checkedKind(kind: string): LocationKind {
  if (!isLocationKind(kind)) throw new AppError("location.error.kind");
  return kind;
}

function checkFreeName(parentId: number | null, nameKey: string, self: number | null, db: DBX): void {
  const taken = db
    .select({ id: schema.locations.id })
    .from(schema.locations)
    .where(self === null ? sibling(parentId, nameKey) : and(sibling(parentId, nameKey), ne(schema.locations.id, self)))
    .get();
  if (taken) throw new AppError("location.error.nameTaken");
}

/** A slot holds spools only: nothing goes below it. */
function checkParent(parentId: number | null, db: DBX): void {
  if (parentId !== null && requireLocation(parentId, db).kind === "slot") throw new AppError("location.error.underSlot");
}

/** The equipment a place names must be there (a foreign-key fault would not tell the caller which). */
function checkEquipment(fields: Partial<LocationFields>, db: DBX): void {
  const { printerProfileId, dryerProfileId } = fields;
  const printers = schema.printerProfiles;
  const dryers = schema.dryerProfiles;
  if (printerProfileId != null && !db.select({ id: printers.id }).from(printers).where(eq(printers.id, printerProfileId)).get())
    throw new AppError("location.error.equipmentUnknown");
  if (dryerProfileId != null && !db.select({ id: dryers.id }).from(dryers).where(eq(dryers.id, dryerProfileId)).get())
    throw new AppError("location.error.equipmentUnknown");
}

/**
 * The longest path the subtree of `id` would have if `id` itself stood at `ownPath`. `id` null: a place that is not there yet,
 * with no subtree.
 */
function checkPathLength(ownPath: string, id: number | null, db: DBX): void {
  let longest = ownPath.length;
  if (id !== null) {
    const current = locationPath(id, db).length;
    for (const x of locationSubtreeIds(id, db)) longest = Math.max(longest, ownPath.length + locationPath(x, db).length - current);
  }
  if (longest > LOCATION_PATH_MAX) throw new AppError("location.error.pathTooLong", { max: LOCATION_PATH_MAX });
}

const pathBelow = (parentId: number | null, name: string, db: DBX) =>
  parentId === null ? name : joinLocationPath([locationPath(parentId, db), name]);

function newCode(wanted: string | undefined, db: DBX): string {
  let code = wanted;
  for (;;) {
    code ??= Array.from({ length: LOCATION_CODE_LENGTH }, () => LOCATION_CODE_ALPHABET[randomInt(LOCATION_CODE_ALPHABET.length)]).join("");
    if (!db.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.code, code)).get()) return code;
    code = undefined;
  }
}

export function createLocation(
  input: LocationFields & { parentId?: number | null },
  db: DBX = getDb(),
  opts: CreateLocationOptions = {},
): { id: number; code: string } {
  return inTransaction(db, (tx) => {
    const { name, nameKey } = checkedName(input.name);
    const kind = checkedKind(input.kind);
    const parentId = input.parentId ?? null;
    checkParent(parentId, tx);
    checkEquipment(input, tx);
    checkFreeName(parentId, nameKey, null, tx);
    checkPathLength(pathBelow(parentId, name, tx), null, tx);
    const code = newCode(opts.code, tx);
    const row = tx
      .insert(schema.locations)
      .values({
        parentId,
        name,
        nameKey,
        kind,
        code,
        sortOrder: input.sortOrder ?? 0,
        notes: input.notes?.trim() || null,
        printerProfileId: input.printerProfileId ?? null,
        dryerProfileId: input.dryerProfileId ?? null,
      })
      .returning({ id: schema.locations.id })
      .get();
    if (opts.log !== false)
      audit("location", row.id, "create", storedT(tx)("audit.location.create", { path: locationPath(row.id, tx) }), tx);
    return { id: row.id, code };
  });
}

/** The spools of a subtree, with the place each of them is in. */
function spoolsBelow(id: number, db: DBX) {
  return db
    .select({ id: schema.spools.id, profileId: schema.spools.profileId, locationId: schema.spools.locationId })
    .from(schema.spools)
    .where(inArray(schema.spools.locationId, locationSubtreeIds(id, db)))
    .orderBy(asc(schema.spools.id))
    .all();
}

/**
 * Brings the text copy of every spool of the subtree up to date and indexes their profiles. `moved`: the places were carried
 * somewhere else, so each spool gets a history row; a rename moves nothing.
 */
function rewritePaths(id: number, moved: boolean, db: DBX): number {
  const spools = spoolsBelow(id, db);
  const now = new Date().toISOString();
  for (const s of spools) {
    setSpoolLocation(db, s.id, { locationId: s.locationId as number }, { reason: "container", record: moved, reindex: false });
    db.update(schema.spools).set({ updatedAt: now }).where(eq(schema.spools.id, s.id)).run();
  }
  for (const profileId of new Set(spools.map((s) => s.profileId))) reindexProfile(profileId, db);
  return spools.length;
}

/** Changes the fields given (the parent is `moveLocation`'s). Nothing is written when nothing changes. */
export function updateLocation(id: number, patch: Partial<LocationFields>, db: DBX = getDb()): void {
  inTransaction(db, (tx) => {
    const before = requireLocation(id, tx);
    const next = {
      name: before.name,
      nameKey: before.nameKey,
      kind: before.kind,
      sortOrder: patch.sortOrder ?? before.sortOrder,
      notes: patch.notes === undefined ? before.notes : patch.notes?.trim() || null,
      printerProfileId: patch.printerProfileId === undefined ? before.printerProfileId : patch.printerProfileId,
      dryerProfileId: patch.dryerProfileId === undefined ? before.dryerProfileId : patch.dryerProfileId,
    };
    if (patch.name !== undefined) Object.assign(next, checkedName(patch.name));
    if (patch.kind !== undefined) next.kind = checkedKind(patch.kind);
    if ((Object.keys(next) as (keyof typeof next)[]).every((k) => next[k] === before[k])) return;

    const renamed = next.name !== before.name;
    if (renamed) {
      checkFreeName(before.parentId, next.nameKey, id, tx);
      checkPathLength(pathBelow(before.parentId, next.name, tx), id, tx);
    }
    if (next.kind === "slot" && before.kind !== "slot") {
      if (locationSubtreeIds(id, tx).length > 1) throw new AppError("location.error.slotHasChildren");
      const held = tx
        .select({ id: schema.spools.id })
        .from(schema.spools)
        .where(and(eq(schema.spools.locationId, id), inArray(schema.spools.status, [...SLOT_OCCUPYING_STATUSES])))
        .limit(2)
        .all();
      if (held.length > 1) throw new AppError("location.error.slotCrowded");
    }
    checkEquipment(patch, tx);
    tx.update(schema.locations)
      .set({ ...next, updatedAt: new Date().toISOString() })
      .where(eq(schema.locations.id, id))
      .run();
    if (renamed) rewritePaths(id, false, tx);
    audit("location", id, "update", storedT(tx)("audit.location.update", { path: locationPath(id, tx) }), tx);
  });
}

/** Puts a place, with everything in it, below another one (null = to the root). */
export function moveLocation(id: number, parentId: number | null, db: DBX = getDb()): { movedSpools: number } {
  return inTransaction(db, (tx) => {
    const before = requireLocation(id, tx);
    if (parentId === before.parentId) return { movedSpools: 0 };
    checkParent(parentId, tx);
    if (parentId !== null && locationSubtreeIds(id, tx).includes(parentId)) throw new AppError("location.error.cycle");
    checkFreeName(parentId, before.nameKey, id, tx);
    checkPathLength(pathBelow(parentId, before.name, tx), id, tx);
    const from = locationPath(id, tx);
    tx.update(schema.locations).set({ parentId, updatedAt: new Date().toISOString() }).where(eq(schema.locations.id, id)).run();
    const movedSpools = rewritePaths(id, true, tx);
    audit("location", id, "move", storedT(tx)("audit.location.move", { from, to: locationPath(id, tx) }), tx);
    return { movedSpools };
  });
}

/** Removes an empty place: one with no place and no spool in it. */
export function deleteLocation(id: number, db: DBX = getDb()): void {
  inTransaction(db, (tx) => {
    requireLocation(id, tx);
    const child = tx.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.parentId, id)).get();
    const spool = tx.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.locationId, id)).get();
    if (child || spool) throw new AppError("location.error.notEmpty");
    const path = locationPath(id, tx);
    tx.delete(schema.locations).where(eq(schema.locations.id, id)).run();
    audit("location", id, "delete", storedT(tx)("audit.location.delete", { path }), tx);
  });
}
