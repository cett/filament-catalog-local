import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  addSpoolAction,
  addSpoolEventAction,
  applySpoolEventChangeAction,
  deleteSpoolAction,
  previewSpoolEventChangeAction,
  updateSpoolAction,
} from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, eventNeedsReview, recordSpoolEvent, spoolIdByCode } from "@/server/stock";
import { changeText } from "@/server/spool-event-form";
import { newProfile, newSpool, noSpool, spoolState } from "./capabilities-helpers";

// PARITY of the spool capabilities with the server actions: the same scenario runs once through the form action and once through
// the capability (on a twin spool), and the stored state must come out identical. A rule that lives in only one of the two routes
// shows up as a difference here. The error texts are compared too: the capability's message is the action's flash message.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const call = (name: string, input: unknown) => execute(getCapability(name)!, input, ctx);

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};

/** What an action did: the redirect it threw (if any) and the value it returned (if any). */
async function outcome<T>(run: () => Promise<T>): Promise<{ redirect: string | null; value: T | null }> {
  try {
    return { redirect: null, value: await run() };
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (!m) throw e;
    return { redirect: m[1], value: null };
  }
}
const flash = (redirect: string | null, kind: "ok" | "err") => {
  const m = new RegExp(`[?&]${kind}=([^&#]*)`).exec(redirect ?? "");
  return m ? decodeURIComponent(m[1]) : null;
};

const value = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(true);
  return (r as { ok: true; value: unknown }).value;
};
const errorOf = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string; details?: unknown } }).error;
};

/** A plan without its fingerprint: the fingerprint covers the input as it was typed ("650" on the form, 650 in JSON). */
const planOf = (p: unknown) => {
  const { fingerprint, ...rest } = p as { fingerprint: string };
  expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
  return rest;
};

/** A full event input, empty: a test names only what it needs. */
const ev = (over: Record<string, unknown>) => ({
  type: "measure",
  at: "2026-04-01",
  remainingG: null,
  usedG: null,
  isEstimate: false,
  dryTempC: null,
  dryHours: null,
  newStatus: null,
  note: null,
  printNote: null,
  printFailed: false,
  ...over,
});
const eventIds = (spoolId: number) =>
  getDb()
    .select()
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, spoolId))
    .all()
    .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)
    .map((e) => e.id);
const spoolsOf = (pid: number) => getDb().select().from(schema.spools).where(eq(schema.spools.profileId, pid)).all();

/** Two spools with the same history: one for the action route, one for the capability route. */
function twins(events: Record<string, unknown>[] = [], over: Partial<typeof noSpool> = {}) {
  const make = () => {
    const s = newSpool({ initialWeightG: 1000, ...over });
    for (const e of events) addSpoolEvent(s.id, ev(e) as never);
    return s;
  };
  return { a: make(), b: make() };
}

describe("spool_add", () => {
  it("stores the same spool as the add form, for every field", async () => {
    const [pa, pb] = [newProfile(), newProfile()];
    const done = await outcome(() =>
      addSpoolAction(
        form({
          profileId: String(pa),
          status: "open",
          initialWeightG: "1000",
          remainingG: "812,5",
          remainingOrigin: "measured",
          receivedAt: "2026-03-01",
          openedAt: "2026-03-05",
          location: "Shelf A",
          storageMethod: "box",
          moistureState: "dry",
          notes: "first",
        }),
      ),
    );
    expect(flash(done.redirect, "ok")).toBeTruthy();
    const r = value(
      await call("spool_add", {
        profile_id: pb,
        status: "open",
        initial_weight_g: 1000,
        remaining_g: 812.5,
        remaining_origin: "measured",
        received_at: "2026-03-01",
        opened_at: "2026-03-05",
        location: "Shelf A",
        storage_method: "box",
        moisture_state: "dry",
        notes: "first",
      }),
    ) as { id: number; code: string };
    const a = spoolsOf(pa)[0];
    expect(a.remainingG).toBe(812.5);
    expect(a.status).toBe("open");
    expect(spoolState(r.id)).toEqual(spoolState(a.id));
    expect(r.code).toMatch(/^FC-\d{4}$/);
    expect(spoolIdByCode(r.code)).toBe(r.id);
  });

  it("applies the same defaults when only the profile is given (sealed, no weights, remaining origin empty)", async () => {
    const [pa, pb] = [newProfile(), newProfile()];
    await outcome(() => addSpoolAction(form({ profileId: String(pa) })));
    const r = value(await call("spool_add", { profile_id: pb })) as { id: number };
    expect(spoolsOf(pa)[0].status).toBe("sealed");
    expect(spoolState(r.id)).toEqual(spoolState(spoolsOf(pa)[0].id));
  });

  it("a remaining weight with no origin is an estimate, as on the form", async () => {
    const r = value(await call("spool_add", { profile_id: newProfile(), remaining_g: 400 })) as { id: number };
    expect(spoolState(r.id).spool?.remainingOrigin).toBe("estimate");
  });

  it("refuses an out-of-range weight with the same text the form shows, and stores nothing", async () => {
    const [pa, pb] = [newProfile(), newProfile()];
    const done = await outcome(() => addSpoolAction(form({ profileId: String(pa), initialWeightG: "99999" })));
    const err = errorOf(await call("spool_add", { profile_id: pb, initial_weight_g: 99999 }));
    expect(err.code).toBe("invalid_input");
    expect(flash(done.redirect, "err")).toBe((err.details as { message: string }[])[0].message);
    expect(spoolsOf(pa)).toHaveLength(0);
    expect(spoolsOf(pb)).toHaveLength(0);
  });

  it("an unknown profile is not_found and writes nothing (the form could never send one)", async () => {
    const before = getDb().select().from(schema.spools).all().length;
    const err = errorOf(await call("spool_add", { profile_id: 424242 }));
    expect(err.code).toBe("not_found");
    expect(getDb().select().from(schema.spools).all().length).toBe(before);
  });

  it("an unknown field is refused (a misspelt weight is not silently dropped)", async () => {
    const pid = newProfile();
    expect(errorOf(await call("spool_add", { profile_id: pid, initial_weigth_g: 900 })).code).toBe("invalid_input");
    expect(spoolsOf(pid)).toHaveLength(0);
  });
});

describe("spool_update", () => {
  it("stores the same state as the edit form, and a field that is not given is cleared (the form replaces the record)", async () => {
    const { a, b } = twins([], { notes: "keep me", location: "Old" });
    await outcome(() =>
      updateSpoolAction(
        form({ profileId: String(a.pid), spoolId: String(a.id), status: "open", initialWeightG: "1000", location: "Rack" }),
      ),
    );
    value(await call("spool_update", { spool_code: b.code, status: "open", initial_weight_g: 1000, location: "Rack" }));
    expect(spoolState(b.id)).toEqual(spoolState(a.id));
    expect(spoolState(b.id).spool).toMatchObject({ notes: null, location: "Rack", status: "open" });
  });

  it("writes the status audit line the form writes, and the opening date of a first opening", async () => {
    const { a, b } = twins();
    await outcome(() =>
      updateSpoolAction(form({ profileId: String(a.pid), spoolId: String(a.id), status: "open", initialWeightG: "1000" })),
    );
    value(await call("spool_update", { spool_code: b.code, status: "open", initial_weight_g: 1000 }));
    expect(spoolState(b.id).audit.map((x) => x.action)).toEqual(["create", "status"]);
    expect(spoolState(b.id)).toEqual(spoolState(a.id));
    expect(spoolState(b.id).spool?.openedAt).toBeTruthy();
  });

  it("an unknown code is not_found, an invalid value is invalid_input, and nothing changes", async () => {
    const s = newSpool({ location: "Same" });
    expect(errorOf(await call("spool_update", { spool_code: "FC-9999" })).code).toBe("not_found");
    expect(errorOf(await call("spool_update", { spool_code: s.code, initial_weight_g: -1 })).code).toBe("invalid_input");
    expect(spoolState(s.id).spool?.location).toBe("Same");
  });
});

describe("spool_delete", () => {
  it("removes the spool, its events and writes the same audit lines as the delete button", async () => {
    const { a, b } = twins([{ at: "2026-04-01", remainingG: 900 }]);
    await outcome(() => deleteSpoolAction(form({ profileId: String(a.pid), spoolId: String(a.id) })));
    value(await call("spool_delete", { spool_code: b.code, confirm: true }));
    expect(spoolState(b.id)).toEqual(spoolState(a.id));
    expect(spoolState(b.id).spool).toBeNull();
    expect(spoolState(b.id).events).toEqual([]);
    expect(spoolState(b.id).audit.map((x) => x.action)).toEqual(["create", "delete"]);
  });

  it("without confirm it removes nothing, and says which spool it would remove", async () => {
    const s = newSpool();
    const err = errorOf(await call("spool_delete", { spool_code: s.code }));
    expect(err.code).toBe("confirm_required");
    expect(err.message).toContain(s.code);
    expect(spoolState(s.id).spool).not.toBeNull();
  });

  it("a spool that is gone is not_found, not a silent success", async () => {
    const s = newSpool();
    value(await call("spool_delete", { spool_code: s.code, confirm: true }));
    expect(errorOf(await call("spool_delete", { spool_code: s.code, confirm: true })).code).toBe("not_found");
  });
});

describe("spool_event_add", () => {
  const addForm = (t: { a: { pid: number; id: number } }, f: Record<string, string>) =>
    outcome(() => addSpoolEventAction(form({ profileId: String(t.a.pid), spoolId: String(t.a.id), ...f })));

  it("a measure, a drying and a status change store what the event form stores", async () => {
    const t = twins();
    await addForm(t, { type: "measure", at: "2026-04-01", remainingG: "800" });
    await addForm(t, { type: "dry", at: "2026-04-02", dryTempC: "55", dryHours: "6" });
    await addForm(t, { type: "status", at: "2026-04-03", newStatus: "empty" });
    for (const input of [
      { type: "measure", at: "2026-04-01", remaining_g: 800 },
      { type: "dry", at: "2026-04-02", dry_temp_c: 55, dry_hours: 6 },
      { type: "status", at: "2026-04-03", new_status: "empty" },
    ])
      expect(value(await call("spool_event_add", { spool_code: t.b.code, ...input }))).toEqual({ status: "written" });
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect(spoolState(t.b.id).events).toHaveLength(3);
    expect(spoolState(t.b.id).spool?.status).toBe("empty");
  });

  it("a print_use event creates its print with the name, the note and the failed flag, as the form does", async () => {
    const t = twins();
    await addForm(t, { type: "print_use", at: "2026-04-01", usedG: "120", note: "Test cube", printNote: "warped", printFailed: "true" });
    value(
      await call("spool_event_add", {
        spool_code: t.b.code,
        type: "print_use",
        at: "2026-04-01",
        used_g: 120,
        note: "Test cube",
        print_note: "warped",
        print_failed: true,
      }),
    );
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect(spoolState(t.b.id).events[0].print).toEqual({ name: "Test cube", note: "warped", failed: true });
    expect(spoolState(t.b.id).spool?.remainingG).toBe(880);
  });

  it("an event with no date is dated today, on both routes", async () => {
    const t = twins();
    await addForm(t, { type: "note", note: "checked" });
    value(await call("spool_event_add", { spool_code: t.b.code, type: "note", note: "checked" }));
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
  });

  it("an event dated before a stored one is NOT written: the form is sent to the summary, the capability returns the plan", async () => {
    const t = twins([{ at: "2026-04-10", remainingG: 700 }]);
    const before = spoolState(t.a.id);
    const done = await addForm(t, { type: "measure", at: "2026-04-01", remainingG: "900" });
    expect(done.redirect).toMatch(new RegExp(`^/filaments/${t.a.pid}/event-review\\?spool=${t.a.id}&change=`));
    const r = value(await call("spool_event_add", { spool_code: t.b.code, type: "measure", at: "2026-04-01", remaining_g: 900 })) as {
      status: string;
      plan: { kind: string; spool: { code: string }; fingerprint: string; blocked: unknown[] };
    };
    expect(r.status).toBe("review");
    expect(r.plan).toMatchObject({ kind: "add", spool: { code: t.b.code }, blocked: [] });
    expect(r.plan.fingerprint.length).toBeGreaterThan(5);
    expect(spoolState(t.a.id)).toEqual(before);
    expect(spoolState(t.b.id)).toEqual(before);
  });

  it("the same unreadable input gives the form's message: a measure with no weight", async () => {
    const t = twins();
    const done = await addForm(t, { type: "measure", at: "2026-04-01" });
    const err = errorOf(await call("spool_event_add", { spool_code: t.b.code, type: "measure", at: "2026-04-01" }));
    expect(err.code).toBe("invalid_input");
    expect(flash(done.redirect, "err")).toBe((err.details as { message: string }[])[0].message);
    expect(spoolState(t.b.id).events).toEqual([]);
  });

  it("an unknown spool code is not_found", async () => {
    expect(errorOf(await call("spool_event_add", { spool_code: "FC-9999", type: "note", note: "x" })).code).toBe("not_found");
  });
});

describe("the decision of a new event (domain)", () => {
  it("eventNeedsReview: false for the last event and for an input that does not read, true only for a back-dated one", () => {
    const s = newSpool();
    addSpoolEvent(s.id, ev({ at: "2026-04-10", remainingG: 700 }) as never);
    expect(eventNeedsReview(s.id, ev({ at: "2026-04-11", remainingG: 600 }) as never)).toBe(false);
    expect(eventNeedsReview(s.id, ev({ at: "2026-04-10", remainingG: 600 }) as never)).toBe(false);
    expect(eventNeedsReview(s.id, ev({ at: "2026-04-09", remainingG: 600 }) as never)).toBe(true);
    expect(eventNeedsReview(s.id, ev({ at: "not a date", remainingG: 600 }) as never)).toBe(false);
    expect(eventNeedsReview(s.id, ev({ at: "2026-04-09", remainingG: null }) as never)).toBe(false);
  });

  it("recordSpoolEvent writes nothing for a back-dated event, and writes once for the last one", () => {
    const s = newSpool();
    expect(recordSpoolEvent(s.id, ev({ at: "2026-04-10", remainingG: 700 }) as never)).toEqual({ status: "written" });
    const r = recordSpoolEvent(s.id, ev({ at: "2026-04-09", remainingG: 800 }) as never);
    expect(r.status).toBe("review");
    expect(eventIds(s.id)).toHaveLength(1);
  });

  it("spoolIdByCode refuses an unknown code", () => {
    expect(() => spoolIdByCode("FC-0000")).toThrow(/spoolNotFound/);
  });
});

describe("spool_event_preview and spool_event_apply", () => {
  const rawEdit = {
    type: "measure",
    at: "2026-04-02",
    remainingG: "650",
    usedG: "",
    isEstimate: "",
    dryTempC: "",
    dryHours: "",
    newStatus: "",
    note: "",
  };
  const history = [
    { at: "2026-04-01", remainingG: 900 },
    { at: "2026-04-10", remainingG: 700 },
  ];

  it("the preview of an edit is the plan the form shows, and writes nothing", async () => {
    const t = twins(history);
    const [e1] = eventIds(t.a.id);
    const before = spoolState(t.a.id);
    const state = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ spoolId: String(t.a.id), kind: "edit", eventId: String(e1), ...rawEdit }),
    );
    const plan = value(
      await call("spool_event_preview", {
        spool_code: t.a.code,
        change: "edit",
        event_id: e1,
        type: "measure",
        at: "2026-04-02",
        remaining_g: 650,
      }),
    );
    expect(planOf(plan)).toEqual(planOf((state as { review: { plan: unknown } }).review.plan));
    expect((plan as { laterEvents: unknown[] }).laterEvents.length).toBeGreaterThan(0);
    expect(spoolState(t.a.id)).toEqual(before);
  });

  it("the preview of a delete and of a back-dated add match the form too", async () => {
    const t = twins(history);
    const [e1] = eventIds(t.a.id);
    const del = await previewSpoolEventChangeAction({ errors: [] }, form({ spoolId: String(t.a.id), kind: "delete", eventId: String(e1) }));
    expect(planOf(value(await call("spool_event_preview", { spool_code: t.a.code, change: "delete", event_id: e1 })))).toEqual(
      planOf((del as { review: { plan: unknown } }).review.plan),
    );
    const add = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ spoolId: String(t.a.id), kind: "add", ...rawEdit, at: "2026-04-05" }),
    );
    expect(
      planOf(
        value(
          await call("spool_event_preview", { spool_code: t.a.code, change: "add", type: "measure", at: "2026-04-05", remaining_g: 650 }),
        ),
      ),
    ).toEqual(planOf((add as { review: { plan: unknown } }).review.plan));
  });

  it("edit and delete need the event id, an edit needs its date (it must not re-date silently), an unknown event is not_found", async () => {
    const t = twins(history);
    const [e1] = eventIds(t.a.id);
    expect(errorOf(await call("spool_event_preview", { spool_code: t.a.code, change: "delete" })).code).toBe("invalid_input");
    expect(errorOf(await call("spool_event_preview", { spool_code: t.a.code, change: "edit", type: "measure", remaining_g: 5 })).code).toBe(
      "invalid_input",
    );
    expect(
      errorOf(await call("spool_event_preview", { spool_code: t.a.code, change: "edit", event_id: e1, type: "measure", remaining_g: 5 }))
        .code,
    ).toBe("invalid_input");
    expect(errorOf(await call("spool_event_preview", { spool_code: t.a.code, change: "delete", event_id: 99999999 })).code).toBe(
      "not_found",
    );
  });

  /** The same change confirmed on the action twin (through the summary and its form) and on the capability twin. */
  async function applyBoth(t: ReturnType<typeof twins>, kind: "edit" | "delete", idA: number, idB: number) {
    const raw = kind === "edit" ? rawEdit : {};
    const planA = (await previewSpoolEventChangeAction(
      { errors: [] },
      form({ spoolId: String(t.a.id), kind, eventId: String(idA), ...raw }),
    )) as {
      review: { plan: { fingerprint: string }; change: string };
    };
    // the summary carries the change as text: the apply step reads exactly that text back
    const done = await outcome(() =>
      applySpoolEventChangeAction(
        { errors: [] },
        form({
          spoolId: String(t.a.id),
          profileId: String(t.a.pid),
          change: planA.review.change,
          fingerprint: planA.review.plan.fingerprint,
        }),
      ),
    );
    expect(done.value).toBeNull();
    expect(flash(done.redirect, "ok")).toBeTruthy();
    const input =
      kind === "edit"
        ? { change: kind, event_id: idB, type: "measure", at: "2026-04-02", remaining_g: 650 }
        : { change: kind, event_id: idB };
    const planB = value(await call("spool_event_preview", { spool_code: t.b.code, ...input })) as { fingerprint: string };
    value(await call("spool_event_apply", { spool_code: t.b.code, ...input, fingerprint: planB.fingerprint }));
  }

  it("apply of an edit stores what the confirmed summary stores, and re-plans the later event", async () => {
    const t = twins(history);
    await applyBoth(t, "edit", eventIds(t.a.id)[0], eventIds(t.b.id)[0]);
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect(spoolState(t.b.id).events[0]).toMatchObject({ at: "2026-04-02", remainingG: 650 });
  });

  it("apply of a delete stores what the confirmed summary stores", async () => {
    const t = twins(history);
    await applyBoth(t, "delete", eventIds(t.a.id)[1], eventIds(t.b.id)[1]);
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect(spoolState(t.b.id).events).toHaveLength(1);
  });

  it("a back-dated add is applied in order with the plan's fingerprint", async () => {
    const t = twins(history);
    const cap = { change: "add", type: "measure", at: "2026-04-05", remaining_g: 800 };
    const first = value(await call("spool_event_add", { spool_code: t.b.code, type: "measure", at: "2026-04-05", remaining_g: 800 })) as {
      plan: { fingerprint: string };
    };
    value(await call("spool_event_apply", { spool_code: t.b.code, ...cap, fingerprint: first.plan.fingerprint }));
    const events = spoolState(t.b.id).events;
    expect(events.map((e) => e.at)).toEqual(["2026-04-01", "2026-04-05", "2026-04-10"]);
  });

  it("a stale fingerprint is preview_stale with the message the form shows, and nothing is written", async () => {
    const t = twins(history);
    const [a1] = eventIds(t.a.id);
    const [b1] = eventIds(t.b.id);
    const before = spoolState(t.b.id);
    const state = (await applySpoolEventChangeAction(
      { errors: [] },
      form({
        spoolId: String(t.a.id),
        profileId: String(t.a.pid),
        change: changeText({ kind: "delete", eventId: a1 }),
        fingerprint: "stale",
      }),
    )) as { errors: string[] };
    const err = errorOf(await call("spool_event_apply", { spool_code: t.b.code, change: "delete", event_id: b1, fingerprint: "stale" }));
    expect(err.code).toBe("preview_stale");
    expect(state.errors).toEqual([err.message]);
    expect(spoolState(t.b.id)).toEqual(before);
  });
});
