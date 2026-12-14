import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { spoolStatusKey } from "@/lib/fields";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, applySpoolEventChange, eventGoesLast, planSpoolEventChange } from "@/server/stock";
import {
  BASE_EVENT_STATE,
  compareEvents,
  composeStatusNote,
  deriveSpoolState,
  eventInputFromRow,
  readStatusNote,
  spoolDrift,
  stepSpoolState,
  type EventFacts,
  type EventInput,
  type SpoolEventState,
  type StepContext,
} from "@/server/stock/spool-state";
import { eq } from "drizzle-orm";
import { profile } from "./helpers";

// The shared calculation of what events do to a spool (spool-state.ts), against an ORACLE: a frozen copy of the rules of the
// first `addSpoolEvent` (before the calculation was shared), written here on plain objects. The chains the app records in
// order must give exactly what the oracle gives, row by row; that is the "no change for in-order chains" promise.

const hu = tFor("hu");
const moistureText = (date: string) => hu("stock.moistureDried", { date });
const ctxFor = (initialWeightG: number | null): StepContext => ({ initialWeightG, moistureText });

type OracleSpool = SpoolEventState & { initialWeightG: number | null };
type Snap = { deltaG: number | null; remainingG: number | null; isEstimate: boolean };

/** The rules of the first version of addSpoolEvent, one event on one spool, copied and left alone. */
function oracleStep(s: OracleSpool, v: EventFacts): { spool: OracleSpool; snap: Snap } {
  const set: Partial<OracleSpool> = {};
  let remainingAfter: number | null = null;
  let delta: number | null = null;
  let estimate = v.isEstimate;
  if (v.type === "measure") {
    remainingAfter = v.remainingG;
    set.remainingG = v.remainingG;
    set.remainingOrigin = v.isEstimate ? "estimate" : "measured";
    if (!v.isEstimate) set.lastMeasuredAt = v.at;
    if (s.remainingG !== null && v.remainingG !== null) delta = v.remainingG - s.remainingG;
  } else if (v.type === "print_use") {
    delta = -(v.usedG as number) || 0;
    const base = s.remainingG ?? (s.status === "sealed" || s.remainingOrigin === null ? s.initialWeightG : null);
    if (base !== null && base !== undefined) {
      remainingAfter = Math.max(0, base - (v.usedG as number));
      set.remainingG = remainingAfter;
      set.remainingOrigin = "estimate";
    }
    estimate = true;
    if (s.status === "sealed") {
      set.status = "open";
      set.openedAt = s.openedAt ?? v.at.slice(0, 10);
    }
  } else if (v.type === "status" && v.newStatus) {
    set.status = v.newStatus;
    if (v.newStatus === "open" && !s.openedAt) set.openedAt = v.at.slice(0, 10);
    if (v.newStatus === "empty") {
      set.remainingG = 0;
      set.remainingOrigin = "measured";
      remainingAfter = 0;
    }
  } else if (v.type === "dry") {
    set.moistureState = moistureText(v.at.slice(0, 10));
  }
  return { spool: { ...s, ...set }, snap: { deltaG: delta, remainingG: remainingAfter, isEstimate: estimate } };
}

const facts = (over: Partial<EventFacts> & Pick<EventFacts, "type" | "at">): EventFacts => ({
  id: null,
  remainingG: null,
  usedG: null,
  isEstimate: false,
  newStatus: null,
  dryTempC: null,
  dryHours: null,
  ...over,
});

// ---- the rules, one event at a time ---------------------------------------------------------------------------------------

describe("stepSpoolState: the rule of each event type", () => {
  const ctx = ctxFor(1000);

  it("a measurement sets the remaining amount as measured, the date of the last measurement, and the change from the amount before", () => {
    const s0 = { ...BASE_EVENT_STATE, remainingG: 900, remainingOrigin: "estimate" as const };
    const { state, snapshot } = stepSpoolState(s0, facts({ type: "measure", at: "2026-03-01", remainingG: 850 }), ctx);
    expect(state).toMatchObject({ remainingG: 850, remainingOrigin: "measured", lastMeasuredAt: "2026-03-01" });
    expect(snapshot).toEqual({ deltaG: -50, remainingG: 850, isEstimate: false });
  });

  it("a measurement marked as an estimate is an estimate and never moves the date of the last measurement", () => {
    const s0 = { ...BASE_EVENT_STATE, lastMeasuredAt: "2026-01-01" };
    const { state, snapshot } = stepSpoolState(s0, facts({ type: "measure", at: "2026-03-01", remainingG: 700, isEstimate: true }), ctx);
    expect(state).toMatchObject({ remainingG: 700, remainingOrigin: "estimate", lastMeasuredAt: "2026-01-01" });
    expect(snapshot).toEqual({ deltaG: null, remainingG: 700, isEstimate: true });
  });

  it("a print from a sealed spool opens it, takes the full weight as the base and is always an estimate", () => {
    const { state, snapshot } = stepSpoolState(BASE_EVENT_STATE, facts({ type: "print_use", at: "2026-03-02T10:00", usedG: 120 }), ctx);
    expect(state).toMatchObject({ status: "open", openedAt: "2026-03-02", remainingG: 880, remainingOrigin: "estimate" });
    expect(snapshot).toEqual({ deltaG: -120, remainingG: 880, isEstimate: true });
  });

  it("a print never takes the remaining amount below zero", () => {
    const { state } = stepSpoolState(BASE_EVENT_STATE, facts({ type: "print_use", at: "2026-03-02", usedG: 5000 }), ctx);
    expect(state.remainingG).toBe(0);
  });

  it("a print with no base leaves the remaining amount unknown: a spool with no full weight, or an opened one with a measured-then-cleared amount", () => {
    const noWeight = stepSpoolState(BASE_EVENT_STATE, facts({ type: "print_use", at: "2026-03-02", usedG: 30 }), ctxFor(null));
    expect(noWeight.state.remainingG).toBeNull();
    expect(noWeight.state.status).toBe("open");
    expect(noWeight.snapshot).toEqual({ deltaG: -30, remainingG: null, isEstimate: true });
    // an opened spool whose remaining amount is unknown but whose origin is set: the full weight is NOT assumed
    const opened: SpoolEventState = { ...BASE_EVENT_STATE, status: "open", remainingOrigin: "measured" };
    const r = stepSpoolState(opened, facts({ type: "print_use", at: "2026-03-02", usedG: 30 }), ctx);
    expect(r.state.remainingG).toBeNull();
  });

  it("a print of 0 g gives a change of 0, not -0", () => {
    const { snapshot } = stepSpoolState(BASE_EVENT_STATE, facts({ type: "print_use", at: "2026-03-02", usedG: 0 }), ctx);
    expect(Object.is(snapshot.deltaG, 0)).toBe(true);
  });

  it("a status event sets the status; 'open' sets the opening date once; 'empty' is a measured 0 g", () => {
    const opened = stepSpoolState(BASE_EVENT_STATE, facts({ type: "status", at: "2026-03-03", newStatus: "open" }), ctx);
    expect(opened.state).toMatchObject({ status: "open", openedAt: "2026-03-03" });
    const again = stepSpoolState(opened.state, facts({ type: "status", at: "2026-04-04", newStatus: "open" }), ctx);
    expect(again.state.openedAt).toBe("2026-03-03");
    const empty = stepSpoolState(opened.state, facts({ type: "status", at: "2026-05-05", newStatus: "empty" }), ctx);
    expect(empty.state).toMatchObject({ status: "empty", remainingG: 0, remainingOrigin: "measured" });
    expect(empty.snapshot).toEqual({ deltaG: null, remainingG: 0, isEstimate: false });
    const discarded = stepSpoolState(opened.state, facts({ type: "status", at: "2026-05-05", newStatus: "discarded" }), ctx);
    expect(discarded.state).toMatchObject({ status: "discarded", remainingG: null });
  });

  it("a drying writes the moisture text of its date; a note changes nothing", () => {
    const dried = stepSpoolState(BASE_EVENT_STATE, facts({ type: "dry", at: "2026-03-04T08:00" }), ctx);
    expect(dried.state.moistureState).toBe("Szárítva: 2026-03-04");
    const noted = stepSpoolState(dried.state, facts({ type: "note", at: "2026-03-05" }), ctx);
    expect(noted.state).toEqual(dried.state);
    expect(noted.snapshot).toEqual({ deltaG: null, remainingG: null, isEstimate: false });
  });

  it("does not change the state it is given", () => {
    const s0 = Object.freeze({ ...BASE_EVENT_STATE });
    expect(() => stepSpoolState(s0, facts({ type: "print_use", at: "2026-03-02", usedG: 10 }), ctx)).not.toThrow();
    expect(s0).toEqual(BASE_EVENT_STATE);
  });
});

// ---- the replay order -----------------------------------------------------------------------------------------------------

describe("compareEvents and deriveSpoolState: the replay order", () => {
  const ctx = ctxFor(1000);

  it("orders by date, then by id; a not yet stored event (id null) comes last of its date", () => {
    expect(compareEvents({ id: 5, at: "2026-03-01" }, { id: 2, at: "2026-03-02" })).toBeLessThan(0);
    expect(compareEvents({ id: 2, at: "2026-03-01" }, { id: 5, at: "2026-03-01" })).toBeLessThan(0);
    expect(compareEvents({ id: 5, at: "2026-03-01" }, { id: 2, at: "2026-03-01" })).toBeGreaterThan(0);
    expect(compareEvents({ id: null, at: "2026-03-01" }, { id: 9, at: "2026-03-01" })).toBeGreaterThan(0);
    expect(compareEvents({ id: 3, at: "2026-03-01" }, { id: 3, at: "2026-03-01" })).toBe(0);
  });

  it("compares the moment, not the text: a date and a datetime of the same day, and different spellings", () => {
    expect(compareEvents({ id: 1, at: "2026-03-01T12:00:00Z" }, { id: 2, at: "2026-03-01T13:00:00Z" })).toBeLessThan(0);
    expect(compareEvents({ id: 1, at: "2026-03-10" }, { id: 2, at: "2026-03-9" })).toBeGreaterThan(0);
  });

  it("an event whose date does not parse sorts after the parseable ones, and two of them by their text", () => {
    expect(compareEvents({ id: 1, at: "not a date" }, { id: 2, at: "2026-03-01" })).toBeGreaterThan(0);
    expect(compareEvents({ id: 2, at: "2026-03-01" }, { id: 1, at: "not a date" })).toBeLessThan(0);
    expect(compareEvents({ id: 1, at: "b-date" }, { id: 2, at: "a-date" })).toBeGreaterThan(0);
  });

  it("gives the same result for any input order of the same events", () => {
    const evs: EventFacts[] = [
      facts({ id: 1, type: "print_use", at: "2026-03-01", usedG: 100 }),
      facts({ id: 2, type: "measure", at: "2026-03-02", remainingG: 820 }),
      facts({ id: 3, type: "print_use", at: "2026-03-03", usedG: 70 }),
      facts({ id: 4, type: "status", at: "2026-03-03", newStatus: "empty" }),
    ];
    const forward = deriveSpoolState(BASE_EVENT_STATE, evs, ctx);
    const reversed = deriveSpoolState(BASE_EVENT_STATE, [...evs].reverse(), ctx);
    expect(reversed).toEqual(forward);
    expect(forward.events.map((e) => e.id)).toEqual([1, 2, 3, 4]);
    expect(forward.state).toMatchObject({ status: "empty", remainingG: 0 });
  });

  it("a back-dated event changes the estimates of the later ones: the date decides, not the order of entry", () => {
    // entered second, dated first: the measurement of 500 g (on the 3rd) now comes AFTER the print of 100 g (on the 2nd)
    const evs: EventFacts[] = [
      facts({ id: 1, type: "measure", at: "2026-03-03", remainingG: 500 }),
      facts({ id: 2, type: "print_use", at: "2026-03-02", usedG: 100 }),
    ];
    const d = deriveSpoolState(BASE_EVENT_STATE, evs, ctx);
    expect(d.events.map((e) => e.id)).toEqual([2, 1]);
    expect(d.events[0].snapshot).toEqual({ deltaG: -100, remainingG: 900, isEstimate: true });
    expect(d.events[1].snapshot).toEqual({ deltaG: -400, remainingG: 500, isEstimate: false });
    expect(d.state).toMatchObject({ remainingG: 500, remainingOrigin: "measured", lastMeasuredAt: "2026-03-03" });
  });
});

// ---- the stored status note ------------------------------------------------------------------------------------------------

describe("the status of a status event, read from its note", () => {
  const STATUSES = ["sealed", "open", "empty", "discarded"] as const;

  it("round-trips every status in every language, with and without the user's own note", () => {
    for (const lang of ["hu", "en"] as const) {
      const t = tFor(lang);
      for (const status of STATUSES) {
        const label = t(spoolStatusKey(status));
        expect(readStatusNote(composeStatusNote(label, null))).toEqual({ status, note: null });
        expect(readStatusNote(composeStatusNote(label, "dry box"))).toEqual({ status, note: "dry box" });
      }
    }
  });

  it("keeps a user note that itself contains the separator or another status label", () => {
    const label = hu(spoolStatusKey("open"));
    expect(readStatusNote(composeStatusNote(label, "a – b – Kiürült"))).toEqual({ status: "open", note: "a – b – Kiürült" });
  });

  it("composes exactly the format the first version stored: label, then ' – ', then the note", () => {
    expect(composeStatusNote("Nyitott", "x")).toBe("Nyitott – x");
    expect(composeStatusNote("Nyitott", null)).toBe("Nyitott");
    expect(composeStatusNote("Nyitott", "")).toBe("Nyitott");
  });

  it("returns null when no label starts the note: null, empty, free text, a label without the separator, a label in the middle", () => {
    expect(readStatusNote(null)).toBeNull();
    expect(readStatusNote("")).toBeNull();
    expect(readStatusNote("some text")).toBeNull();
    expect(readStatusNote("Nyitottabb")).toBeNull();
    expect(readStatusNote("Nyitott - x")).toBeNull(); // a hyphen is not the separator
    expect(readStatusNote("x Nyitott")).toBeNull();
  });
});

describe("eventInputFromRow: the input a stored event was made from", () => {
  const row = (over: Partial<Parameters<typeof eventInputFromRow>[0]>) => ({
    id: 7,
    type: "measure",
    at: "2026-03-01",
    deltaG: null,
    remainingG: null,
    isEstimate: false,
    dryTempC: null,
    dryHours: null,
    note: null,
    ...over,
  });

  it("reads a measurement's amount, a print's used amount (the minus of the change), a drying's settings and a note", () => {
    expect(eventInputFromRow(row({ type: "measure", remainingG: 640, isEstimate: true, note: "n" }))).toMatchObject({
      type: "measure",
      remainingG: 640,
      usedG: null,
      isEstimate: true,
      note: "n",
    });
    expect(eventInputFromRow(row({ type: "print_use", deltaG: -55, remainingG: 800, isEstimate: true }))).toMatchObject({
      type: "print_use",
      usedG: 55,
      remainingG: null,
    });
    expect(eventInputFromRow(row({ type: "print_use", deltaG: 0 }))?.usedG).toBe(0);
    expect(eventInputFromRow(row({ type: "dry", dryTempC: 55, dryHours: 6 }))).toMatchObject({ dryTempC: 55, dryHours: 6 });
    expect(eventInputFromRow(row({ type: "note", note: "hello" }))).toMatchObject({ note: "hello", remainingG: null, usedG: null });
  });

  it("reads the status and the user's own note of a status event, and gives null for one whose status cannot be read", () => {
    expect(eventInputFromRow(row({ type: "status", note: "Nyitott – x" }))).toMatchObject({ newStatus: "open", note: "x" });
    expect(eventInputFromRow(row({ type: "status", note: "Empty" }))).toMatchObject({ newStatus: "empty", note: null });
    expect(eventInputFromRow(row({ type: "status", note: "hand written" }))).toBeNull();
    expect(eventInputFromRow(row({ type: "status", note: null }))).toBeNull();
  });
});

// ---- drift ----------------------------------------------------------------------------------------------------------------

describe("spoolDrift: the stored spool against its own event list", () => {
  const same: SpoolEventState = {
    ...BASE_EVENT_STATE,
    status: "open",
    remainingG: 500,
    remainingOrigin: "measured",
    openedAt: "2026-03-01",
  };

  it("is empty when the spool is what its events give", () => {
    expect(spoolDrift(same, { ...same })).toEqual([]);
  });

  it("names every field that differs, with the stored and the derived value", () => {
    const derived: SpoolEventState = {
      status: "sealed",
      remainingG: 400,
      remainingOrigin: "estimate",
      lastMeasuredAt: "2026-03-09",
      openedAt: null,
      moistureState: "Szárítva: 2026-03-02",
      lastDriedAt: null,
      lastDryTempC: null,
      lastDryHours: null,
    };
    const d = spoolDrift(same, derived);
    expect(d.map((x) => x.field)).toEqual(["status", "remainingG", "remainingOrigin", "lastMeasuredAt", "openedAt", "moistureState"]);
    expect(d.find((x) => x.field === "remainingG")).toEqual({ field: "remainingG", stored: 500, derived: 400 });
  });

  it("counts a moisture text of the same date in another language as equal, and one of another date or free text as a difference", () => {
    const dryHu = { ...BASE_EVENT_STATE, moistureState: "Szárítva: 2026-03-02" };
    const dryEn = { ...BASE_EVENT_STATE, moistureState: "Dried: 2026-03-02" };
    expect(spoolDrift(dryEn, dryHu)).toEqual([]);
    expect(spoolDrift({ ...BASE_EVENT_STATE, moistureState: "Dried: 2026-03-03" }, dryHu)).toHaveLength(1);
    expect(spoolDrift({ ...BASE_EVENT_STATE, moistureState: "kept in a box" }, dryHu)).toHaveLength(1);
    expect(spoolDrift({ ...BASE_EVENT_STATE, moistureState: null }, dryHu)).toHaveLength(1);
  });
});

// ---- the equivalence with the first version of addSpoolEvent --------------------------------------------------------------

/** A small seeded generator (mulberry32): the chains are random but every run draws the same ones. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A chain of events in non-decreasing date order (several on one day on purpose: the id decides there). */
function randomChain(seed: number, length: number): EventFacts[] {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  let day = 1;
  const out: EventFacts[] = [];
  for (let i = 0; i < length; i++) {
    day += Math.floor(r() * 3); // 0, 1 or 2 days later
    const at = `2026-04-${String(day).padStart(2, "0")}`;
    const type = pick(["measure", "print_use", "print_use", "status", "dry", "note"] as const);
    out.push(
      facts({
        type,
        at,
        remainingG: type === "measure" ? Math.round(r() * 1000) : null,
        usedG: type === "print_use" ? Math.round(r() * 300) : null,
        isEstimate: type === "measure" || type === "dry" || type === "note" ? r() < 0.3 : false,
        newStatus: type === "status" ? pick(["sealed", "open", "empty", "discarded"] as const) : null,
      }),
    );
  }
  return out;
}

const toInput = (e: EventFacts) => ({
  type: e.type,
  at: e.at,
  remainingG: e.remainingG === null ? "" : String(e.remainingG),
  usedG: e.usedG === null ? "" : String(e.usedG),
  isEstimate: e.isEstimate,
  dryTempC: "",
  dryHours: "",
  newStatus: e.newStatus ?? "",
  note: e.type === "print_use" ? "Print" : "",
});

const MANAGED = ["status", "remainingG", "remainingOrigin", "lastMeasuredAt", "openedAt", "moistureState"] as const;
const pickManaged = (s: SpoolEventState): Omit<SpoolEventState, "lastDriedAt" | "lastDryTempC" | "lastDryHours"> => ({
  status: s.status,
  remainingG: s.remainingG,
  remainingOrigin: s.remainingOrigin,
  lastMeasuredAt: s.lastMeasuredAt,
  openedAt: s.openedAt,
  moistureState: s.moistureState,
});

function readSpool(id: number) {
  const row = getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;
  return { row, state: pickManaged(row as unknown as SpoolEventState) };
}
function readEvents(spoolId: number) {
  return getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();
}

const noSpool = {
  status: "sealed",
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  moistureState: null,
  notes: null,
} as const;

describe("addSpoolEvent keeps the result of every chain recorded in order (oracle: the rules of the first version)", () => {
  const SEEDS = Array.from({ length: 40 }, (_, i) => 1000 + i);

  it.each([1000, null])(
    "spool with a full weight of %s g: after each of 40 random chains the spool and every event row equal the oracle's",
    (weight) => {
      const pid = createProfile(profile({ sku: `EQ-${weight}` }));
      for (const seed of SEEDS) {
        const chain = randomChain(seed, 14);
        const sp = addSpool(pid, { ...noSpool, initialWeightG: weight });
        let oracle: OracleSpool = { ...BASE_EVENT_STATE, initialWeightG: weight };
        const expectedRows: Snap[] = [];
        for (const ev of chain) {
          addSpoolEvent(sp.id, toInput(ev));
          const step = oracleStep(oracle, ev);
          oracle = step.spool;
          expectedRows.push(step.snap);
          // the spool equals the oracle after EVERY event, not only at the end
          expect(readSpool(sp.id).state).toEqual(pickManaged(oracle));
        }
        const rows = readEvents(sp.id);
        expect(rows.map((r) => ({ deltaG: r.deltaG, remainingG: r.remainingG, isEstimate: r.isEstimate }))).toEqual(expectedRows);
        // the shared replay of the whole list is the same as the row-by-row recording
        const replay = deriveSpoolState(
          BASE_EVENT_STATE,
          rows.map((r) => eventInputFromRow(r) as EventInput),
          ctxFor(weight),
        );
        expect(pickManaged(replay.state)).toEqual(readSpool(sp.id).state);
        expect(replay.events.map((e) => e.snapshot)).toEqual(expectedRows);
      }
    },
  );

  it("an in-order event continues from the CURRENT spool: a hand edit of the spool between two events is kept, as before", () => {
    const pid = createProfile(profile({ sku: "EQ-HAND" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-04-01", usedG: 100 })));
    // the owner corrects the remaining amount by hand (the spool form), outside the event list
    getDb().update(schema.spools).set({ remainingG: 400, remainingOrigin: "measured" }).where(eq(schema.spools.id, sp.id)).run();
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-04-02", usedG: 50 })));
    expect(readSpool(sp.id).state).toMatchObject({ remainingG: 350, remainingOrigin: "estimate" });
    const rows = readEvents(sp.id);
    expect(rows[1].remainingG).toBe(350);
    expect(rows[0].remainingG).toBe(900); // the first event keeps the snapshot it had
  });

  it("a status event keeps writing its audit line and the label note it always had", () => {
    const pid = createProfile(profile({ sku: "EQ-STATUS" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, { ...toInput(facts({ type: "status", at: "2026-04-01", newStatus: "open" })), note: "box 2" });
    expect(readEvents(sp.id)[0].note).toBe("Nyitott – box 2");
    const audits = getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entityId, sp.id)).all();
    expect(audits.some((a) => a.action === "status" && a.summary.includes("Bontatlan") && a.summary.includes("Nyitott"))).toBe(true);
  });
});

describe("a new event: at the END it is written as ever, BEFORE a stored one it needs the summary", () => {
  const BAD_CHANGE = (input: unknown) => ({ kind: "add", input }) as never;
  const plan = (id: number, e: EventFacts) => planSpoolEventChange(id, BAD_CHANGE(toInput(e)));
  const rowsOf = (id: number) => readEvents(id).map((r) => ({ at: r.at, deltaG: r.deltaG, remainingG: r.remainingG }));

  it("(a) at the end, on a spool whose fields the owner changed by hand: written on the CURRENT spool, hand edit kept", () => {
    const pid = createProfile(profile({ sku: "D2-A" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-04-01", usedG: 100 })));
    getDb()
      .update(schema.spools)
      .set({ remainingG: 400, remainingOrigin: "measured", notes: "mine" })
      .where(eq(schema.spools.id, sp.id))
      .run();
    expect(eventGoesLast(sp.id, toInput(facts({ type: "print_use", at: "2026-04-02", usedG: 50 })))).toBe(true);
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-04-02", usedG: 50 })));
    expect(readSpool(sp.id).state).toMatchObject({ remainingG: 350, remainingOrigin: "estimate" });
    expect(readSpool(sp.id).row.notes).toBe("mine");
  });

  it("(b) before a stored event: addSpoolEvent refuses and writes nothing; the plan writes nothing, shows the later events and the hand-edit warning, and the fingerprint stops the save", () => {
    const pid = createProfile(profile({ sku: "D2-B" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, toInput(facts({ type: "measure", at: "2026-05-10", remainingG: 600 })));
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-05-12", usedG: 50 })));
    getDb().update(schema.spools).set({ remainingG: 123 }).where(eq(schema.spools.id, sp.id)).run();
    const back = facts({ type: "print_use", at: "2026-05-01", usedG: 100 });
    expect(eventGoesLast(sp.id, toInput(back))).toBe(false);
    const before = { spool: readSpool(sp.id).row, rows: readEvents(sp.id), audits: getDb().select().from(schema.auditEvents).all().length };
    expect(() => addSpoolEvent(sp.id, toInput(back))).toThrow(/eventBackdated/);
    const p = plan(sp.id, back);
    expect({
      spool: readSpool(sp.id).row,
      rows: readEvents(sp.id),
      audits: getDb().select().from(schema.auditEvents).all().length,
    }).toEqual(before);
    expect(p.kind).toBe("add");
    expect(p.event).toMatchObject({ id: null, before: null });
    expect(p.snapshot.before).toBeNull();
    expect(p.snapshot.after).toEqual({ deltaG: -100, remainingG: 900, isEstimate: true });
    // the measurement that follows now has a change of -300 (it was null before)
    expect(p.laterEvents).toHaveLength(1);
    expect(p.laterEvents[0]).toMatchObject({ type: "measure", after: { deltaG: -300, remainingG: 600 } });
    expect(p.drift).toEqual(expect.arrayContaining([expect.objectContaining({ field: "remainingG", stored: 123 })]));
    // an event added meanwhile stops the save, nothing is written
    addSpoolEvent(sp.id, toInput(facts({ type: "note", at: "2026-05-20" })));
    const mid = { spool: readSpool(sp.id).row, rows: readEvents(sp.id) };
    expect(() => applySpoolEventChange(sp.id, BAD_CHANGE(toInput(back)), p.fingerprint)).toThrow(/eventPlanChanged/);
    expect({ spool: readSpool(sp.id).row, rows: readEvents(sp.id) }).toEqual(mid);
    // the confirmed save: the later events and the spool are recalculated by date, one audit line
    const fresh = plan(sp.id, back);
    applySpoolEventChange(sp.id, BAD_CHANGE(toInput(back)), fresh.fingerprint);
    const [measure, laterPrint, , backdated] = readEvents(sp.id);
    expect(backdated.remainingG).toBe(900);
    expect(measure.deltaG).toBe(-300);
    expect(laterPrint.remainingG).toBe(550);
    expect(readSpool(sp.id).state).toMatchObject({
      status: "open",
      remainingG: 550,
      remainingOrigin: "estimate",
      openedAt: "2026-05-01",
      lastMeasuredAt: "2026-05-10",
    });
    expect(
      getDb()
        .select()
        .from(schema.auditEvents)
        .where(eq(schema.auditEvents.entityId, sp.id))
        .all()
        .filter((a) => a.action === "event_add"),
    ).toHaveLength(1);
  });

  it("(c) on the same date the id decides: the new event has the higher id, so it goes last and is written as ever", () => {
    const pid = createProfile(profile({ sku: "D2-C" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, toInput(facts({ type: "print_use", at: "2026-06-01", usedG: 100 })));
    addSpoolEvent(sp.id, toInput(facts({ type: "measure", at: "2026-06-05", remainingG: 700 })));
    const sameDay = facts({ type: "print_use", at: "2026-06-05", usedG: 20 });
    expect(eventGoesLast(sp.id, toInput(sameDay))).toBe(true);
    addSpoolEvent(sp.id, toInput(sameDay));
    expect(rowsOf(sp.id)[2]).toEqual({ at: "2026-06-05", deltaG: -20, remainingG: 680 });
    // one day earlier than the last stored event is NOT last
    expect(eventGoesLast(sp.id, toInput(facts({ type: "note", at: "2026-06-04" })))).toBe(false);
  });

  it("an add plan is blocked while a stored status event cannot be read, and an invalid new event is refused", () => {
    const pid = createProfile(profile({ sku: "D2-D" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
    addSpoolEvent(sp.id, toInput(facts({ type: "status", at: "2026-07-10", newStatus: "open" })));
    getDb().update(schema.spoolEvents).set({ note: "hand written" }).where(eq(schema.spoolEvents.spoolId, sp.id)).run();
    const p = plan(sp.id, facts({ type: "measure", at: "2026-07-01", remainingG: 500 }));
    expect(p.blocked).toHaveLength(1);
    expect(() =>
      applySpoolEventChange(sp.id, BAD_CHANGE(toInput(facts({ type: "measure", at: "2026-07-01", remainingG: 500 }))), p.fingerprint),
    ).toThrow(/eventChangeBlocked/);
    expect(() => planSpoolEventChange(sp.id, BAD_CHANGE({ ...toInput(facts({ type: "measure", at: "2026-07-01" })) }))).toThrow();
    expect(readEvents(sp.id)).toHaveLength(1);
  });
});

describe("the managed fields", () => {
  it("are the six the base state names plus the three drying cache fields, and the base is the untouched, purchase-made spool", () => {
    expect(Object.keys(BASE_EVENT_STATE).sort()).toEqual([...MANAGED, "lastDriedAt", "lastDryTempC", "lastDryHours"].sort());
    expect(BASE_EVENT_STATE).toEqual({
      status: "sealed",
      remainingG: null,
      remainingOrigin: null,
      lastMeasuredAt: null,
      openedAt: null,
      moistureState: null,
      lastDriedAt: null,
      lastDryTempC: null,
      lastDryHours: null,
    });
    expect(Object.isFrozen(BASE_EVENT_STATE)).toBe(true);
  });
});
