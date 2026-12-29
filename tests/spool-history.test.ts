import { describe, expect, it } from "vitest";
import { localDayOf, mergeHistory } from "@/lib/spool-history";

// The one history list of a spool card: a move carries a timestamp, an event a day. The times here sit at noon UTC, so their local day
// is the same day in every timezone from UTC-11 to UTC+12 and the expectations do not depend on the machine running the test.

const m = (id: number, at: string) => ({ id, at });
const e = (id: number, at: string) => ({ id, at });
const order = (list: { kind: string; row: { id: number } }[]) => list.map((x) => `${x.kind}${x.row.id}`);

describe("localDayOf", () => {
  it("keeps a date-only value as it is, and reads a timestamp as its local day", () => {
    expect(localDayOf("2026-08-03")).toBe("2026-08-03");
    expect(localDayOf("2026-03-10T12:00:00.000Z")).toBe("2026-03-10");
  });
});

describe("mergeHistory", () => {
  it("lists the days newest first, and on one day the moves before the events", () => {
    const moves = [m(1, "2026-08-05T12:00:00.000Z"), m(2, "2026-08-01T12:00:00.000Z")];
    const events = [e(10, "2026-08-05"), e(11, "2026-08-03"), e(12, "2026-08-01")];
    expect(order(mergeHistory(moves, events))).toEqual(["move1", "event10", "event11", "move2", "event12"]);
  });

  it("keeps the order of each kind as it came in: the readers give the newest first, and that order stays", () => {
    const moves = [m(3, "2026-08-02T12:00:00.000Z"), m(4, "2026-08-02T12:00:00.000Z")];
    const events = [e(20, "2026-08-02"), e(21, "2026-08-02")];
    expect(order(mergeHistory(moves, events))).toEqual(["move3", "move4", "event20", "event21"]);
  });

  it("gives an empty list for no rows, and only the rows of the kind that has any", () => {
    expect(mergeHistory([], [])).toEqual([]);
    expect(order(mergeHistory([], [e(30, "2026-01-02")]))).toEqual(["event30"]);
    expect(order(mergeHistory([m(31, "2026-01-02T12:00:00.000Z")], []))).toEqual(["move31"]);
  });

  it("puts a move of the day after a dated event of the same day before it, whatever the clock says", () => {
    // an event has no time: it cannot be ordered against a move inside its day, so the move comes first
    const list = mergeHistory([m(40, "2026-06-10T12:30:00.000Z")], [e(41, "2026-06-10")]);
    expect(list.map((x) => x.day)).toEqual(["2026-06-10", "2026-06-10"]);
    expect(order(list)).toEqual(["move40", "event41"]);
  });
});
