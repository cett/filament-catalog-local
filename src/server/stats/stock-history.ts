import { getDb, schema, type DBX } from "@/db/client";
import { spoolStock } from "../catalog";
import {
  BASE_EVENT_STATE,
  compareEvents,
  eventInputFromRow,
  stepSpoolState,
  type EventFacts,
  type SpoolEventState,
} from "../stock/spool-state";
import { addMonths, monthsBetween } from "./forecast";
import { monthOf } from "./spend";
import { ACTIVE_STATUSES, pricePerG, type StockRow } from "./stock-value";

// The history of the stock: what the shelf was worth and how many grams it held at the end of each month, counted back from the
// events of the spools. A READ model, like stock-value.ts: nothing is stored, so an edited purchase, an edited or deleted event and a deleted spool
// change the past too. The value is always worked out at TODAY'S purchase data.
//
// The parts: stockHistory and historyByYear are pure; loadHistorySpools is the reader.
//
// The rules:
//   - A spool is replayed from its events. Where the replay does not give what is stored now (the grams, or whether it is on the
//     shelf), the events do not explain the spool: it is left out of the WHOLE history and counted apart.
//   - A spool starts at the earlier of its purchase (else receipt) month and its first event. With neither date it is left out of
//     the WHOLE history too, even with events.
//   - A spool with no price or in another currency is left out of the VALUE only: its grams are in the history.
//   - The running month replays every event, the ones dated ahead too, so it is the shelf as it is today. An event whose date
//     is not a date counts in the running month.
//   - Unknown is never zero: a month with spools on the shelf and none valued has no value, one with none of known grams has no
//     grams either; an empty shelf is 0 and 0.
//   - A value and the grams are levels, not flows: a year shows its last month, never a sum.

/** The history is at most this many months long: the latest ones. */
export const HISTORY_MONTHS = 600;

/** One spool as the history reads it: the stock row, the receipt date and the readable events. */
export interface HistorySpool extends StockRow {
  receivedAt: string | null;
  events: EventFacts[];
}

export interface StockHistoryMonth {
  /** YYYY-MM */
  month: string;
  /**
   * the value at the end of the month (the running month: now); null = spools are on the shelf and none is valued (a price in
   * the page's currency and known grams)
   */
  value: number | null;
  /** the grams on the shelf at the end of the month, priced or not; null = spools are on the shelf and none has known grams */
  grams: number | null;
  /** the spools on the shelf that the value rests on */
  valuedSpools: number;
  /** the spools on the shelf whose grams are unknown in that month, priced or not: in neither figure */
  unknownSpools: number;
}

/**
 * The spools of one reason, and what that reason keeps out of the history NOW. For no date and unexplained the figures are of
 * their spools on the shelf, by the rule of the shelf tiles: none known = null, some known = the sum of the known, nothing on the
 * shelf = 0. No price and another currency keep no grams out (those are in the history) and give only their count.
 */
export interface ExcludedSpools {
  spools: number;
  /** what they are worth now */
  value: number | null;
  /** the grams on the shelf that are not in the history */
  grams: number | null;
  /** the spools on the shelf that are not in `value`: unknown grams, or no usable price */
  unvaluedSpools: number;
}

export interface HistoryExcluded {
  noPrice: ExcludedSpools;
  otherCurrency: ExcludedSpools;
  noDate: ExcludedSpools;
  unexplained: ExcludedSpools;
}

export interface StockHistory {
  /** every month from the first start to the running month, oldest first; empty when no spool can be counted back */
  history: StockHistoryMonth[];
  historyExcluded: HistoryExcluded;
}

export const noHistoryExcluded = (): HistoryExcluded => ({
  noPrice: { spools: 0, value: 0, grams: 0, unvaluedSpools: 0 },
  otherCurrency: { spools: 0, value: 0, grams: 0, unvaluedSpools: 0 },
  noDate: { spools: 0, value: 0, grams: 0, unvaluedSpools: 0 },
  unexplained: { spools: 0, value: 0, grams: 0, unvaluedSpools: 0 },
});

const onShelf = (status: string): boolean => (ACTIVE_STATUSES as readonly string[]).includes(status);

/** What the shelf holds of one spool. */
interface Shelf {
  onShelf: boolean;
  stockG: number | null;
}

/** The shelf of a replayed state, by the one stock rule of the app. */
function shelfOf(state: SpoolEventState, initialWeightG: number | null): Shelf {
  // spoolStock reads these four fields of a spool only
  const spool = { status: state.status, remainingG: state.remainingG, remainingOrigin: state.remainingOrigin, initialWeightG };
  return { onShelf: onShelf(state.status), stockG: spoolStock(spool).stockG };
}

/** Rounding noise of the arithmetic on grams is not a difference. */
const sameGrams = (a: number | null, b: number | null): boolean => (a === null || b === null ? a === b : Math.abs(a - b) < 1e-6);

interface Checkpoint {
  month: string;
  shelf: Shelf;
}

/**
 * The shelf of a spool at the end of each month that has an event, and `final`: the shelf after every event. `months` holds the
 * month each fact counts in, `facts` are in replay order. In the usual case the months rise with the replay order and one pass
 * serves them all; a date that sorts in one place and counts in another (a text the calendar refuses) is replayed per month.
 */
function replay(facts: EventFacts[], months: string[], initialWeightG: number | null): { checkpoints: Checkpoint[]; final: Shelf } {
  const ctx = { initialWeightG, moistureText: () => "" };
  const rising = months.every((m, i) => i === 0 || (months[i - 1] as string) <= m);
  let state: SpoolEventState = BASE_EVENT_STATE;
  let next = 0;
  const checkpoints = [...new Set(months)].sort().map((month): Checkpoint => {
    if (!rising) {
      state = BASE_EVENT_STATE;
      next = 0;
    }
    for (; next < facts.length; next += 1) {
      const counts = (months[next] as string) <= month;
      if (rising && !counts) break;
      if (counts) state = stepSpoolState(state, facts[next] as EventFacts, ctx).state;
    }
    return { month, shelf: shelfOf(state, initialWeightG) };
  });
  // the last month holds every event
  return { checkpoints, final: checkpoints.at(-1)?.shelf ?? shelfOf(BASE_EVENT_STATE, initialWeightG) };
}

interface Counted {
  start: string;
  /** null = no price, or one in another currency: the grams count, the value does not */
  ppg: number | null;
  checkpoints: Checkpoint[];
  base: Shelf;
}

/** One spool on the shelf that is left out of the whole history; null = unknown. */
interface KeptOut {
  grams: number | null;
  value: number | null;
}

/** The sum of the known ones; null when there are spools and none is known, 0 when there is none. */
function knownSum(xs: (number | null)[]): number | null {
  const known = xs.filter((x): x is number => x !== null);
  return xs.length > 0 && known.length === 0 ? null : known.reduce((a, x) => a + x, 0);
}

/** What a reason keeps off the shelf figures, from its spools on the shelf. */
function keptOutFigures(list: KeptOut[]): Pick<ExcludedSpools, "grams" | "value" | "unvaluedSpools"> {
  return {
    grams: knownSum(list.map((x) => x.grams)),
    value: knownSum(list.map((x) => x.value)),
    unvaluedSpools: list.filter((x) => x.value === null).length,
  };
}

/**
 * The value and the grams of the shelf by month up to `now` (YYYY-MM). The spools are those of the page's scope already (demo and
 * material): this function takes every one it is given. Each spool lands in exactly one place, in this order: no date,
 * unexplained (both left out altogether), no price, another currency (both in the grams, not in the value), else in both.
 */
export function stockHistory(spools: HistorySpool[], currency: string, now: string): StockHistory {
  const excluded = noHistoryExcluded();
  const counted: Counted[] = [];
  const leave = (bucket: ExcludedSpools) => {
    bucket.spools += 1;
  };
  const keptOut: { noDate: KeptOut[]; unexplained: KeptOut[] } = { noDate: [], unexplained: [] };
  for (const s of spools) {
    const price = pricePerG(s);
    const foreign = s.currency !== null && s.currency !== currency;
    const ppg = foreign ? null : price;
    const held: KeptOut = { grams: s.stockG, value: ppg === null || s.stockG === null ? null : s.stockG * ppg };
    const acquired = monthOf(s.purchasedAt) ?? monthOf(s.receivedAt);
    if (acquired === null) {
      leave(excluded.noDate);
      if (onShelf(s.status)) keptOut.noDate.push(held);
      continue;
    }
    const facts = [...s.events].sort(compareEvents);
    const months = facts.map((e) => {
      const month = monthOf(e.at) ?? now;
      return month < now ? month : now;
    });
    const { checkpoints, final } = replay(facts, months, s.initialWeightG);
    if (final.onShelf !== onShelf(s.status) || !sameGrams(final.stockG, s.stockG)) {
      leave(excluded.unexplained);
      if (onShelf(s.status)) keptOut.unexplained.push(held);
      continue;
    }
    if (price === null) leave(excluded.noPrice);
    else if (foreign) leave(excluded.otherCurrency);
    // a date ahead of today starts in the running month
    const start = [acquired, checkpoints[0]?.month ?? now, now].sort()[0] as string;
    counted.push({ start, ppg, checkpoints, base: shelfOf(BASE_EVENT_STATE, s.initialWeightG) });
  }
  Object.assign(excluded.noDate, keptOutFigures(keptOut.noDate));
  Object.assign(excluded.unexplained, keptOutFigures(keptOut.unexplained));
  return { history: monthsOfShelf(counted, now), historyExcluded: excluded };
}

/** The counted spools added up month by month: one walk per spool over its months, no replay here. */
function monthsOfShelf(counted: Counted[], now: string): StockHistoryMonth[] {
  if (counted.length === 0) return [];
  const first = counted.reduce((a, c) => (c.start < a ? c.start : a), now);
  const cap = addMonths(now, 1 - HISTORY_MONTHS);
  const from = first > cap ? first : cap;
  const months: string[] = [];
  for (let m = from; m <= now; m = addMonths(m, 1)) months.push(m);
  const sums = months.map(() => ({ value: 0, grams: 0, onShelf: 0, known: 0, valued: 0 }));

  for (const spool of counted) {
    let shelf = spool.base;
    let next = 0;
    for (let i = Math.max(0, monthsBetween(from, spool.start)); i < months.length; i += 1) {
      const month = months[i] as string;
      for (; next < spool.checkpoints.length && (spool.checkpoints[next] as Checkpoint).month <= month; next += 1) {
        shelf = (spool.checkpoints[next] as Checkpoint).shelf;
      }
      if (!shelf.onShelf) continue;
      const sum = sums[i] as (typeof sums)[number];
      sum.onShelf += 1;
      if (shelf.stockG === null) continue;
      sum.known += 1;
      sum.grams += shelf.stockG;
      if (spool.ppg === null) continue;
      sum.valued += 1;
      sum.value += shelf.stockG * spool.ppg;
    }
  }

  return months.map((month, i) => {
    const sum = sums[i] as (typeof sums)[number];
    return {
      month,
      value: sum.onShelf > 0 && sum.valued === 0 ? null : sum.value,
      grams: sum.onShelf > 0 && sum.known === 0 ? null : sum.grams,
      valuedSpools: sum.valued,
      unknownSpools: sum.onShelf - sum.known,
    };
  });
}

export interface StockHistoryYear extends Omit<StockHistoryMonth, "month"> {
  /** YYYY */
  year: string;
  /** the month the year's figures are of: the last one given of the year */
  month: string;
}

/** The years of a monthly history: each year is its LAST month, because a value is a level and months do not add up. */
export function historyByYear(history: StockHistoryMonth[]): StockHistoryYear[] {
  const years = new Map<string, StockHistoryYear>();
  for (const m of history) {
    const year = m.month.slice(0, 4);
    const have = years.get(year);
    if (!have || have.month < m.month) years.set(year, { year, ...m });
  }
  return [...years.values()].sort((a, b) => (a.year < b.year ? -1 : 1));
}

// ---- the reader -----------------------------------------------------------------------------------------------------------

/**
 * The stock rows with what the history needs on top: the receipt date and the events of each spool, in two bulk queries, grouped
 * in memory. A status event whose note names no status is left out: the status it set is unknown.
 */
export function loadHistorySpools(rows: StockRow[], db: DBX = getDb()): HistorySpool[] {
  const received = new Map(
    db
      .select({ id: schema.spools.id, receivedAt: schema.spools.receivedAt })
      .from(schema.spools)
      .all()
      .map((s) => [s.id, s.receivedAt] as const),
  );
  const events = new Map<number, EventFacts[]>();
  for (const row of db.select().from(schema.spoolEvents).all()) {
    const input = eventInputFromRow(row);
    if (!input) continue;
    const list = events.get(row.spoolId);
    if (list) list.push(input);
    else events.set(row.spoolId, [input]);
  }
  return rows.map((r) => ({ ...r, receivedAt: received.get(r.spoolId) ?? null, events: events.get(r.spoolId) ?? [] }));
}
