import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { todayIso } from "@/lib/format";
import { audit } from "../audit";
import { assertLocationExists, locationPath } from "../locations";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { spoolIdByCode } from "./spool-event-add";
import { newBagPlace } from "./spool-bag-place";
import { occupiesSlot, setSpoolLocation, type MoveReason } from "./spool-location";
import { addSpoolEvent, eventGoesLast } from "./spools";

// Moving several spools at once: loading a slot, swapping and unloading are all one batch. The slots are judged on the state the
// whole batch leaves behind, so two slots can trade their spools, and a batch is written entirely or not at all.

export interface SpoolMoveItem {
  spoolCode: string;
  /** null = no place; with `newBag`, the place the new bag goes into (null: the top level) */
  toLocationId: number | null;
  /** true: the spool goes into a new bag of its own, made under `toLocationId` (only a sealed or open spool) */
  newBag?: boolean;
}

export interface SpoolMoveInput {
  /** applied in this order; a spool may come twice (to the place it should return to later, then into the slot) */
  moves: SpoolMoveItem[];
  /** a sealed spool that comes into a slot is recorded as opened today; default true */
  markOpened?: boolean;
}

export interface SpoolMoveResult {
  /** the spools the batch names, in the order it first names them */
  spoolIds: number[];
  /** the spools it did not name and pushed out of a slot: sent home, or (an empty or discarded one) left without a place */
  displacedIds: number[];
}

/**
 * Where each of the spools goes back to: the place of its latest history row that is not a slot. The rows of a carried
 * container are skipped, and so is "no place" (that is nowhere to return to). A row whose place is gone, or that holds a text
 * outside the tree, ends the search with null: an older place is not where the spool last came from.
 */
export function homeLocationsOf(spoolIds: readonly number[], db: DBX = getDb()): Map<number, number | null> {
  const homes = new Map<number, number | null>(spoolIds.map((id) => [id, null]));
  if (spoolIds.length === 0) return homes;
  const rows = db
    .select({
      spoolId: schema.spoolMoves.spoolId,
      toId: schema.spoolMoves.toLocationId,
      toPath: schema.spoolMoves.toPath,
      kind: schema.locations.kind,
    })
    .from(schema.spoolMoves)
    .leftJoin(schema.locations, eq(schema.locations.id, schema.spoolMoves.toLocationId))
    .where(and(inArray(schema.spoolMoves.spoolId, [...spoolIds]), ne(schema.spoolMoves.reason, "container")))
    // by id, the order of writing: two moves of one batch can carry the same clock reading
    .orderBy(desc(schema.spoolMoves.id))
    .all();
  const settled = new Set<number>();
  for (const row of rows) {
    if (settled.has(row.spoolId) || row.kind === "slot" || (row.toId === null && row.toPath === null)) continue;
    settled.add(row.spoolId);
    homes.set(row.spoolId, row.toId);
  }
  return homes;
}

const spoolFacts = (id: number, db: DBX) =>
  db
    .select({
      id: schema.spools.id,
      code: schema.spools.code,
      status: schema.spools.status,
      locationId: schema.spools.locationId,
      profileId: schema.spools.profileId,
    })
    .from(schema.spools)
    .where(eq(schema.spools.id, id))
    .get()!;

type SpoolFacts = ReturnType<typeof spoolFacts>;

/** What the batch does besides the moves it names, worked out before anything is written. */
interface BatchPlan {
  /** the named spools as they are now, in the order the batch first names them */
  named: Map<number, SpoolFacts>;
  steps: { spoolId: number; toLocationId: number | null; reason: MoveReason }[];
  /** the unnamed spools to push out: `to` null for an empty or a discarded one */
  displaced: { spool: SpoolFacts; to: number | null }[];
  /** the named spools that end in a slot they were not in */
  arrivals: number[];
}

function planBatch(moves: readonly SpoolMoveItem[], db: DBX): BatchPlan {
  const slots = new Set(
    db
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(eq(schema.locations.kind, "slot"))
      .all()
      .map((l) => l.id),
  );
  const named = new Map<number, SpoolFacts>();
  const at = new Map<number, number | null>();
  const resolved = moves.map((move) => {
    const spoolId = spoolIdByCode(move.spoolCode, db);
    if (move.toLocationId !== null) assertLocationExists(move.toLocationId, db);
    const spool = named.get(spoolId) ?? spoolFacts(spoolId, db);
    named.set(spoolId, spool);
    const from = at.has(spoolId) ? at.get(spoolId)! : spool.locationId;
    const to = move.toLocationId;
    if (to !== null && to !== from && slots.has(to) && !occupiesSlot(spool.status))
      throw new AppError("location.error.slotTakesNoEmpty", { code: spool.code });
    at.set(spoolId, to);
    return { spoolId, from, to };
  });

  const arrivals = [...named.values()].filter((s) => {
    const to = at.get(s.id)!;
    return to !== null && to !== s.locationId && slots.has(to);
  });
  const departures = [...named.values()].filter((s) => at.get(s.id) !== s.locationId && s.locationId !== null && slots.has(s.locationId));

  const displaced: BatchPlan["displaced"] = [];
  const receiving = new Set(arrivals.map((s) => at.get(s.id)!));
  for (const slot of receiving) {
    // two named spools that would both hold one slot: the batch contradicts itself, so nobody is pushed out for it
    const holders = [...named.values()].filter((s) => at.get(s.id) === slot && occupiesSlot(s.status));
    if (holders.length > 1) throw new AppError("location.error.slotTwice", { codes: holders.map((s) => s.code).join(", ") });
    const there = db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.locationId, slot)).all();
    const others = there.filter((r) => !named.has(r.id)).map((r) => spoolFacts(r.id, db));
    const homes = homeLocationsOf(
      others.map((s) => s.id),
      db,
    );
    for (const other of others) {
      if (!occupiesSlot(other.status)) {
        displaced.push({ spool: other, to: null });
        continue;
      }
      const home = homes.get(other.id)!;
      if (home === null) throw new AppError("location.error.noHome", { code: other.code });
      displaced.push({ spool: other, to: home });
    }
    // an empty spool the batch names but leaves in the slot goes the same way as an unnamed one
    for (const s of named.values()) {
      if (at.get(s.id) === slot && s.locationId === slot && !occupiesSlot(s.status)) displaced.push({ spool: s, to: null });
    }
  }

  // a swap: one named spool leaves a slot that another named one comes into
  const left = new Set(departures.map((s) => s.locationId!));
  const swapped = new Set([...left].filter((slot) => receiving.has(slot)));
  // a named spool that is pushed out has only moves that leave it where it was: carried out, they would put it back
  const out = new Set(displaced.map((d) => d.spool.id));
  const steps = resolved
    .filter(({ spoolId }) => !out.has(spoolId))
    .map(({ spoolId, from, to }) => ({
      spoolId,
      toLocationId: to,
      reason: ((from !== null && swapped.has(from)) || (to !== null && swapped.has(to)) ? "swap" : "move") as MoveReason,
    }));

  return { named, steps, displaced, arrivals: arrivals.map((s) => s.id) };
}

/**
 * The new bags a batch asks for, made before the batch is planned: each such item gets its bag as its place. A spool that goes
 * into a bag may be named only once in the batch, so that no empty bag is left behind by a second item of the same spool.
 */
function withNewBags(moves: readonly SpoolMoveItem[], db: DBX): SpoolMoveItem[] {
  if (!moves.some((m) => m.newBag)) return [...moves];
  const named = new Map<string, number>();
  for (const m of moves) named.set(m.spoolCode, (named.get(m.spoolCode) ?? 0) + 1);
  return moves.map((move) => {
    if (!move.newBag) return move;
    if (named.get(move.spoolCode)! > 1) throw new AppError("location.error.bagSpoolTwice", { code: move.spoolCode });
    const spool = spoolFacts(spoolIdByCode(move.spoolCode, db), db);
    // the statuses that may take a slot: an empty or a discarded spool goes into no bag either
    if (!occupiesSlot(spool.status)) throw new AppError("location.error.bagSpoolState", { code: spool.code });
    return { spoolCode: move.spoolCode, toLocationId: newBagPlace(move.toLocationId, undefined, db) };
  });
}

/** Records a sealed spool that came into a slot as opened today, through the one event writer. */
function openInSlot(spoolId: number, db: DBX): void {
  const spool = spoolFacts(spoolId, db);
  if (spool.status !== "sealed") return;
  const input = {
    type: "status" as const,
    at: todayIso(),
    newStatus: "open" as const,
    remainingG: null,
    usedG: null,
    dryTempC: null,
    dryHours: null,
    note: null,
  };
  // an event dated after today cannot be passed by silently: opening it "today" would recalculate the later ones
  if (!eventGoesLast(spoolId, input, db)) throw new AppError("location.error.openBackdated", { code: spool.code });
  addSpoolEvent(spoolId, input, db);
}

/**
 * Carries out a batch in one transaction. Refused as a whole (nothing is written) when a spool or a place is unknown, an empty
 * or discarded spool would go into a slot, two spools of the batch would hold one slot, or a spool to be pushed out has no
 * place to go back to.
 */
export function moveSpools(input: SpoolMoveInput, db: DBX = getDb()): SpoolMoveResult {
  const write = (tx: DBX): SpoolMoveResult => {
    const plan = planBatch(withNewBags(input.moves, tx), tx);
    const st = storedT(tx);
    const changed = new Map<number, SpoolFacts>();
    const put = (spool: SpoolFacts, to: number | null, reason: MoveReason) => {
      const target = to === null ? { text: null } : { locationId: to };
      const moved = setSpoolLocation(tx, spool.id, target, { reason, slotsCheckedByCaller: true, reindex: false }).changed;
      if (moved) changed.set(spool.id, spool);
    };
    // those pushed out go first, so that the history reads in the order it happens at the slot
    for (const { spool, to } of plan.displaced) put(spool, to, "replaced");
    for (const step of plan.steps) put(plan.named.get(step.spoolId)!, step.toLocationId, step.reason);

    const now = new Date().toISOString();
    for (const spool of changed.values()) {
      tx.update(schema.spools).set({ updatedAt: now }).where(eq(schema.spools.id, spool.id)).run();
      const after = spoolFacts(spool.id, tx).locationId;
      const path = (id: number | null) => (id === null ? "-" : locationPath(id, tx));
      audit("spool", spool.id, "move", st("audit.spool.move", { code: spool.code, from: path(spool.locationId), to: path(after) }), tx);
    }
    if (input.markOpened !== false) for (const id of plan.arrivals) openInSlot(id, tx);
    for (const profileId of new Set([...changed.values()].map((s) => s.profileId))) reindexProfile(profileId, tx);

    return { spoolIds: [...plan.named.keys()], displacedIds: plan.displaced.map((d) => d.spool.id) };
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}
