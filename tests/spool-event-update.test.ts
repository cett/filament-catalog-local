import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { getDb, getSqlite, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, addSpoolEvent, applySpoolEventChange, planSpoolEventChange, updateSpool, type SpoolEventChange } from "@/server/stock";
import { profile } from "./helpers";

// Editing and deleting a spool event: the plan (read only), the application (one transaction, fingerprint) and the two promises
// of the issue: a corrected event gives what a rightly recorded one gives, and deleting an event undoes its effect.

const ev = (over: Record<string, unknown>) => ({
  type: "note",
  at: "2026-07-01",
  remainingG: "",
  usedG: "",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "",
  ...over,
});
const print = (at: string, usedG: number) => ev({ type: "print_use", at, usedG: String(usedG), note: "Tartó" });
const measure = (at: string, remainingG: number, isEstimate = false) =>
  ev({ type: "measure", at, remainingG: String(remainingG), isEstimate });
const status = (at: string, newStatus: string, note = "") => ev({ type: "status", at, newStatus, note });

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

let counter = 0;
/** A fresh spool (its own profile) with the given events recorded in order. */
function spoolWith(events: Record<string, unknown>[], weight: number | null = 1000) {
  const pid = createProfile(profile({ sku: `UP-${++counter}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: weight });
  for (const e of events) addSpoolEvent(sp.id, e as never);
  return { ...sp, pid };
}

const spoolRow = (id: number) => getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;
const eventRows = (spoolId: number) =>
  getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();
const managed = (id: number) => {
  const r = spoolRow(id);
  return {
    status: r.status,
    remainingG: r.remainingG,
    remainingOrigin: r.remainingOrigin,
    lastMeasuredAt: r.lastMeasuredAt,
    openedAt: r.openedAt,
    moistureState: r.moistureState,
  };
};
/** The visible content of the event rows, without the ids and the creation time. */
const content = (spoolId: number) =>
  eventRows(spoolId).map(({ type, at, deltaG, remainingG, isEstimate, dryTempC, dryHours, note }) => ({
    type,
    at,
    deltaG,
    remainingG,
    isEstimate,
    dryTempC,
    dryHours,
    note,
  }));
const auditRows = (spoolId: number) => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.entityId, spoolId)).all();
const searchText = (pid: number) =>
  (getSqlite().prepare("SELECT content FROM search_index WHERE profile_id = ?").get(pid) as { content: string } | undefined)?.content;
const everything = (id: number, pid: number) => ({
  spool: spoolRow(id),
  events: eventRows(id),
  audits: auditRows(id).length,
  search: searchText(pid),
});

const edit = (eventId: number, input: Record<string, unknown>): SpoolEventChange => ({ kind: "edit", eventId, input: input as never });
const del = (eventId: number): SpoolEventChange => ({ kind: "delete", eventId });
/** Plan and apply in the way the UI does: the fingerprint of the plan is the one the user confirmed. */
const run = (spoolId: number, change: SpoolEventChange) =>
  applySpoolEventChange(spoolId, change, planSpoolEventChange(spoolId, change).fingerprint);

// ---- the two promises of the issue -----------------------------------------------------------------------------------------

describe("a corrected event gives what a rightly recorded one gives", () => {
  it("a print recorded with the wrong amount, corrected, equals the chain recorded rightly (spool, snapshots, later estimates)", () => {
    const wrong = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 850), print("2026-07-03", 50)]);
    const right = spoolWith([print("2026-07-01", 120), measure("2026-07-02", 850), print("2026-07-03", 50)]);
    run(wrong.id, edit(eventRows(wrong.id)[0].id, print("2026-07-01", 120)));
    expect(content(wrong.id)).toEqual(content(right.id));
    expect(managed(wrong.id)).toEqual(managed(right.id));
  });

  it("holds for each event type: a corrected measurement, status, drying and note equal the rightly recorded chain", () => {
    const base = (mid: Record<string, unknown>) => [print("2026-07-01", 100), mid, print("2026-07-05", 40)];
    const cases: [Record<string, unknown>, Record<string, unknown>][] = [
      [measure("2026-07-02", 500), measure("2026-07-02", 650)],
      [status("2026-07-02", "open"), status("2026-07-02", "discarded", "cracked")],
      [
        ev({ type: "dry", at: "2026-07-02", dryTempC: "50", dryHours: "4" }),
        ev({ type: "dry", at: "2026-07-03", dryTempC: "55", dryHours: "6" }),
      ],
      [ev({ type: "note", at: "2026-07-02", note: "a" }), ev({ type: "note", at: "2026-07-02", note: "b" })],
    ];
    for (const [wrongMid, rightMid] of cases) {
      const wrong = spoolWith(base(wrongMid));
      const right = spoolWith(base(rightMid));
      run(wrong.id, edit(eventRows(wrong.id)[1].id, rightMid));
      expect(content(wrong.id)).toEqual(content(right.id));
      expect(managed(wrong.id)).toEqual(managed(right.id));
    }
  });
});

describe("deleting an event undoes its effect", () => {
  it("deleting a measurement gives back the earlier estimate: the later print is again counted from the print before", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 850), print("2026-07-03", 50)]);
    expect(eventRows(sp.id)[2].remainingG).toBe(800);
    run(sp.id, del(eventRows(sp.id)[1].id));
    const rows = eventRows(sp.id);
    expect(rows).toHaveLength(2);
    expect(rows[1].remainingG).toBe(850); // 900 - 50, not 850 - 50
    expect(managed(sp.id)).toMatchObject({ remainingG: 850, remainingOrigin: "estimate", lastMeasuredAt: null });
  });

  it.each([
    ["measure", measure("2026-07-09", 300)],
    ["print_use", print("2026-07-09", 80)],
    ["status", status("2026-07-09", "empty")],
    ["dry", ev({ type: "dry", at: "2026-07-09", dryTempC: "50", dryHours: "4" })],
    ["note", ev({ type: "note", at: "2026-07-09", note: "x" })],
  ])("deleting the last event (%s) gives back exactly the state before it", (_name, last) => {
    const withLast = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 700), last]);
    const without = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 700)]);
    run(withLast.id, del(eventRows(withLast.id)[2].id));
    expect(managed(withLast.id)).toEqual(managed(without.id));
    expect(content(withLast.id)).toEqual(content(without.id));
  });

  it("deleting the only event gives back the untouched spool", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    run(sp.id, del(eventRows(sp.id)[0].id));
    expect(managed(sp.id)).toEqual({
      status: "sealed",
      remainingG: null,
      remainingOrigin: null,
      lastMeasuredAt: null,
      openedAt: null,
      moistureState: null,
    });
  });

  it("a spool that carries the owner's own data keeps it after its events are gone", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    getDb().update(schema.spools).set({ notes: "my own note" }).where(eq(schema.spools.id, sp.id)).run();
    run(sp.id, del(eventRows(sp.id)[0].id));
    expect(spoolRow(sp.id).notes).toBe("my own note");
  });
});

// ---- chains, dates, types --------------------------------------------------------------------------------------------------

describe("the plan of a change in a mixed chain", () => {
  it("lists exactly the other events whose snapshot changes, with the old and the new values, in replay order", () => {
    const sp = spoolWith([
      print("2026-07-01", 100),
      measure("2026-07-02", 800),
      print("2026-07-03", 30),
      ev({ type: "note", at: "2026-07-04", note: "n" }),
    ]);
    const rows = eventRows(sp.id);
    // the first print becomes 150 g: the measurement (a measured 800) keeps its amount but not its change; the later print keeps its amount
    const plan = planSpoolEventChange(sp.id, edit(rows[0].id, print("2026-07-01", 150)));
    expect(plan.laterEvents.map((e) => e.id)).toEqual([rows[1].id]);
    expect(plan.laterEvents[0]).toMatchObject({
      type: "measure",
      before: { deltaG: -100, remainingG: 800 },
      after: { deltaG: -50, remainingG: 800 },
    });
    expect(plan.snapshot).toEqual({
      before: { deltaG: -100, remainingG: 900, isEstimate: true },
      after: { deltaG: -150, remainingG: 850, isEstimate: true },
    });
    // an edit that changes nothing visible to the others lists none
    expect(planSpoolEventChange(sp.id, edit(rows[3].id, ev({ type: "note", at: "2026-07-04", note: "other" }))).laterEvents).toEqual([]);
  });

  it("a date moved before another event reorders the replay: the date decides", () => {
    const sp = spoolWith([measure("2026-07-02", 500), print("2026-07-05", 100)]);
    const rows = eventRows(sp.id);
    expect(rows[1].remainingG).toBe(400);
    // the print moves to the day before the measurement: it counts from the full weight, the measurement overrides it
    run(sp.id, edit(rows[1].id, print("2026-07-01", 100)));
    const after = eventRows(sp.id);
    expect(after[0].deltaG).toBe(-400); // the measurement now follows a 900 g estimate
    expect(after[1].remainingG).toBe(900);
    expect(managed(sp.id)).toMatchObject({ remainingG: 500, remainingOrigin: "measured", lastMeasuredAt: "2026-07-02" });
  });

  it("two events on one date keep the order of their ids", () => {
    const sp = spoolWith([print("2026-07-02", 100), measure("2026-07-03", 600)]);
    const rows = eventRows(sp.id);
    // the measurement moves to the date of the print: same day, the print has the lower id and comes first
    run(sp.id, edit(rows[1].id, measure("2026-07-02", 600)));
    expect(eventRows(sp.id)[1].deltaG).toBe(-300);
    expect(managed(sp.id)).toMatchObject({ remainingG: 600, remainingOrigin: "measured" });
  });

  it("the type can be changed: a measurement becomes a print, a note becomes a drying, a print becomes a status event", () => {
    const sp = spoolWith([measure("2026-07-01", 700), ev({ type: "note", at: "2026-07-02", note: "n" }), print("2026-07-03", 10)]);
    const rows = eventRows(sp.id);
    run(sp.id, edit(rows[0].id, print("2026-07-01", 200)));
    expect(content(sp.id)[0]).toMatchObject({ type: "print_use", deltaG: -200, remainingG: 800, isEstimate: true });
    run(sp.id, edit(rows[1].id, ev({ type: "dry", at: "2026-07-02", dryTempC: "50", dryHours: "5" })));
    expect(managed(sp.id).moistureState).toBe("Szárítva: 2026-07-02");
    run(sp.id, edit(rows[2].id, status("2026-07-03", "empty", "gone")));
    expect(content(sp.id)[2]).toMatchObject({ type: "status", note: "Kiürült – gone", remainingG: 0 });
    expect(managed(sp.id)).toMatchObject({ status: "empty", remainingG: 0, remainingOrigin: "measured" });
  });

  it("an event that stopped being a drying takes the moisture note away", () => {
    const sp = spoolWith([ev({ type: "dry", at: "2026-07-02", dryTempC: "50", dryHours: "5" })]);
    expect(managed(sp.id).moistureState).toBe("Szárítva: 2026-07-02");
    run(sp.id, edit(eventRows(sp.id)[0].id, ev({ type: "note", at: "2026-07-02", note: "not dried after all" })));
    expect(managed(sp.id).moistureState).toBeNull();
  });
});

// ---- the plan writes nothing, and the application does what the plan says ---------------------------------------------------

describe("the plan reads and never writes", () => {
  it("leaves the spool, the events, the audit trail and the search index exactly as they were (edit and delete)", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 600)]);
    const before = everything(sp.id, sp.pid);
    const rows = eventRows(sp.id);
    planSpoolEventChange(sp.id, edit(rows[0].id, print("2026-07-01", 300)));
    planSpoolEventChange(sp.id, del(rows[1].id));
    expect(everything(sp.id, sp.pid)).toEqual(before);
  });
});

describe("what the summary shows is what the save writes", () => {
  it("the fields, the changed event's snapshot and the list of later events are exactly what is stored afterwards", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 800), print("2026-07-03", 30), status("2026-07-04", "open")]);
    const rows = eventRows(sp.id);
    const change = edit(rows[0].id, print("2026-07-01", 175));
    const plan = planSpoolEventChange(sp.id, change);
    const applied = applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(applied).toEqual(plan);
    const now = managed(sp.id) as Record<string, unknown>;
    for (const f of plan.fields) expect(now[f.field]).toEqual(f.after);
    const stored = new Map(eventRows(sp.id).map((r) => [r.id, r]));
    expect(stored.get(rows[0].id)).toMatchObject(plan.snapshot.after!);
    for (const l of plan.laterEvents) expect(stored.get(l.id)).toMatchObject(l.after);
    // an event that the plan does not list kept its snapshot
    const listed = new Set([rows[0].id, ...plan.laterEvents.map((l) => l.id)]);
    for (const r of rows.filter((x) => !listed.has(x.id)))
      expect(stored.get(r.id)).toMatchObject({ deltaG: r.deltaG, remainingG: r.remainingG });
  });

  it("the delete plan: the event is gone, no snapshot of its own, every field listed with its change flag", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 800)]);
    const rows = eventRows(sp.id);
    const plan = planSpoolEventChange(sp.id, del(rows[1].id));
    expect(plan.kind).toBe("delete");
    expect(plan.event.after).toBeNull();
    expect(plan.snapshot.after).toBeNull();
    expect(plan.fields.map((f) => f.field)).toEqual([
      "status",
      "remainingG",
      "remainingOrigin",
      "lastMeasuredAt",
      "openedAt",
      "moistureState",
    ]);
    expect(plan.fields.find((f) => f.field === "remainingG")).toEqual({ field: "remainingG", before: 800, after: 900, changed: true });
    expect(plan.fields.find((f) => f.field === "status")).toMatchObject({ before: "open", after: "open", changed: false });
  });

  it("an edit that changes nothing writes the same values (and still audits)", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    const before = content(sp.id);
    run(sp.id, edit(eventRows(sp.id)[0].id, print("2026-07-01", 100)));
    expect(content(sp.id)).toEqual(before);
    expect(auditRows(sp.id).some((a) => a.action === "event_edit")).toBe(true);
  });
});

// ---- the hand-edit warning (drift) ------------------------------------------------------------------------------------------

describe("the warning about a spool that was edited by hand", () => {
  it("is empty when the event list explains the spool", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 700)]);
    expect(planSpoolEventChange(sp.id, del(eventRows(sp.id)[1].id)).drift).toEqual([]);
  });

  it("names the field the owner changed by hand with the stored value and the value the save writes, and the save overwrites it", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    getDb().update(schema.spools).set({ remainingG: 333, remainingOrigin: "measured" }).where(eq(schema.spools.id, sp.id)).run();
    const change = edit(eventRows(sp.id)[0].id, print("2026-07-01", 120));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift).toEqual(
      expect.arrayContaining([
        { field: "remainingG", stored: 333, after: 880 },
        { field: "remainingOrigin", stored: "measured", after: "estimate" },
      ]),
    );
    expect(plan.drift).toHaveLength(2);
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ remainingG: 880, remainingOrigin: "estimate" });
  });

  it("flags a spool that was entered by hand in a state the base does not describe (an open spool with one event)", () => {
    const pid = createProfile(profile({ sku: `UP-${++counter}` }));
    const sp = addSpool(pid, {
      ...noSpool,
      initialWeightG: 1000,
      status: "open",
      openedAt: "2026-01-01",
      remainingG: 500,
      remainingOrigin: "measured",
    });
    addSpoolEvent(sp.id, ev({ type: "note", at: "2026-07-01", note: "hello" }) as never);
    const plan = planSpoolEventChange(sp.id, del(eventRows(sp.id)[0].id));
    // the status and the opening date typed in by hand stay: the note changes neither of them, so the replay agrees with the stored value
    expect(plan.drift.map((d) => d.field).sort()).toEqual(["remainingG", "remainingOrigin"]);
    expect(plan.fields.find((f) => f.field === "status")).toMatchObject({ before: "open", after: "open", changed: false });
  });

  it("does not warn about a drying text that was written in the other language", () => {
    const sp = spoolWith([ev({ type: "dry", at: "2026-07-02", dryTempC: "50", dryHours: "5" })]);
    getDb().update(schema.spools).set({ moistureState: "Dried: 2026-07-02" }).where(eq(schema.spools.id, sp.id)).run();
    expect(planSpoolEventChange(sp.id, del(eventRows(sp.id)[0].id)).drift.map((d) => d.field)).not.toContain("moistureState");
  });
});

// ---- the fingerprint -------------------------------------------------------------------------------------------------------

describe("the fingerprint stops a save that is not what the user saw", () => {
  const setup = () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 800), print("2026-07-03", 30)]);
    const rows = eventRows(sp.id);
    const change = edit(rows[0].id, print("2026-07-01", 150));
    return { sp, rows, change, fingerprint: planSpoolEventChange(sp.id, change).fingerprint };
  };
  const refused = (sp: { id: number; pid: number }, change: SpoolEventChange, fingerprint: string) => {
    const before = everything(sp.id, sp.pid);
    expect(() => applySpoolEventChange(sp.id, change, fingerprint)).toThrow(AppError);
    try {
      applySpoolEventChange(sp.id, change, fingerprint);
    } catch (e) {
      expect((e as AppError).key).toBe("stock.error.eventPlanChanged");
    }
    expect(everything(sp.id, sp.pid)).toEqual(before);
  };

  it("is the same for the same state and input, and differs for another input or another event", () => {
    const { sp, rows, change, fingerprint } = setup();
    expect(planSpoolEventChange(sp.id, change).fingerprint).toBe(fingerprint);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(planSpoolEventChange(sp.id, edit(rows[0].id, print("2026-07-01", 151))).fingerprint).not.toBe(fingerprint);
    expect(planSpoolEventChange(sp.id, del(rows[0].id)).fingerprint).not.toBe(fingerprint);
  });

  it("applies when nothing changed since the summary", () => {
    const { sp, change, fingerprint } = setup();
    expect(() => applySpoolEventChange(sp.id, change, fingerprint)).not.toThrow();
  });

  it("refuses a wrong or empty fingerprint and writes nothing", () => {
    const { sp, change } = setup();
    refused(sp, change, "0".repeat(64));
    refused(sp, change, "");
  });

  it("refuses when an event was added after the summary", () => {
    const { sp, change, fingerprint } = setup();
    addSpoolEvent(sp.id, print("2026-07-09", 5) as never);
    refused(sp, change, fingerprint);
  });

  it("refuses when another event was edited after the summary", () => {
    const { sp, rows, change, fingerprint } = setup();
    run(sp.id, edit(rows[2].id, print("2026-07-03", 31)));
    refused(sp, change, fingerprint);
  });

  it("refuses when another event was deleted after the summary", () => {
    const { sp, rows, change, fingerprint } = setup();
    run(sp.id, del(rows[2].id));
    refused(sp, change, fingerprint);
  });

  it("refuses when the spool was edited by hand after the summary", () => {
    const { sp, change, fingerprint } = setup();
    getDb().update(schema.spools).set({ remainingG: 12 }).where(eq(schema.spools.id, sp.id)).run();
    refused(sp, change, fingerprint);
  });

  it("refuses to save a plan twice: the second save of the same summary finds the events changed", () => {
    const { sp, change, fingerprint } = setup();
    applySpoolEventChange(sp.id, change, fingerprint);
    refused(sp, change, fingerprint);
  });

  it("refuses a delete whose event is already gone (not found, nothing written)", () => {
    const { sp, rows } = setup();
    const change = del(rows[2].id);
    const fp = planSpoolEventChange(sp.id, change).fingerprint;
    run(sp.id, del(rows[2].id));
    expect(() => applySpoolEventChange(sp.id, change, fp)).toThrow(AppError);
  });
});

// ---- events whose status cannot be read -------------------------------------------------------------------------------------

describe("a status event whose status cannot be read is never guessed", () => {
  const unreadable = () => {
    const sp = spoolWith([status("2026-07-01", "open"), print("2026-07-02", 100), measure("2026-07-03", 700)]);
    const rows = eventRows(sp.id);
    getDb().update(schema.spoolEvents).set({ note: "hand written" }).where(eq(schema.spoolEvents.id, rows[0].id)).run();
    return { sp, rows };
  };

  it("blocks a change to ANOTHER event: the plan names the unreadable one, and the save refuses", () => {
    const { sp, rows } = unreadable();
    const change = edit(rows[1].id, print("2026-07-02", 150));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.blocked).toEqual([{ reason: "statusUnknown", eventIds: [rows[0].id] }]);
    const before = everything(sp.id, sp.pid);
    try {
      applySpoolEventChange(sp.id, change, plan.fingerprint);
      expect.unreachable();
    } catch (e) {
      expect((e as AppError).key).toBe("stock.error.eventChangeBlocked");
    }
    expect(everything(sp.id, sp.pid)).toEqual(before);
  });

  it("does not block editing the unreadable event itself: the owner states the status, and deleting it is allowed too", () => {
    const { sp, rows } = unreadable();
    expect(planSpoolEventChange(sp.id, edit(rows[0].id, status("2026-07-01", "open"))).blocked).toEqual([]);
    run(sp.id, edit(rows[0].id, status("2026-07-01", "open", "fixed")));
    expect(eventRows(sp.id)[0].note).toBe("Nyitott – fixed");
    const second = unreadable();
    expect(planSpoolEventChange(second.sp.id, del(second.rows[0].id)).blocked).toEqual([]);
    run(second.sp.id, del(second.rows[0].id));
    expect(eventRows(second.sp.id)).toHaveLength(2);
  });

  it("reads a status event recorded in the other language, and writes it back with the label of the CURRENT language, same format", () => {
    setSetting("language", "en");
    let sp: ReturnType<typeof spoolWith>;
    try {
      sp = spoolWith([status("2026-07-01", "open", "box – 2"), print("2026-07-02", 100)]);
    } finally {
      setSetting("language", "hu");
    }
    const rows = eventRows(sp.id);
    expect(rows[0].note).toBe("Open – box – 2"); // recorded in English, the note itself holds the separator
    // readable now that the app speaks Hungarian: nothing is blocked, and an edit of the print leaves the status note alone
    expect(planSpoolEventChange(sp.id, edit(rows[1].id, print("2026-07-02", 150))).blocked).toEqual([]);
    run(sp.id, edit(rows[1].id, print("2026-07-02", 150)));
    expect(eventRows(sp.id)[0].note).toBe("Open – box – 2");
    // the editor gets only the user's part, the save writes the Hungarian label in the same "label – note" format
    run(sp.id, edit(rows[0].id, status("2026-07-01", "open", "box – 2")));
    expect(eventRows(sp.id)[0].note).toBe("Nyitott – box – 2");
    // an empty note: the label alone
    run(sp.id, edit(rows[0].id, status("2026-07-01", "empty")));
    expect(eventRows(sp.id)[0].note).toBe("Kiürült");
  });

  it("a delete of the unreadable event is blocked while ANOTHER unreadable status event stays, and allowed when it is the last one", () => {
    const sp = spoolWith([status("2026-07-01", "open"), status("2026-07-02", "empty"), print("2026-07-03", 10)]);
    const rows = eventRows(sp.id);
    for (const r of rows.slice(0, 2))
      getDb().update(schema.spoolEvents).set({ note: "hand written" }).where(eq(schema.spoolEvents.id, r.id)).run();
    const first = planSpoolEventChange(sp.id, del(rows[0].id));
    expect(first.blocked).toEqual([{ reason: "statusUnknown", eventIds: [rows[1].id] }]);
    expect(() => applySpoolEventChange(sp.id, del(rows[0].id), first.fingerprint)).toThrow(AppError);
    expect(eventRows(sp.id)).toHaveLength(3);
    // while two stay unreadable the replay cannot be done at all: editing either one is blocked too, each names the OTHER
    const second = planSpoolEventChange(sp.id, edit(rows[1].id, status("2026-07-02", "empty")));
    expect(second.blocked).toEqual([{ reason: "statusUnknown", eventIds: [rows[0].id] }]);
    // with only one unreadable event left, it can be deleted
    getDb().update(schema.spoolEvents).set({ note: "Kiürült" }).where(eq(schema.spoolEvents.id, rows[1].id)).run();
    run(sp.id, del(rows[0].id));
    expect(eventRows(sp.id)).toHaveLength(2);
  });

  it("shows the unreadable event with no status in the summary instead of inventing one", () => {
    const { sp, rows } = unreadable();
    const plan = planSpoolEventChange(sp.id, del(rows[0].id));
    expect(plan.event.before).toMatchObject({ type: "status", newStatus: null, note: "hand written" });
  });
});

// ---- input, ownership and errors --------------------------------------------------------------------------------------------

describe("input and ownership", () => {
  it("an edit goes through the same validation as a new event: a measurement without an amount is refused and nothing is written", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    const before = everything(sp.id, sp.pid);
    expect(() => planSpoolEventChange(sp.id, edit(eventRows(sp.id)[0].id, ev({ type: "measure", at: "2026-07-01" })))).toThrow(ZodError);
    expect(() =>
      planSpoolEventChange(sp.id, edit(eventRows(sp.id)[0].id, ev({ type: "print_use", at: "not a date", usedG: "1" }))),
    ).toThrow(ZodError);
    expect(() => planSpoolEventChange(sp.id, edit(eventRows(sp.id)[0].id, ev({ type: "status", at: "2026-07-01" })))).toThrow(ZodError);
    expect(everything(sp.id, sp.pid)).toEqual(before);
  });

  it("an unknown spool and an unknown event are errors", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    expect(() => planSpoolEventChange(987654, del(1))).toThrow(AppError);
    expect(() => planSpoolEventChange(sp.id, del(987654))).toThrow(AppError);
    expect(() => planSpoolEventChange(sp.id, edit(987654, print("2026-07-01", 1)))).toThrow(AppError);
  });

  it("an event of ANOTHER spool cannot be reached through this spool, in the plan or in the save", () => {
    const mine = spoolWith([print("2026-07-01", 100)]);
    const other = spoolWith([print("2026-07-01", 100)]);
    const foreign = eventRows(other.id)[0].id;
    const before = everything(other.id, other.pid);
    expect(() => planSpoolEventChange(mine.id, del(foreign))).toThrow(AppError);
    expect(() => applySpoolEventChange(mine.id, edit(foreign, print("2026-07-01", 1)), "x")).toThrow(AppError);
    expect(everything(other.id, other.pid)).toEqual(before);
  });
});

// ---- audit, search index, atomicity -----------------------------------------------------------------------------------------

describe("the audit trail, the search index and the transaction", () => {
  it("an edit writes one audit line with the old and the new event; a delete writes one with the old event", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 800)]);
    const rows = eventRows(sp.id);
    const planned = auditRows(sp.id).length;
    run(sp.id, edit(rows[0].id, print("2026-07-01", 140)));
    const editLine = auditRows(sp.id).filter((a) => a.action === "event_edit");
    expect(auditRows(sp.id)).toHaveLength(planned + 1);
    expect(editLine).toHaveLength(1);
    expect(editLine[0].summary).toContain(spoolRow(sp.id).code);
    expect(editLine[0].summary).toContain("-100 g");
    expect(editLine[0].summary).toContain("-140 g");
    run(sp.id, del(rows[1].id));
    const delLine = auditRows(sp.id).filter((a) => a.action === "event_delete");
    expect(delLine).toHaveLength(1);
    expect(delLine[0].summary).toContain("800 g");
  });

  it("a refused save writes no audit line", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    const n = auditRows(sp.id).length;
    expect(() => applySpoolEventChange(sp.id, del(eventRows(sp.id)[0].id), "wrong")).toThrow(AppError);
    expect(auditRows(sp.id)).toHaveLength(n);
  });

  it("rebuilds the search index of the profile on a save (an emptied index row comes back), and not on a plan", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    getSqlite().prepare("DELETE FROM search_index WHERE profile_id = ?").run(sp.pid);
    planSpoolEventChange(sp.id, del(eventRows(sp.id)[0].id));
    expect(searchText(sp.pid)).toBeUndefined();
    run(sp.id, del(eventRows(sp.id)[0].id));
    expect(searchText(sp.pid)).toContain(spoolRow(sp.id).code);
  });

  it("is one transaction: when the audit write fails, the event, its snapshots and the spool are rolled back", () => {
    const sp = spoolWith([print("2026-07-01", 100), measure("2026-07-02", 800)]);
    const rows = eventRows(sp.id);
    const change = edit(rows[0].id, print("2026-07-01", 300));
    const fingerprint = planSpoolEventChange(sp.id, change).fingerprint;
    const before = everything(sp.id, sp.pid);
    getSqlite().exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'audit down'); END;");
    try {
      expect(() => applySpoolEventChange(sp.id, change, fingerprint)).toThrow(/audit down/);
    } finally {
      getSqlite().exec("DROP TRIGGER fail_audit");
    }
    expect(everything(sp.id, sp.pid)).toEqual(before);
  });

  it("does not touch the owner's own fields of the spool (code, place, storage, notes, weight, received)", () => {
    const sp = spoolWith([print("2026-07-01", 100)]);
    updateSpool(sp.id, {
      ...noSpool,
      status: "open",
      initialWeightG: 1000,
      remainingG: 900,
      remainingOrigin: "estimate",
      openedAt: "2026-07-01",
      location: "shelf",
      storageMethod: "box",
      notes: "mine",
      receivedAt: "2026-06-01",
    } as never);
    const own = (id: number) => {
      const r = spoolRow(id);
      return [r.code, r.location, r.storageMethod, r.notes, r.initialWeightG, r.receivedAt, r.profileId, r.purchaseItemId, r.isDemo];
    };
    const before = own(sp.id);
    run(sp.id, del(eventRows(sp.id)[0].id));
    expect(own(sp.id)).toEqual(before);
  });
});

// ---- an opening date entered by hand -----------------------------------------------------------------------------------------
// The replay sets the opening date to the first print_use, so a spool whose opening date was typed in (not produced by an event)
// would get the print's date as soon as any event of it is edited. The stored value is kept when the replay before and after
// the change agree on it, and the spool is not sealed.

/** A spool with the events recorded in order, then its opening date set by hand (the way the spool form stores it). */
function spoolOpenedByHand(events: Record<string, unknown>[], openedAt: string) {
  const sp = spoolWith(events);
  getDb().update(schema.spools).set({ status: "open", openedAt }).where(eq(schema.spools.id, sp.id)).run();
  return sp;
}

describe("an opening date entered by hand survives a change of another event", () => {
  it("editing a drying keeps the opening date typed in by hand, and the preview says the same", () => {
    const sp = spoolOpenedByHand(
      [print("2026-02-01", 100), ev({ type: "dry", at: "2026-02-02", dryTempC: "50", dryHours: "5" })],
      "2026-01-10",
    );
    const change = edit(eventRows(sp.id)[1].id, ev({ type: "dry", at: "2026-02-02", dryTempC: "60", dryHours: "5" }));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift.map((d) => d.field)).not.toContain("openedAt");
    expect(plan.fields.find((f) => f.field === "openedAt")).toMatchObject({ before: "2026-01-10", after: "2026-01-10", changed: false });
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "open", openedAt: "2026-01-10" });
  });

  it("a status typed in by hand (open, with no print) stays through an edit of a drying, and the preview shows no change", () => {
    const sp = spoolOpenedByHand([ev({ type: "dry", at: "2026-02-02", dryTempC: "50", dryHours: "5" })], "2026-01-10");
    const change = edit(eventRows(sp.id)[0].id, ev({ type: "dry", at: "2026-02-02", dryTempC: "60", dryHours: "5" }));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift).toEqual([]);
    expect(plan.fields.find((f) => f.field === "status")).toMatchObject({ after: "open", changed: false });
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "open", openedAt: "2026-01-10" });
  });

  it("a status typed in by hand (open, with no opening date) stays open with no date through an edit of a drying", () => {
    const sp = spoolWith([ev({ type: "dry", at: "2026-02-02", dryTempC: "50", dryHours: "5" })]);
    getDb().update(schema.spools).set({ status: "open", openedAt: null }).where(eq(schema.spools.id, sp.id)).run();
    const change = edit(eventRows(sp.id)[0].id, ev({ type: "dry", at: "2026-02-02", dryTempC: "60", dryHours: "5" }));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift).toEqual([]);
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "open", openedAt: null });
  });

  it("a discarded spool with a print stays discarded, with its opening date, through an edit of a drying", () => {
    const sp = spoolWith([print("2026-02-01", 100), ev({ type: "dry", at: "2026-02-02", dryTempC: "50", dryHours: "5" })]);
    getDb().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, sp.id)).run();
    const change = edit(eventRows(sp.id)[1].id, ev({ type: "dry", at: "2026-02-02", dryTempC: "60", dryHours: "5" }));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift).toEqual([]);
    expect(plan.fields.find((f) => f.field === "status")).toMatchObject({ after: "discarded", changed: false });
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "discarded", openedAt: "2026-02-01" });
  });

  it("control: a discarded spool whose status event is edited from open to empty takes the new status", () => {
    const sp = spoolWith([print("2026-02-01", 100), status("2026-02-03", "open")]);
    getDb().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, sp.id)).run();
    const change = edit(eventRows(sp.id)[1].id, status("2026-02-03", "empty"));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.fields.find((f) => f.field === "status")).toMatchObject({ after: "empty", changed: true });
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "empty" });
  });

  it("a stored sealed state with no opening date is not kept: the replay's date is written and reported as drift", () => {
    const sp = spoolWith([print("2026-02-01", 100), ev({ type: "dry", at: "2026-02-02", dryTempC: "50", dryHours: "5" })]);
    getDb().update(schema.spools).set({ status: "sealed", openedAt: null }).where(eq(schema.spools.id, sp.id)).run();
    const change = edit(eventRows(sp.id)[1].id, ev({ type: "dry", at: "2026-02-02", dryTempC: "60", dryHours: "5" }));
    const plan = planSpoolEventChange(sp.id, change);
    expect(plan.drift.map((d) => d.field)).toContain("openedAt");
    applySpoolEventChange(sp.id, change, plan.fingerprint);
    expect(managed(sp.id)).toMatchObject({ status: "open", openedAt: "2026-02-01" });
  });

  it("editing the date of the first opening event still moves the opening date", () => {
    const sp = spoolOpenedByHand([print("2026-02-01", 100), print("2026-02-05", 50)], "2026-01-10");
    run(sp.id, edit(eventRows(sp.id)[0].id, print("2026-02-03", 100)));
    expect(managed(sp.id)).toMatchObject({ status: "open", openedAt: "2026-02-03" });
  });

  it("deleting the only opening event brings the spool back to sealed, and the typed date does not survive it", () => {
    const sp = spoolOpenedByHand([print("2026-02-01", 100)], "2026-01-10");
    run(sp.id, del(eventRows(sp.id)[0].id));
    expect(managed(sp.id)).toMatchObject({ status: "sealed", openedAt: null });
  });
});
