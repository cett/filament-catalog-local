import type { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { asc, eq, inArray } from "drizzle-orm";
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
    for (const id of spoolIds) {
      try {
        addSpoolEvent(id, input, tx);
      } catch (e) {
        if (!(e instanceof AppError && e.key === "stock.error.eventBackdated")) throw e;
        // in a batch the refusal has to say which of the spools it is about
        const code = tx.select({ code: schema.spools.code }).from(schema.spools).where(eq(schema.spools.id, id)).get()!.code;
        throw new AppError("stock.error.batchBackdated", { code });
      }
    }
  };
  if ("rollback" in db) write(db);
  else db.transaction((tx) => write(tx));
}

/** The most codes an "unknown spool code" refusal names; the stock can hold many more, and spool_list shows them all. */
const MAX_LISTED_CODES = 20;
/** The unknown code is echoed back cut to this many characters: the input has no length limit of its own. */
const MAX_ECHOED_CHARS = 40;

/**
 * The refusal of an unknown spool code. It names the codes of the sealed and open spools, so the caller can correct the call without
 * a second one; an empty or discarded spool is still found by its code, it is only left out of the list.
 */
function unknownSpoolCode(code: string, db: DBX): AppError {
  const codes = db
    .select({ code: schema.spools.code })
    .from(schema.spools)
    .where(inArray(schema.spools.status, ["sealed", "open"]))
    .orderBy(asc(schema.spools.code))
    .all()
    .map((r) => r.code);
  const asked = code.length > MAX_ECHOED_CHARS ? `${code.slice(0, MAX_ECHOED_CHARS)}...` : code;
  if (codes.length === 0) return new AppError("stock.error.spoolCodeNotFoundNoStock", { code: asked });
  const listed = codes.slice(0, MAX_LISTED_CODES).join(", ");
  if (codes.length <= MAX_LISTED_CODES) return new AppError("stock.error.spoolCodeNotFound", { code: asked, codes: listed });
  return new AppError("stock.error.spoolCodeNotFoundMore", { code: asked, codes: listed, more: codes.length - MAX_LISTED_CODES });
}

/** The id of the spool with this code (the code is what an agent sees; the id is what the domain functions take). */
export function spoolIdByCode(code: string, db: DBX = getDb()): number {
  const row = db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.code, code)).get();
  if (!row) throw unknownSpoolCode(code, db);
  return row.id;
}
