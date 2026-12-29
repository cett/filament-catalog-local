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
import { createApiToken } from "@/server/api-tokens/store";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, eventNeedsReview, recordEventOnSpools, recordSpoolEvent, spoolIdByCode } from "@/server/stock";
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

/**
 * The plan an agent gets is the plan the form shows, except for `spool`: the form's names the spool by its database id and code, the
 * agent's is the spool as spool_get shows it (the code, no id). Everything else, the event ids and the later events included, is equal.
 */
const expectAgentPlanLikeForm = (agent: unknown, form: unknown) => {
  const mine = planOf(agent) as { spool: Record<string, unknown> };
  const theirs = planOf(form) as { spool: { id: number; code: string } };
  expect(mine.spool).not.toHaveProperty("id");
  expect(mine.spool.code).toBe(theirs.spool.code);
  expect({ ...mine, spool: undefined }).toEqual({ ...theirs, spool: undefined });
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
    ) as { code: string; status: string; remainingG: number };
    const a = spoolsOf(pa)[0];
    expect(a.remainingG).toBe(812.5);
    expect(a.status).toBe("open");
    expect(spoolState(spoolIdByCode(r.code))).toEqual(spoolState(a.id));
    expect(r.code).toMatch(/^FC-\d{4}$/);
    // the answer is the state of the new spool as spool_get shows it, and it carries no database id
    expect(r).toMatchObject({ status: "open", remainingG: 812.5, location: "Shelf A" });
    expect(Object.keys(r)).not.toContain("id");
  });

  it("applies the same defaults when only the profile is given (sealed, no weights, remaining origin empty)", async () => {
    const [pa, pb] = [newProfile(), newProfile()];
    await outcome(() => addSpoolAction(form({ profileId: String(pa) })));
    const r = value(await call("spool_add", { profile_id: pb })) as { code: string };
    expect(spoolsOf(pa)[0].status).toBe("sealed");
    expect(spoolState(spoolIdByCode(r.code))).toEqual(spoolState(spoolsOf(pa)[0].id));
  });

  it("a remaining weight with no origin is an estimate, as on the form", async () => {
    const r = value(await call("spool_add", { profile_id: newProfile(), remaining_g: 400 })) as { code: string };
    expect(spoolState(spoolIdByCode(r.code)).spool?.remainingOrigin).toBe("estimate");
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
  const FULL = {
    status: "open",
    initialWeightG: "1000",
    remainingG: "640,5",
    remainingOrigin: "measured",
    receivedAt: "2026-03-01",
    openedAt: "2026-03-05",
    location: "Shelf B",
    storageMethod: "bag",
    moistureState: "dry",
    notes: "changed",
  };
  const updateForm = (t: { a: { pid: number; id: number } }, f: Record<string, string>) =>
    outcome(() => updateSpoolAction(form({ profileId: String(t.a.pid), spoolId: String(t.a.id), ...f })));
  const stateOf = async (code: string) => value(await call("spool_get", { spool_code: code })) as Record<string, unknown>;

  it("with every field given it stores what the edit form stores, and answers with the new state (the same as spool_get)", async () => {
    const t = twins();
    const done = await updateForm(t, FULL);
    expect(flash(done.redirect, "ok")).toBeTruthy();
    const r = value(
      await call("spool_update", {
        spool_code: t.b.code,
        status: "open",
        initial_weight_g: 1000,
        remaining_g: 640.5,
        remaining_origin: "measured",
        received_at: "2026-03-01",
        opened_at: "2026-03-05",
        location: "Shelf B",
        storage_method: "bag",
        moisture_state: "dry",
        notes: "changed",
      }),
    ) as Record<string, unknown>;
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect(r).toMatchObject({ code: t.b.code, remainingG: 640.5, remainingOrigin: "measured", location: "Shelf B" });
    expect(await stateOf(t.b.code)).toMatchObject(r);
    expect(Object.keys(r)).not.toContain("id");
  });

  it("a field that is left out keeps its stored value (the form would have emptied it)", async () => {
    const t = twins([], { location: "Shelf A", notes: "keep me", remainingG: 900, remainingOrigin: "measured" });
    const before = await stateOf(t.b.code);
    await call("spool_update", { spool_code: t.b.code, moisture_state: "humid" });
    // only the one field differs from the state before
    expect(await stateOf(t.b.code)).toEqual({ ...before, moistureState: "humid" });
  });

  it("an explicit null clears a nullable field, and clearing the remaining weight clears its origin", async () => {
    const t = twins([], { location: "Shelf A", notes: "x", remainingG: 900, remainingOrigin: "measured" });
    await call("spool_update", { spool_code: t.b.code, location: null, remaining_g: null });
    expect(await stateOf(t.b.code)).toMatchObject({ location: null, notes: "x", remainingG: null, remainingOrigin: null });
  });

  it("a new remaining_g without an origin is an estimate (the stored origin belonged to the old figure); with an origin it is kept", async () => {
    const t = twins([], { remainingG: 900, remainingOrigin: "measured" });
    await call("spool_update", { spool_code: t.a.code, remaining_g: 800 });
    expect(await stateOf(t.a.code)).toMatchObject({ remainingG: 800, remainingOrigin: "estimate" });
    await call("spool_update", { spool_code: t.b.code, remaining_g: 800, remaining_origin: "measured" });
    expect(await stateOf(t.b.code)).toMatchObject({ remainingG: 800, remainingOrigin: "measured" });
  });

  it("an origin alone keeps the stored weight, and without a weight there is no origin", async () => {
    const t = twins([], { remainingG: 900, remainingOrigin: "measured" });
    await call("spool_update", { spool_code: t.a.code, remaining_origin: "estimate" });
    expect(await stateOf(t.a.code)).toMatchObject({ remainingG: 900, remainingOrigin: "estimate" });
    const none = twins();
    await call("spool_update", { spool_code: none.a.code, remaining_origin: "measured" });
    expect(await stateOf(none.a.code)).toMatchObject({ remainingG: null, remainingOrigin: null });
  });

  it("moving a sealed spool to open fills the opened date, as the form does; an opened date that is sent wins", async () => {
    const t = twins();
    // the form replaces the whole record, so it must be sent the weight the twin already has
    await updateForm(t, { status: "open", initialWeightG: "1000" });
    await call("spool_update", { spool_code: t.b.code, status: "open" });
    expect(spoolState(t.b.id)).toEqual(spoolState(t.a.id));
    expect((await stateOf(t.b.code)).openedAt).toBe(new Date().toISOString().slice(0, 10));
    const c = twins();
    await call("spool_update", { spool_code: c.b.code, status: "open", opened_at: "2026-01-02" });
    expect((await stateOf(c.b.code)).openedAt).toBe("2026-01-02");
  });

  it("the same call twice leaves the same spool (idempotent), and its tool hint says so", async () => {
    const t = twins();
    const input = { spool_code: t.b.code, location: "Shelf C", remaining_g: 500 };
    const first = value(await call("spool_update", input));
    const stored = spoolState(t.b.id);
    expect(value(await call("spool_update", input))).toEqual(first);
    expect(spoolState(t.b.id)).toEqual(stored);
    expect(getCapability("spool_update")!.annotations.idempotentHint).toBe(true);
    expect(getCapability("spool_update")!.clientRef).toBeFalsy();
  });

  it("an empty text is invalid_input and writes nothing; so is an empty call, a misspelt field and a null status", async () => {
    const t = twins([], { location: "Shelf A" });
    const before = spoolState(t.b.id);
    for (const bad of [
      { location: "" },
      { notes: "   " },
      { received_at: "" },
      {},
      { remaning_g: 5 },
      { status: null },
      { status: "gone" },
    ])
      expect(errorOf(await call("spool_update", { spool_code: t.b.code, ...bad })).code).toBe("invalid_input");
    expect(spoolState(t.b.id)).toEqual(before);
  });

  it("a bad value gets the form's message and nothing is written; an unknown code is not_found", async () => {
    const t = twins();
    const before = spoolState(t.b.id);
    const form1 = await updateForm(t, { remainingG: "99999" });
    const err = errorOf(await call("spool_update", { spool_code: t.b.code, remaining_g: 99999 }));
    expect(err.code).toBe("invalid_input");
    expect((err.details as { path: string; message: string }[])[0].message).toBe(flash(form1.redirect, "err"));
    expect(errorOf(await call("spool_update", { spool_code: t.b.code, opened_at: "not-a-date" })).code).toBe("invalid_input");
    expect(spoolState(t.b.id)).toEqual(before);
    expect(errorOf(await call("spool_update", { spool_code: "FC-9999", notes: "x" })).code).toBe("not_found");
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
      expect(value(await call("spool_event_add", { spool_code: t.b.code, ...input }))).toMatchObject({ status: "written" });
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

  it("the answer keeps `status` and carries the state of the spool after the write, the same state spool_get shows", async () => {
    const t = twins();
    const r = value(await call("spool_event_add", { spool_code: t.b.code, type: "measure", at: "2026-04-01", remaining_g: 640 })) as {
      status: string;
      spool: { code: string; remainingG: number };
    };
    expect(r.status).toBe("written");
    expect(r.spool).toMatchObject({ code: t.b.code, remainingG: 640 });
    expect(value(await call("spool_get", { spool_code: t.b.code }))).toMatchObject(r.spool);
    // the state has no database internals
    expect(Object.keys(r.spool)).not.toContain("id");
  });

  it("a review answer carries the UNCHANGED state next to the plan, and the replay of a client_ref returns the stored answer", async () => {
    const t = twins([{ at: "2026-04-10", remainingG: 700 }]);
    const input = { spool_code: t.b.code, type: "measure", at: "2026-04-01", remaining_g: 900, client_ref: "review-1" };
    const mcp = { source: "mcp", actor: "agent-a", tokenId: createApiToken("agent-a").id } as const;
    const first = await execute(getCapability("spool_event_add")!, input, mcp);
    const r = value(first) as { status: string; plan: unknown; spool: { remainingG: number } };
    expect(r.status).toBe("review");
    expect(r.plan).toBeTruthy();
    expect(r.spool.remainingG).toBe(700);
    expect(await execute(getCapability("spool_event_add")!, input, mcp)).toEqual(first);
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

describe("spool_dry_batch", () => {
  const addForm = (t: { a: { pid: number; id: number } }, f: Record<string, string>) =>
    outcome(() => addSpoolEventAction(form({ profileId: String(t.a.pid), spoolId: String(t.a.id), ...f })));
  const batch = (input: Record<string, unknown>) => call("spool_dry_batch", input);
  type Batch = { spools: { code: string; moistureState: string | null; lastDryTempC: number | null; lastDryHours: number | null }[] };

  it("stores on every spool what the drying event form stores, and answers with their states in the order of the codes", async () => {
    const [t1, t2] = [twins(), twins()];
    await addForm(t1, { type: "dry", at: "2026-04-02", dryTempC: "55", dryHours: "6", note: "dryer" });
    await addForm(t2, { type: "dry", at: "2026-04-02", dryTempC: "55", dryHours: "6", note: "dryer" });
    const r = value(
      await batch({ spool_codes: [t2.b.code, t1.b.code], dry_temp_c: 55, dry_hours: 6, at: "2026-04-02", note: "dryer" }),
    ) as Batch;
    // the one difference: the batch writes a log line for each spool, the drying event form writes none
    for (const t of [t1, t2]) {
      const byForm = spoolState(t.a.id);
      const line = { action: "call", summary: "spool_dry_batch <code>" };
      expect(spoolState(t.b.id)).toEqual({ ...byForm, audit: [...byForm.audit, line] });
    }
    expect(r.spools.map((s) => s.code)).toEqual([t2.b.code, t1.b.code]);
    expect(r.spools[0]).toMatchObject({ lastDryTempC: 55, lastDryHours: 6 });
    for (const s of r.spools) expect(await call("spool_get", { spool_code: s.code }).then(value)).toMatchObject(s);
  });

  it("an event with no date is dated today, the note is optional", async () => {
    const t = twins();
    await batch({ spool_codes: [t.b.code], dry_temp_c: 50, dry_hours: 4 });
    const events = spoolState(t.b.id).events;
    expect(events).toHaveLength(1);
    expect(events[0].at.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  it("an unknown code anywhere in the list is not_found and NO spool is written", async () => {
    const t = twins();
    const before = spoolState(t.b.id);
    expect(errorOf(await batch({ spool_codes: [t.b.code, "FC-9999"], dry_temp_c: 50, dry_hours: 4 })).code).toBe("not_found");
    expect(spoolState(t.b.id)).toEqual(before);
  });

  it("a spool that already has a later event refuses the whole batch (preview_required), the spools before it stay unwritten", async () => {
    const early = twins();
    const late = twins([{ at: "2026-04-10", remainingG: 700 }]);
    const [e0, l0] = [spoolState(early.b.id), spoolState(late.b.id)];
    const err = errorOf(await batch({ spool_codes: [early.b.code, late.b.code], dry_temp_c: 50, dry_hours: 4, at: "2026-04-01" }));
    expect(err.code).toBe("preview_required");
    expect(spoolState(early.b.id)).toEqual(e0);
    expect(spoolState(late.b.id)).toEqual(l0);
  });

  it("a value out of range, an empty list, more than 50 codes, a repeated code and an unknown field are invalid_input and write nothing", async () => {
    const t = twins();
    const before = spoolState(t.b.id);
    const ok = { spool_codes: [t.b.code], dry_temp_c: 50, dry_hours: 4 };
    const many = Array.from({ length: 51 }, (_, i) => `FC-${String(i + 1).padStart(4, "0")}`);
    for (const bad of [
      { ...ok, dry_temp_c: 500 },
      { ...ok, dry_hours: -1 },
      { ...ok, spool_codes: [] },
      { ...ok, spool_codes: many },
      { ...ok, spool_codes: [t.b.code, t.b.code] },
      { ...ok, at: "not-a-date" },
      { ...ok, dry_temp: 50 },
      { spool_codes: [t.b.code], dry_hours: 4 },
    ])
      expect(errorOf(await batch(bad)).code).toBe("invalid_input");
    expect(spoolState(t.b.id)).toEqual(before);
  });

  it("50 codes are accepted", async () => {
    const codes = Array.from({ length: 50 }, () => newSpool().code);
    const r = value(await batch({ spool_codes: codes, dry_temp_c: 45, dry_hours: 3 })) as Batch;
    expect(r.spools).toHaveLength(50);
  });

  it("a repeated client_ref returns the stored answer and dries nothing twice", async () => {
    const t = twins();
    const mcp = { source: "mcp", actor: "agent-b", tokenId: createApiToken("agent-b").id } as const;
    const input = { spool_codes: [t.b.code], dry_temp_c: 50, dry_hours: 4, at: "2026-04-01", client_ref: "dry-1" };
    const first = await execute(getCapability("spool_dry_batch")!, input, mcp);
    expect(first.ok).toBe(true);
    expect(await execute(getCapability("spool_dry_batch")!, input, mcp)).toEqual(first);
    expect(spoolState(t.b.id).events).toHaveLength(1);
  });

  it("the domain call undoes the earlier writes of the batch when a later spool fails", () => {
    const s = newSpool();
    expect(() => recordEventOnSpools([s.id, 987654], ev({ type: "dry", dryTempC: 50, dryHours: 4 }) as never)).toThrow();
    expect(spoolState(s.id).events).toHaveLength(0);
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
    expect(() => spoolIdByCode("FC-0000")).toThrow(/spoolCodeNotFound/);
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
    expectAgentPlanLikeForm(plan, (state as { review: { plan: unknown } }).review.plan);
    expect((plan as { laterEvents: unknown[] }).laterEvents.length).toBeGreaterThan(0);
    expect(spoolState(t.a.id)).toEqual(before);
  });

  it("the preview of a delete and of a back-dated add match the form too", async () => {
    const t = twins(history);
    const [e1] = eventIds(t.a.id);
    const del = await previewSpoolEventChangeAction({ errors: [] }, form({ spoolId: String(t.a.id), kind: "delete", eventId: String(e1) }));
    expectAgentPlanLikeForm(
      value(await call("spool_event_preview", { spool_code: t.a.code, change: "delete", event_id: e1 })),
      (del as { review: { plan: unknown } }).review.plan,
    );
    const add = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ spoolId: String(t.a.id), kind: "add", ...rawEdit, at: "2026-04-05" }),
    );
    expectAgentPlanLikeForm(
      value(
        await call("spool_event_preview", { spool_code: t.a.code, change: "add", type: "measure", at: "2026-04-05", remaining_g: 650 }),
      ),
      (add as { review: { plan: unknown } }).review.plan,
    );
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

  it("the apply answer keeps the plan keys and adds the state of the spool after the change, the same state spool_get shows", async () => {
    const t = twins(history);
    const input = { change: "delete", event_id: eventIds(t.b.id)[1] };
    const plan = value(await call("spool_event_preview", { spool_code: t.b.code, ...input })) as { fingerprint: string; kind: string };
    const r = value(await call("spool_event_apply", { spool_code: t.b.code, ...input, fingerprint: plan.fingerprint })) as {
      kind: string;
      fingerprint: string;
      spool: { code: string; remainingG: number };
    };
    expect(r).toMatchObject({ kind: plan.kind, fingerprint: plan.fingerprint });
    expect(r.spool.code).toBe(t.b.code);
    // the state is the one AFTER the delete: it equals what spool_get shows now, with one event left
    expect(value(await call("spool_get", { spool_code: t.b.code }))).toMatchObject(r.spool);
    expect(spoolState(t.b.id).events).toHaveLength(1);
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
