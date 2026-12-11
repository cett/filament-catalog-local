import { withPrintNames } from "@/server/stock/prints";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { previewSpoolEventChangeAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { EVENT_ROWS, changesNothing } from "@/lib/spool-event-review";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { eventFormValues } from "@/server/spool-event-form";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { profile } from "./helpers";

// The summary compares the STORED event with the event the form posts. An untouched form must give an empty difference for
// every kind of event: a stored value that is a result of the replay (a print is always stored as an estimate) must not look
// like something the user changed. The form is built by the same function the page uses to prefill it.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
beforeAll(() => setSetting("language", "en"));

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

const CASES: { name: string; event: Record<string, unknown> }[] = [
  { name: "a measurement, measured", event: ev({ type: "measure", at: "2026-07-02", remainingG: "800" }) },
  { name: "a measurement, only an estimate", event: ev({ type: "measure", at: "2026-07-02", remainingG: "800", isEstimate: true }) },
  { name: "a print", event: ev({ type: "print_use", at: "2026-07-02", usedG: "120", note: "Tartó" }) },
  { name: "a print with a note", event: ev({ type: "print_use", at: "2026-07-02", usedG: "35.5", note: "holder, 3 pcs" }) },
  { name: "a drying", event: ev({ type: "dry", at: "2026-07-02", dryTempC: "55", dryHours: "4", note: "dryer" }) },
  { name: "a status change", event: ev({ type: "status", at: "2026-07-02", newStatus: "open" }) },
  { name: "a status change with a note", event: ev({ type: "status", at: "2026-07-02", newStatus: "empty", note: "last meter" }) },
  { name: "a note", event: ev({ type: "note", at: "2026-07-02", note: "just a remark" }) },
];

let n = 0;
/** A spool with a print before and a print after the event under test, so the replay has something to move. */
function seed(event: Record<string, unknown>) {
  const pid = createProfile(profile({ sku: `UNT-${++n}` }));
  const sp = addSpool(pid, { ...noSpool, initialWeightG: 1000 });
  addSpoolEvent(sp.id, ev({ type: "print_use", at: "2026-07-01", usedG: "50", note: "Tartó" }) as never);
  addSpoolEvent(sp.id, event as never);
  addSpoolEvent(sp.id, ev({ type: "print_use", at: "2026-07-03", usedG: "20", note: "Tartó" }) as never);
  const rows = getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, sp.id)).orderBy(schema.spoolEvents.id).all();
  // the rows the edit page reads: a print_use event carries its print's name as its note
  return { pid, spoolId: sp.id, rows: withPrintNames(getDb(), rows) };
}

/** The form exactly as the edit form of that stored event posts it when nothing is touched. */
function untouchedForm(pid: number, spoolId: number, row: typeof schema.spoolEvents.$inferSelect): FormData {
  const v = eventFormValues(row).initial;
  const fd = new FormData();
  const fields: Record<string, string> = {
    profileId: String(pid),
    spoolId: String(spoolId),
    kind: "edit",
    eventId: String(row.id),
    type: v.type,
    at: v.at,
    remainingG: v.remainingG,
    usedG: v.usedG,
    dryTempC: v.dryTempC,
    dryHours: v.dryHours,
    newStatus: v.newStatus,
    note: v.note,
  };
  for (const [k, val] of Object.entries(fields)) fd.append(k, val);
  if (v.isEstimate) fd.append("isEstimate", "on");
  return fd;
}

async function preview(pid: number, spoolId: number, row: typeof schema.spoolEvents.$inferSelect) {
  const r = await previewSpoolEventChangeAction({ errors: [] }, untouchedForm(pid, spoolId, row));
  expect(r.errors).toEqual([]);
  return r.review!.plan;
}

describe("an edit form opened and sent on without a change shows no difference, for every kind of event", () => {
  it.each(CASES)("$name", async ({ event }) => {
    const { pid, spoolId, rows } = seed(event);
    // every stored event of the spool, the one under test and its neighbours
    for (const row of rows) {
      const plan = await preview(pid, spoolId, row);
      const changed = EVENT_ROWS.filter((k) => plan.event.before![k] !== plan.event.after![k]);
      expect(changed, `${row.type} event ${row.id}: rows that differ`).toEqual([]);
      expect(
        plan.fields.filter((f) => f.changed),
        `${row.type} spool fields`,
      ).toEqual([]);
      expect(plan.laterEvents, `${row.type} later events`).toEqual([]);
      expect(plan.drift, `${row.type} drift`).toEqual([]);
      expect(plan.snapshot.after, `${row.type} snapshot`).toEqual(plan.snapshot.before);
      expect(changesNothing(plan), `${row.type} nothing-to-approve state`).toBe(true);
    }
  });

  it("a stored date that carries a time (an imported event) is not shown as a changed date", async () => {
    const { pid, spoolId } = seed(ev({ type: "print_use", at: "2026-07-02", usedG: "10", note: "Tartó" }));
    const row = getDb()
      .insert(schema.spoolEvents)
      .values({ spoolId, type: "note", at: "2026-07-05T10:30:00", note: "imported" })
      .returning()
      .get();
    const plan = await preview(pid, spoolId, row);
    expect(plan.event.before!.at).toBe(plan.event.after!.at);
    expect(changesNothing(plan)).toBe(true);
  });

  it("a real change is still a difference: the other side of the same comparison", async () => {
    const { pid, spoolId, rows } = seed(ev({ type: "print_use", at: "2026-07-02", usedG: "120", note: "Tartó" }));
    const row = rows[1];
    const fd = untouchedForm(pid, spoolId, row);
    fd.set("usedG", "130");
    const r = await previewSpoolEventChangeAction({ errors: [] }, fd);
    const plan = r.review!.plan;
    expect(EVENT_ROWS.filter((k) => plan.event.before![k] !== plan.event.after![k])).toEqual(["usedG"]);
    expect(changesNothing(plan)).toBe(false);
  });

  it("an amount typed into a field the type does not take is not shown as a change, because it is not saved", async () => {
    const m = seed(ev({ type: "measure", at: "2026-07-02", remainingG: "800" }));
    const fdMeasure = untouchedForm(m.pid, m.spoolId, m.rows[1]);
    fdMeasure.set("usedG", "5");
    const a = await previewSpoolEventChangeAction({ errors: [] }, fdMeasure);
    expect(changesNothing(a.review!.plan)).toBe(true);
    const p = seed(ev({ type: "print_use", at: "2026-07-02", usedG: "120", note: "Tartó" }));
    const fdPrint = untouchedForm(p.pid, p.spoolId, p.rows[1]);
    fdPrint.set("remainingG", "999");
    const b = await previewSpoolEventChangeAction({ errors: [] }, fdPrint);
    expect(changesNothing(b.review!.plan)).toBe(true);
  });

  it("an estimate flag ticked on a print does not count: it is not an input of a print", async () => {
    const { pid, spoolId, rows } = seed(ev({ type: "print_use", at: "2026-07-02", usedG: "120", note: "Tartó" }));
    const fd = untouchedForm(pid, spoolId, rows[1]);
    fd.set("isEstimate", "on");
    const r = await previewSpoolEventChangeAction({ errors: [] }, fd);
    expect(changesNothing(r.review!.plan)).toBe(true);
  });
});
