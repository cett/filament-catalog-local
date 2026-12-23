import type { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { eq } from "drizzle-orm";
import { AppError } from "@/i18n/errors";
import { addSpoolEvent, eventGoesLast, spoolEventInput } from "./spools";
import { planSpoolEventChange, type SpoolEventPlan } from "./spool-event-update";

// Recording one event on a spool, as ONE decision the form and the capability share: an event that goes last is written as
// always, one dated before a stored event is NOT written (it recalculates the later events and the spool), it comes back as a
// plan the caller shows and then applies with the plan's fingerprint (applySpoolEventChange).

/**
 * Whether the event must go through the summary first. An input that does not read (a bad date, a missing amount) is not a
 * review case: it answers false, and the write that follows reports the same error as it always did.
 */
export function eventNeedsReview(spoolId: number, input: z.input<typeof spoolEventInput>, db: DBX = getDb()): boolean {
  if (!spoolEventInput.safeParse(input).success) return false;
  return !eventGoesLast(spoolId, input, db);
}

export type RecordedEvent = { status: "written" } | { status: "review"; plan: SpoolEventPlan };

/** Writes the event if it goes last; otherwise writes nothing and returns the plan to confirm. */
export function recordSpoolEvent(spoolId: number, input: z.input<typeof spoolEventInput>, db: DBX = getDb()): RecordedEvent {
  if (eventNeedsReview(spoolId, input, db)) return { status: "review", plan: planSpoolEventChange(spoolId, { kind: "add", input }, db) };
  addSpoolEvent(spoolId, input, db);
  return { status: "written" };
}

/**
 * The same event on several spools, all or nothing. The writes share one transaction (a savepoint when the caller already holds
 * one): a spool the event would be back-dated on (addSpoolEvent refuses it with eventBackdated, it needs the summary and the owner's
 * approval), an unknown spool or a bad value undoes the writes of the spools before it, so nothing is half done.
 */
export function recordEventOnSpools(spoolIds: readonly number[], input: z.input<typeof spoolEventInput>, db: DBX = getDb()): void {
  const write = (tx: DBX) => {
    for (const id of spoolIds) addSpoolEvent(id, input, tx);
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
}

/** The id of the spool with this code (the code is what an agent sees; the id is what the domain functions take). */
export function spoolIdByCode(code: string, db: DBX = getDb()): number {
  const row = db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.code, code)).get();
  if (!row) throw new AppError("stock.error.spoolNotFound");
  return row.id;
}
