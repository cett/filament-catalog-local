import { and, asc, inArray } from "drizzle-orm";
import type { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { todayIso } from "@/lib/format";
import { nearestBound } from "@/lib/location-rules";
import { audit } from "../audit";
import { assertLocationExists, listLocations, locationSubtreeIds } from "../locations";
import { recordEventOnSpools, spoolIdByCode } from "./spool-event-add";
import { spoolEventInput } from "./spools";

// One drying recorded on a batch of spools: the ones named, or the ones that stand in a place. A place bound to a dryer (or
// standing in one that is) takes no temperature above what that dryer reaches.

/** The most spools one drying takes. */
export const DRY_BATCH_MAX = 50;

type DryEventInput = z.input<typeof spoolEventInput>;

/** The codes of the sealed and open spools in a place and below it, by code. */
function spoolCodesIn(placeId: number, db: DBX): string[] {
  return db
    .select({ code: schema.spools.code })
    .from(schema.spools)
    .where(and(inArray(schema.spools.locationId, locationSubtreeIds(placeId, db)), inArray(schema.spools.status, ["sealed", "open"])))
    .orderBy(asc(schema.spools.code))
    .all()
    .map((s) => s.code);
}

/** The highest temperature the dryer of a place reaches; null when it has no dryer or the dryer states none. */
function maxTempOf(placeId: number, db: DBX): number | null {
  const bound = nearestBound(new Map(listLocations(db).map((l) => [l.id, l])), placeId);
  if (!bound) return null;
  const dryers = db.select({ id: schema.dryerProfiles.id, maxC: schema.dryerProfiles.maxC }).from(schema.dryerProfiles).all();
  return dryers.find((d) => d.id === bound.dryerProfileId)?.maxC ?? null;
}

/**
 * The event on each of the spools, all or nothing, with one line in the log per spool, so the history of one spool can be found
 * by its code. Answers with the ids, in the order of the codes. An unknown code is refused before anything is written.
 */
export function recordDryBatch(codes: readonly string[], event: DryEventInput, db: DBX = getDb()): number[] {
  const ids = codes.map((c) => spoolIdByCode(c, db));
  const write = (tx: DBX) => {
    recordEventOnSpools(ids, event, tx);
    ids.forEach((id, i) => audit("spool", id, "call", `spool_dry_batch ${codes[i]}`, tx));
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
  return ids;
}

/**
 * A drying started from a place. `codes` null: every sealed and open spool in the place and below it. With codes, exactly
 * those (they may come from elsewhere: they are in the machine for this one drying, so the same temperature limit holds).
 * The spools stay where they are.
 */
export function dryAtPlace(placeId: number, codes: readonly string[] | null, event: DryEventInput, db: DBX = getDb()): number[] {
  const write = (tx: DBX) => {
    assertLocationExists(placeId, tx);
    const list = codes ?? spoolCodesIn(placeId, tx);
    if (list.length < 1 || list.length > DRY_BATCH_MAX)
      throw new AppError("location.error.dryCount", { count: list.length, max: DRY_BATCH_MAX });
    // read through the event's own rules, so a text from a form and a number from a caller compare alike
    const { dryTempC } = spoolEventInput.parse(event);
    const max = maxTempOf(placeId, tx);
    if (max !== null && dryTempC !== null && dryTempC > max) throw new AppError("location.error.dryerTooHot", { max });
    return recordDryBatch(list, event, tx);
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}

/** The same for the form of the equipment page, where the day of the drying is picked: a day that has not come is refused. */
export function dryAtPlaceFromForm(placeId: number, codes: readonly string[], event: DryEventInput, db: DBX = getDb()): number[] {
  if (String(event.at).slice(0, 10) > todayIso()) throw new AppError("location.error.dryFuture");
  return dryAtPlace(placeId, codes, event, db);
}
