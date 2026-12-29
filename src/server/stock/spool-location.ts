import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { locationPath, resolveLocationText } from "../locations";
import { currentRequestContext } from "../request-context";
import { reindexProfile } from "../search";

// The one writer of a spool's place. `spools.location` and `spools.location_id` are set here and nowhere else, so the two
// cannot drift apart: with a link the text is always the path of the linked place.

type MoveRow = typeof schema.spoolMoves.$inferInsert;
export type MoveReason = MoveRow["reason"];
export type MoveSource = MoveRow["source"];

/** Where a spool should be: a place of the tree, or a text as typed (null or blank = nowhere). */
export type SpoolTarget = { locationId: number } | { text: string | null };

/**
 * The target of a write that may name the place by id or by text. An id is carried through as an id: turned into its path text,
 * it would be ignored for an unlinked spool that already holds that very text (see setSpoolLocation).
 */
export const spoolTargetOf = (locationId: number | null | undefined, text: string | null): SpoolTarget =>
  locationId == null ? { text } : { locationId };

/** Only these take up a slot: an empty or a discarded spool left in one does not. */
export const SLOT_OCCUPYING_STATUSES = ["sealed", "open"] as const;

export const occupiesSlot = (status: string): boolean => (SLOT_OCCUPYING_STATUSES as readonly string[]).includes(status);

/** The code of a spool that holds the slot, `except` aside; undefined when the place is no slot or nothing holds it. */
function slotHolder(locationId: number, except: number, db: DBX): string | undefined {
  return db
    .select({ code: schema.spools.code })
    .from(schema.spools)
    .innerJoin(schema.locations, eq(schema.locations.id, schema.spools.locationId))
    .where(
      and(
        eq(schema.locations.id, locationId),
        eq(schema.locations.kind, "slot"),
        inArray(schema.spools.status, [...SLOT_OCCUPYING_STATUSES]),
        ne(schema.spools.id, except),
      ),
    )
    .orderBy(asc(schema.spools.code))
    .limit(1)
    .get()?.code;
}

export interface SetLocationOptions {
  /** of the history row; `move` when not given */
  reason?: MoveReason;
  /** a write that does not come from the interface or an agent; without it the request context names the source and the actor */
  source?: "import";
  /** false: no history row (a rename moves nothing; the import brings its own history) */
  record?: boolean;
  /** false: the caller indexes the profile itself, at the end of its batch */
  reindex?: boolean;
  /**
   * The batch move's only (spool-move.ts): a slot may hold two spools between two of its moves, so it checks the slots itself,
   * on the state the whole batch leaves behind.
   */
  slotsCheckedByCaller?: boolean;
  /**
   * The import's only: a text that links to no place is stored exactly as given (blank and outer spaces included), because an
   * import restores data. It is still resolved trimmed, and a linked place gives its path as everywhere.
   */
  verbatim?: boolean;
}

const trimmed = (text: string | null): string | null => text?.trim() || null;

/**
 * Puts a spool where `target` says, and writes what follows from it: the link and the text, one history row, the search
 * index. `updatedAt` of the spool is the caller's.
 *
 * A text equal to the stored one changes nothing: a form and a partial update send the stored text back, and that must neither
 * drop the link nor link an unlinked text. Another text links to the place it names (its full path, or a name only one place
 * has); a text that names no single place is kept as it is, without a link. A place is never created here.
 */
export function setSpoolLocation(tx: DBX, spoolId: number, target: SpoolTarget, opts: SetLocationOptions = {}): { changed: boolean } {
  const write = (db: DBX) => {
    const spool = db
      .select({
        profileId: schema.spools.profileId,
        status: schema.spools.status,
        location: schema.spools.location,
        locationId: schema.spools.locationId,
      })
      .from(schema.spools)
      .where(eq(schema.spools.id, spoolId))
      .get();
    if (!spool) throw new AppError("stock.error.spoolNotFound");
    const before = trimmed(spool.location);

    let locationId: number | null;
    let text: string | null;
    if ("locationId" in target) {
      locationId = target.locationId;
      text = locationPath(locationId, db);
    } else {
      const typed = trimmed(target.text);
      if (!opts.verbatim && typed === before) return { changed: false };
      locationId = typed === null ? null : resolveLocationText(typed, db);
      if (locationId !== null) text = locationPath(locationId, db);
      else text = opts.verbatim ? target.text : typed;
    }
    if (locationId === spool.locationId && text === (opts.verbatim ? spool.location : before)) return { changed: false };
    // Only a spool that comes to a slot is judged: one that stays where it is may share it (an undone "empty" leaves two), and
    // the import restores what the file holds.
    const judged = opts.source !== "import" && !opts.slotsCheckedByCaller && occupiesSlot(spool.status);
    if (judged && locationId !== null && locationId !== spool.locationId) {
      const code = slotHolder(locationId, spoolId, db);
      if (code !== undefined) throw new AppError("location.error.slotOccupied", { code });
    }

    db.update(schema.spools).set({ location: text, locationId }).where(eq(schema.spools.id, spoolId)).run();
    // a blank text and no text are the same place (none): no history row for the difference
    const moved = locationId !== spool.locationId || trimmed(text) !== before;
    if (moved && opts.record !== false) {
      const context = opts.source ? { source: opts.source, actor: null } : currentRequestContext();
      db.insert(schema.spoolMoves)
        .values({
          spoolId,
          fromLocationId: spool.locationId,
          toLocationId: locationId,
          fromPath: before,
          toPath: text,
          at: new Date().toISOString(),
          source: context.source,
          actor: context.actor,
          reason: opts.reason ?? "move",
        })
        .run();
    }
    if (opts.reindex !== false) reindexProfile(spool.profileId, db);
    return { changed: true };
  };
  return "rollback" in tx ? write(tx) : tx.transaction((inner) => write(inner));
}
