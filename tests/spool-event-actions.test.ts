import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { addSpoolEventAction, applySpoolEventChangeAction, previewSpoolEventChangeAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { parseChange } from "@/server/spool-event-form";
import { addSpool, addSpoolEvent, planSpoolEventChange, type SpoolEventChange } from "@/server/stock";
import { profile } from "./helpers";

// The three form actions of editing, deleting and back-dating a spool event: the add form decides between writing and the
// summary, the preview writes nothing, the apply writes only the plan the user confirmed. Every cell seeds its own spool.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const t = tFor("en");
beforeAll(() => setSetting("language", "en"));

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  throw new Error("expected a redirect");
}
const form = (values: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
};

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

let counter = 0;
/** A fresh spool (its own profile) with a print on the 1st and a print on the 10th of July. */
function seed() {
  const pid = createProfile(profile({ sku: `SEA-${++counter}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  addSpoolEvent(sp.id, print("2026-07-01", 100) as never);
  addSpoolEvent(sp.id, print("2026-07-10", 50) as never);
  return { pid, spoolId: sp.id };
}
const events = (spoolId: number) =>
  getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).orderBy(schema.spoolEvents.id).all();
const spoolRow = (id: number) => getDb().select().from(schema.spools).where(eq(schema.spools.id, id)).get()!;
const snapshot = (spoolId: number) => JSON.stringify([spoolRow(spoolId), events(spoolId)]);

/** The fields of the event form for a print of `usedG` on `at`. */
const printFields = (at: string, usedG: string) => ({
  type: "print_use",
  at,
  remainingG: "",
  usedG,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "Tartó",
});

describe("the add form: an event that goes last is written, a back-dated one goes to the summary", () => {
  it("writes an event dated after the stored ones, as before", async () => {
    const { pid, spoolId } = seed();
    const url = await redirectOf(
      addSpoolEventAction(form({ profileId: String(pid), spoolId: String(spoolId), ...printFields("2026-07-20", "30") })),
    );
    expect(url).toBe(`/filaments/${pid}?ok=${encodeURIComponent(t("spool.eventAdded"))}#keszlet`);
    expect(events(spoolId)).toHaveLength(3);
    expect(spoolRow(spoolId).remainingG).toBe(820);
  });

  it("writes NOTHING for an event dated before a stored one and sends the user to the summary with the change in the address", async () => {
    const { pid, spoolId } = seed();
    const before = snapshot(spoolId);
    const url = await redirectOf(
      addSpoolEventAction(form({ profileId: String(pid), spoolId: String(spoolId), ...printFields("2026-07-05", "30") })),
    );
    expect(snapshot(spoolId)).toBe(before);
    const u = new URL(url, "http://x");
    expect(u.pathname).toBe(`/filaments/${pid}/event-review`);
    expect(u.searchParams.get("spool")).toBe(String(spoolId));
    expect(u.searchParams.get("returnTo")).toBeNull();
    const change = parseChange(u.searchParams.get("change") as string);
    expect(change.kind).toBe("add");
    // the address carries what the user typed, and the summary page can plan it
    expect(change).toMatchObject({ kind: "add", input: { type: "print_use", at: "2026-07-05", usedG: "30" } });
    expect(planSpoolEventChange(spoolId, change).laterEvents.length).toBeGreaterThan(0);
  });

  it("keeps a catalog return address through the summary and drops an off-site one", async () => {
    const { pid, spoolId } = seed();
    const base = { profileId: String(pid), spoolId: String(spoolId), ...printFields("2026-07-05", "30") };
    const ok = await redirectOf(addSpoolEventAction(form({ ...base, returnTo: "/catalog?q=pla" })));
    expect(new URL(ok, "http://x").searchParams.get("returnTo")).toBe("/catalog?q=pla");
    const off = await redirectOf(addSpoolEventAction(form({ ...base, returnTo: "https://evil.example/catalog" })));
    expect(new URL(off, "http://x").searchParams.get("returnTo")).toBeNull();
  });

  it("an unreadable form (bad date) is flashed as an error, it is not sent to the summary", async () => {
    const { pid, spoolId } = seed();
    const before = snapshot(spoolId);
    const url = await redirectOf(
      addSpoolEventAction(form({ profileId: String(pid), spoolId: String(spoolId), ...printFields("not-a-date", "30") })),
    );
    expect(url).toContain("?err=");
    expect(url).not.toContain("event-review");
    expect(snapshot(spoolId)).toBe(before);
  });
});

describe("the preview: nothing is written, the plan comes back", () => {
  it("an edit returns the plan, the change text and the form values, and writes nothing", async () => {
    const { pid, spoolId } = seed();
    const first = events(spoolId)[0];
    const before = snapshot(spoolId);
    const r = await previewSpoolEventChangeAction(
      { errors: [] },
      form({
        profileId: String(pid),
        spoolId: String(spoolId),
        kind: "edit",
        eventId: String(first.id),
        ...printFields("2026-07-01", "300"),
      }),
    );
    expect(r.errors).toEqual([]);
    expect(r.review?.plan.kind).toBe("edit");
    expect(r.review?.plan.event.after?.usedG).toBe(300);
    expect(r.review?.plan.laterEvents.length).toBe(1);
    expect(parseChange(r.review?.change as string)).toMatchObject({ kind: "edit", eventId: first.id });
    expect(r.values?.usedG).toBe("300");
    expect(snapshot(spoolId)).toBe(before);
  });

  it("a delete goes straight to a plan of kind delete, and the event is still there", async () => {
    const { pid, spoolId } = seed();
    const last = events(spoolId)[1];
    const r = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), kind: "delete", eventId: String(last.id) }),
    );
    expect(r.review?.plan.kind).toBe("delete");
    expect(r.review?.plan.event.after).toBeNull();
    expect(events(spoolId)).toHaveLength(2);
  });

  it("an invalid edit comes back as errors with the typed values and no summary", async () => {
    const { pid, spoolId } = seed();
    const first = events(spoolId)[0];
    const r = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), kind: "edit", eventId: String(first.id), ...printFields("2026-07-01", "") }),
    );
    expect(r.review).toBeUndefined();
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.values?.at).toBe("2026-07-01");
  });

  it("an unknown event id is an error, not a crash", async () => {
    const { pid, spoolId } = seed();
    const r = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), kind: "delete", eventId: "999999" }),
    );
    expect(r.review).toBeUndefined();
    expect(r.errors).toEqual([t("stock.error.eventNotFound")]);
  });

  it("a plan with a block is returned for the summary to explain, not thrown", async () => {
    const { pid, spoolId } = seed();
    // a status event whose note carries no status label of any language: its status cannot be read
    getDb().insert(schema.spoolEvents).values({ spoolId, type: "status", at: "2026-07-15", note: "???" }).run();
    const first = events(spoolId)[0];
    const r = await previewSpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), kind: "delete", eventId: String(first.id) }),
    );
    expect(r.errors).toEqual([]);
    expect(r.review?.plan.blocked).toHaveLength(1);
  });
});

describe("the apply: only the plan the user confirmed is written", () => {
  async function review(pid: number, spoolId: number, fields: Record<string, string>) {
    const r = await previewSpoolEventChangeAction({ errors: [] }, form({ profileId: String(pid), spoolId: String(spoolId), ...fields }));
    return r.review as NonNullable<typeof r.review>;
  }

  it("writes the confirmed edit, recalculates the spool and goes back to the stock section with the message", async () => {
    const { pid, spoolId } = seed();
    const first = events(spoolId)[0];
    const rv = await review(pid, spoolId, { kind: "edit", eventId: String(first.id), ...printFields("2026-07-01", "300") });
    const url = await redirectOf(
      applySpoolEventChangeAction(
        { errors: [] },
        form({ profileId: String(pid), spoolId: String(spoolId), change: rv.change, fingerprint: rv.plan.fingerprint }),
      ),
    );
    expect(url).toBe(`/filaments/${pid}?ok=${encodeURIComponent(t("spool.eventChanged"))}#keszlet`);
    expect(events(spoolId)[0].deltaG).toBe(-300);
    expect(spoolRow(spoolId).remainingG).toBe(650);
  });

  it("writes the confirmed delete", async () => {
    const { pid, spoolId } = seed();
    const last = events(spoolId)[1];
    const rv = await review(pid, spoolId, { kind: "delete", eventId: String(last.id) });
    await redirectOf(
      applySpoolEventChangeAction(
        { errors: [] },
        form({ profileId: String(pid), spoolId: String(spoolId), change: rv.change, fingerprint: rv.plan.fingerprint }),
      ),
    );
    expect(events(spoolId)).toHaveLength(1);
    expect(spoolRow(spoolId).remainingG).toBe(900);
  });

  it("writes a confirmed back-dated add and returns to the catalog address it came from", async () => {
    const { pid, spoolId } = seed();
    const url0 = await redirectOf(
      addSpoolEventAction(
        form({ profileId: String(pid), spoolId: String(spoolId), returnTo: "/catalog?q=pla", ...printFields("2026-07-05", "30") }),
      ),
    );
    const u = new URL(url0, "http://x");
    const change = u.searchParams.get("change") as string;
    const plan = planSpoolEventChange(spoolId, parseChange(change));
    const url = await redirectOf(
      applySpoolEventChangeAction(
        { errors: [] },
        form({ profileId: String(pid), spoolId: String(spoolId), change, fingerprint: plan.fingerprint, returnTo: "/catalog?q=pla" }),
      ),
    );
    expect(url).toBe(`/catalog?q=pla&ok=${encodeURIComponent(t("spool.eventChanged"))}`);
    expect(events(spoolId)).toHaveLength(3);
    // the new event sits between the two stored ones: the 10th is recalculated
    expect(spoolRow(spoolId).remainingG).toBe(820);
  });

  it("ignores an off-site return address", async () => {
    const { pid, spoolId } = seed();
    const last = events(spoolId)[1];
    const rv = await review(pid, spoolId, { kind: "delete", eventId: String(last.id) });
    const url = await redirectOf(
      applySpoolEventChangeAction(
        { errors: [] },
        form({
          profileId: String(pid),
          spoolId: String(spoolId),
          change: rv.change,
          fingerprint: rv.plan.fingerprint,
          returnTo: "https://evil.example/",
        }),
      ),
    );
    expect(url.startsWith(`/filaments/${pid}?ok=`)).toBe(true);
  });

  it("refuses when the data changed since the summary, writes nothing and brings a fresh summary", async () => {
    const { pid, spoolId } = seed();
    const first = events(spoolId)[0];
    const rv = await review(pid, spoolId, { kind: "edit", eventId: String(first.id), ...printFields("2026-07-01", "300") });
    // another tab records an event meanwhile
    addSpoolEvent(spoolId, print("2026-07-20", 10) as never);
    const before = snapshot(spoolId);
    const r = await applySpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), change: rv.change, fingerprint: rv.plan.fingerprint }),
    );
    expect(r.errors).toEqual([t("stock.error.eventPlanChanged")]);
    expect(snapshot(spoolId)).toBe(before);
    expect(r.review?.plan.fingerprint).not.toBe(rv.plan.fingerprint);
  });

  it("refuses a made-up fingerprint", async () => {
    const { pid, spoolId } = seed();
    const first = events(spoolId)[0];
    const rv = await review(pid, spoolId, { kind: "delete", eventId: String(first.id) });
    const before = snapshot(spoolId);
    const r = await applySpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), change: rv.change, fingerprint: "0".repeat(64) }),
    );
    expect(r.errors).toEqual([t("stock.error.eventPlanChanged")]);
    expect(snapshot(spoolId)).toBe(before);
  });

  it("refuses a change text that is not a change (tampered hidden field), writing nothing", async () => {
    const { pid, spoolId } = seed();
    const before = snapshot(spoolId);
    for (const change of [
      "not json",
      "{}",
      JSON.stringify({ kind: "delete" }),
      JSON.stringify({ kind: "delete", eventId: -1 }),
      JSON.stringify({ kind: "drop" }),
    ]) {
      const r = await applySpoolEventChangeAction(
        { errors: [] },
        form({ profileId: String(pid), spoolId: String(spoolId), change, fingerprint: "x" }),
      );
      expect(r.errors, change).toEqual([t("stock.error.eventPlanChanged")]);
      expect(r.review, change).toBeUndefined();
    }
    expect(snapshot(spoolId)).toBe(before);
  });

  it("refuses a plan with a block even with the right fingerprint", async () => {
    const { pid, spoolId } = seed();
    getDb().insert(schema.spoolEvents).values({ spoolId, type: "status", at: "2026-07-15", note: "???" }).run();
    const first = events(spoolId)[0];
    const rv = await review(pid, spoolId, { kind: "delete", eventId: String(first.id) });
    const before = snapshot(spoolId);
    const r = await applySpoolEventChangeAction(
      { errors: [] },
      form({ profileId: String(pid), spoolId: String(spoolId), change: rv.change, fingerprint: rv.plan.fingerprint }),
    );
    expect(r.errors).toEqual([t("stock.error.eventChangeBlocked")]);
    expect(snapshot(spoolId)).toBe(before);
  });

  it("an invalid spool id is an error before anything is read", async () => {
    await expect(
      applySpoolEventChangeAction(
        { errors: [] },
        form({ profileId: "1", spoolId: "abc", change: JSON.stringify({ kind: "delete", eventId: 1 }), fingerprint: "x" }),
      ),
    ).rejects.toThrow();
  });

  it("the change text round-trips through the validator the apply uses", () => {
    const c: SpoolEventChange = { kind: "delete", eventId: 7 };
    expect(parseChange(JSON.stringify(c))).toEqual(c);
  });
});
