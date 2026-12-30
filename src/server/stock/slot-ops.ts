import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { todayIso } from "@/lib/format";
import { locationNameKey } from "@/lib/location-path";
import { audit } from "../audit";
import { createLocation, locationPath } from "../locations";
import { storedT } from "../settings";
import { spoolIdByCode } from "./spool-event-add";
import { newBagPlace } from "./spool-bag-place";
import { openBag } from "./spool-bags";
import { occupiesSlot, setSpoolLocation } from "./spool-location";
import { homeLocationsOf, moveSpools, type SpoolMoveItem } from "./spool-move";
import { eventStateOf } from "./spool-state";
import { addSpoolEvent, eventGoesLast, revertSpoolEvents } from "./spools";

// What the Slots tab does to one slot: load, swap, unload, "used up", and taking the last of these back. Each is one
// transaction on top of the batch move and the event writers. The page a request comes from may be out of date, so every
// operation says which spool it expects in the slot and is refused when that is no longer so.

/**
 * Where an unloaded spool goes into a bag: a new one made under `toLocationId`, an existing one (then `toLocationId` is not used),
 * or an existing empty one, which is refused when it holds a spool or a place.
 */
export type OutBag = { mode: "new" } | { mode: "existing"; bagId: number } | { mode: "empty"; bagId: number };

export interface SlotChange {
  slotId: number;
  /** the spool that leaves the slot, where to, and what it was weighed at; `bag`: it goes into a bag instead of there */
  out?: { code: string; toLocationId: number | null; remainingG?: string | null; bag?: OutBag };
  /** the spool that comes into it; `homeLocationId`: the place it is put on record at first, for one that has none */
  in?: { code: string; homeLocationId?: number | null; markOpened?: boolean };
}

export interface SlotChangeResult {
  /** what `undoSlotChange` takes back */
  token: string;
  /** the spool that came in was sealed and is recorded as opened today */
  opened: boolean;
  /** the place the spool that left is in after the change: its bag when it went into one, null for no place */
  outAt: number | null;
}

// ---- the guards ---------------------------------------------------------------------------------------------------------

const changedSince = () => new AppError("location.error.slotChanged");

const kindOf = (id: number, db: DBX) =>
  db.select({ kind: schema.locations.kind }).from(schema.locations).where(eq(schema.locations.id, id)).get()?.kind;

const spoolsIn = (slotId: number, db: DBX) =>
  db
    .select({ id: schema.spools.id, code: schema.spools.code, status: schema.spools.status })
    .from(schema.spools)
    .where(eq(schema.spools.locationId, slotId))
    .orderBy(asc(schema.spools.id))
    .all();

const spoolRow = (id: number, db: DBX) => db.select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;

/** The sealed or open spool with this code, if it is in the slot. */
function holderByCode(slotId: number, code: string, db: DBX) {
  const found = spoolsIn(slotId, db).find((s) => s.code === code && occupiesSlot(s.status));
  if (!found) throw changedSince();
  return found;
}

/** A spool leaves a slot to a place that is no slot: putting it into another one is that slot's operation. */
function assertNoSlot(id: number | null | undefined, db: DBX): void {
  if (id != null && kindOf(id, db) === "slot") throw changedSince();
}

/** An event dated today. One that would not be the latest recalculates the later ones: that is the spool page's business. */
function recordToday(spoolId: number, event: { type: "status"; newStatus: "empty" } | { type: "measure"; remainingG: string }, db: DBX) {
  const input = { at: todayIso(), remainingG: null, usedG: null, newStatus: null, dryTempC: null, dryHours: null, note: null, ...event };
  if (!eventGoesLast(spoolId, input, db)) throw new AppError("location.error.eventBackdated", { code: spoolRow(spoolId, db).code });
  addSpoolEvent(spoolId, input, db);
}

// ---- the receipt of the last operation ------------------------------------------------------------------------------------
//
// Kept in the server's memory, not sent to the browser: what an undo deletes and writes back is nothing a request can name.
// Only the last operation can be taken back, and the browser only holds its token.

interface Receipt {
  token: string;
  slotId: number;
  /** the spools the operation could touch, as they were */
  before: (typeof schema.spools.$inferSelect)[];
  /** where each of them went back to then */
  homes: Map<number, number | null>;
  /** the events the operation recorded */
  eventIds: number[];
  /** the state right after it: an undo is refused once this differs */
  mark: string;
  /** the bags the operation made: an undo takes back the ones that are empty by then */
  madeBags: number[];
}

let last: Receipt | null = null;

const eventIdsOf = (spoolIds: number[], db: DBX): number[] =>
  db
    .select({ id: schema.spoolEvents.id })
    .from(schema.spoolEvents)
    .where(inArray(schema.spoolEvents.spoolId, spoolIds))
    .orderBy(asc(schema.spoolEvents.id))
    .all()
    .map((e) => e.id);

/** The rows of the spools, their events and history, and who is in the slot. */
function markOf(slotId: number, spoolIds: number[], db: DBX): string {
  return JSON.stringify([
    db.select().from(schema.spools).where(inArray(schema.spools.id, spoolIds)).orderBy(asc(schema.spools.id)).all(),
    eventIdsOf(spoolIds, db),
    db
      .select({ id: schema.spoolMoves.id })
      .from(schema.spoolMoves)
      .where(inArray(schema.spoolMoves.spoolId, spoolIds))
      .orderBy(asc(schema.spoolMoves.id))
      .all(),
    spoolsIn(slotId, db).map((s) => s.id),
  ]);
}

/** Runs `write` in one transaction and keeps what it takes to undo it. */
function recorded(slotId: number, codes: string[], write: (tx: DBX) => void, db: DBX, madeBags: number[] = []): string {
  const receipt = db.transaction((tx): Receipt => {
    if (kindOf(slotId, tx) !== "slot") throw new AppError("location.error.notFound");
    const ids = [...new Set([...codes.map((code) => spoolIdByCode(code, tx)), ...spoolsIn(slotId, tx).map((s) => s.id)])];
    const before = ids.map((id) => spoolRow(id, tx));
    const homes = homeLocationsOf(ids, tx);
    const old = new Set(eventIdsOf(ids, tx));
    write(tx);
    const eventIds = eventIdsOf(ids, tx).filter((id) => !old.has(id));
    return { token: randomUUID(), slotId, before, homes, eventIds, mark: markOf(slotId, ids, tx), madeBags };
  });
  // only now: a refused operation leaves the previous one undoable
  last = receipt;
  return receipt.token;
}

// ---- the operations -------------------------------------------------------------------------------------------------------

/** Where an unloaded spool goes: its place, or the bag it is put into (an existing one, or a new one made under the place). */
function unloadTarget(out: NonNullable<SlotChange["out"]>, madeBags: number[], tx: DBX): number | null {
  if (out.bag?.mode === "existing") {
    if (kindOf(out.bag.bagId, tx) !== "vacbag") throw new AppError("location.error.bagNotBag");
    return out.bag.bagId;
  }
  if (out.bag?.mode === "empty") {
    // an empty bag: no spool and no place under it, so the spool is the only thing that goes into it
    if (kindOf(out.bag.bagId, tx) !== "vacbag") throw new AppError("location.error.bagNotBag");
    const holds = tx.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.locationId, out.bag.bagId)).all();
    const under = tx.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.parentId, out.bag.bagId)).all();
    if (holds.length > 0 || under.length > 0) throw new AppError("location.error.bagNotEmpty");
    return out.bag.bagId;
  }
  if (out.bag?.mode === "new") {
    const bag = newBagPlace(out.toLocationId, undefined, tx);
    madeBags.push(bag);
    return bag;
  }
  return out.toLocationId;
}

/** Load (`in`), unload (`out`) or swap (both) a slot. */
export function changeSlot(change: SlotChange, db: DBX = getDb()): SlotChangeResult {
  const { slotId, out } = change;
  const coming = change.in;
  let opened = false;
  let outAt: number | null = null;
  const madeBags: number[] = [];
  const codes = [out?.code, coming?.code].filter((c): c is string => c !== undefined);
  const token = recorded(
    slotId,
    codes,
    (tx) => {
      const moves: SpoolMoveItem[] = [];
      const leaving = out ? holderByCode(slotId, out.code, tx) : null;
      if (out) {
        assertNoSlot(out.toLocationId, tx);
        moves.push({ spoolCode: out.code, toLocationId: unloadTarget(out, madeBags, tx) });
      }
      let wasSealed = false;
      let comingId: number | null = null;
      if (coming) {
        // somebody else has filled the slot since the page was drawn: loading would push that spool out unasked
        if (spoolsIn(slotId, tx).some((s) => occupiesSlot(s.status) && s.id !== leaving?.id)) throw changedSince();
        comingId = spoolIdByCode(coming.code, tx);
        const row = spoolRow(comingId, tx);
        if (row.locationId !== null && kindOf(row.locationId, tx) === "slot") throw changedSince();
        wasSealed = row.status === "sealed";
        assertNoSlot(coming.homeLocationId, tx);
        if (coming.homeLocationId != null) moves.push({ spoolCode: coming.code, toLocationId: coming.homeLocationId });
        moves.push({ spoolCode: coming.code, toLocationId: slotId });
      }
      if (moves.length === 0) throw changedSince();
      moveSpools({ moves, markOpened: coming?.markOpened }, tx);
      if (leaving && out?.remainingG?.trim()) recordToday(leaving.id, { type: "measure", remainingG: out.remainingG }, tx);
      opened = wasSealed && spoolRow(comingId!, tx).status === "open";
      if (out) outAt = spoolRow(spoolIdByCode(out.code, tx), tx).locationId;
    },
    db,
    madeBags,
  );
  return { token, opened, outAt };
}

/** The spool in the slot ran out. It stays where it is; the slot can be loaded again. */
export function useUpInSlot(slotId: number, code: string, db: DBX = getDb()): { token: string } {
  const token = recorded(
    slotId,
    [code],
    (tx) => recordToday(holderByCode(slotId, code, tx).id, { type: "status", newStatus: "empty" }, tx),
    db,
  );
  return { token };
}

/**
 * Takes back the last operation: its events are removed and its spools moved back (the history keeps both directions). Refused
 * when it is not the last one any more, or when a spool it touched or the slot has changed since.
 */
export function undoSlotChange(token: string, db: DBX = getDb()): void {
  const receipt = last;
  if (!receipt || receipt.token !== token) throw new AppError("location.error.undoChanged");
  db.transaction((tx) => {
    const ids = receipt.before.map((s) => s.id);
    if (markOf(receipt.slotId, ids, tx) !== receipt.mark) throw new AppError("location.error.undoChanged");
    for (const before of receipt.before) {
      const own = tx
        .select({ id: schema.spoolEvents.id })
        .from(schema.spoolEvents)
        .where(and(eq(schema.spoolEvents.spoolId, before.id), inArray(schema.spoolEvents.id, receipt.eventIds)))
        .all()
        .map((e) => e.id);
      if (own.length > 0) revertSpoolEvents(before.id, own, eventStateOf(before), tx);
    }
    // those that came into the slot leave it first, so the history reads in the order it happens there
    const inSlot = new Set(spoolsIn(receipt.slotId, tx).map((s) => s.id));
    const order = [...receipt.before].sort((a, b) => Number(inSlot.has(b.id)) - Number(inSlot.has(a.id)));
    const st = storedT(tx);
    for (const before of order) {
      const now = spoolRow(before.id, tx);
      if (now.locationId === before.locationId && now.location === before.location) continue;
      const move = (target: { locationId: number } | { text: string | null }) =>
        setSpoolLocation(tx, before.id, target, { slotsCheckedByCaller: true, reason: "undo" });
      if (before.locationId === null) move({ text: before.location });
      else {
        // back into a slot: the place it was sent to meanwhile must not stay its home, so it goes by way of the old one
        const home = receipt.homes.get(before.id) ?? null;
        if (kindOf(before.locationId, tx) === "slot" && home !== null && homeLocationsOf([before.id], tx).get(before.id) !== home)
          move({ locationId: home });
        move({ locationId: before.locationId });
      }
      tx.update(schema.spools).set({ updatedAt: new Date().toISOString() }).where(eq(schema.spools.id, before.id)).run();
      const path = (id: number | null) => (id === null ? "-" : locationPath(id, tx));
      audit(
        "spool",
        before.id,
        "move",
        st("audit.spool.move", { code: before.code, from: path(now.locationId), to: path(before.locationId) }),
        tx,
      );
    }
    // a bag the operation made goes with it once it is empty; one that has another spool in it since stays
    for (const bagId of receipt.madeBags) {
      const holds = tx.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.locationId, bagId)).all();
      if (holds.length === 0) openBag(bagId, tx);
    }
  });
  last = null;
}

/** A new slot directly under a printer (a spool holder outside the units), named by `nameOf` with the first free number. */
export function addExternalHolder(printerId: number, nameOf: (n: number) => string, db: DBX = getDb()): { id: number } {
  return db.transaction((tx) => {
    if (kindOf(printerId, tx) !== "printer") throw new AppError("location.error.notFound");
    const taken = new Set(
      tx
        .select({ key: schema.locations.nameKey })
        .from(schema.locations)
        .where(eq(schema.locations.parentId, printerId))
        .all()
        .map((l) => l.key),
    );
    let n = 1;
    while (taken.has(locationNameKey(nameOf(n)))) n++;
    return { id: createLocation({ name: nameOf(n), kind: "slot", parentId: printerId }, tx).id };
  });
}
