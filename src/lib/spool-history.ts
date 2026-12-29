import { todayIso } from "@/lib/format";

// The one list of a spool's history on its card: its place changes (spool_moves) and its events (spool_events), newest day first. The
// day is the local calendar day of the server (the same clock as the event form): an event is dated by its day already, a move
// carries a full timestamp. On one day the moves come before the events; inside each kind the order is the order it came in (the
// readers already sort newest first), so the list never reorders the rows of one kind.

export type HistoryEntry<M, E> = { kind: "move"; day: string; row: M } | { kind: "event"; day: string; row: E };

/** The local calendar day (YYYY-MM-DD) of a stored time: a date-only value is already a day. */
export function localDayOf(at: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : todayIso(new Date(at));
}

/** The moves and the events of one spool as one list, newest day first, the moves first on a day. */
export function mergeHistory<M extends { at: string }, E extends { at: string }>(moves: readonly M[], events: readonly E[]) {
  const entries: HistoryEntry<M, E>[] = [
    ...moves.map((row) => ({ kind: "move" as const, day: localDayOf(row.at), row })),
    ...events.map((row) => ({ kind: "event" as const, day: localDayOf(row.at), row })),
  ];
  // Array.prototype.sort is stable: rows that compare equal keep the order they had above (moves first, then events)
  return entries.sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? 1 : -1;
    if (a.kind !== b.kind) return a.kind === "move" ? -1 : 1;
    return 0;
  });
}
