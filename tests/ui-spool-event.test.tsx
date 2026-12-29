// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SpoolEventControls } from "@/components/filament-page/spool-event-controls";
import { EMPTY_EVENT_FORM, SpoolEventFields, type EventFormValues } from "@/components/filament-page/spool-event-fields";
import { SpoolEventReviewPanel } from "@/components/filament-page/spool-event-review";
import { tFor } from "@/i18n/core";
import type { SpoolEventReview, SpoolEventReviewState } from "@/lib/spool-event-review";
import type { EventView, SpoolEventPlan } from "@/server/stock";
import { renderLocalized } from "./ui-helpers";

// The Edit and Delete controls of a spool event and the summary they lead to: Edit posts to the PREVIEW action (nothing is
// written), the summary shows what the plan says, and only its confirm button posts to the APPLY action, with the change and
// the fingerprint of that very plan.
const actions = vi.hoisted(() => ({
  previewSpoolEventChangeAction: vi.fn<(prev: SpoolEventReviewState, fd: FormData) => Promise<SpoolEventReviewState>>(async () => ({
    errors: [],
  })),
  applySpoolEventChangeAction: vi.fn<(prev: SpoolEventReviewState, fd: FormData) => Promise<SpoolEventReviewState>>(async () => ({
    errors: [],
  })),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");

const view = (over: Partial<EventView> = {}): EventView => ({
  type: "print_use",
  at: "2026-07-01",
  remainingG: null,
  usedG: 100,
  isEstimate: false,
  dryTempC: null,
  dryHours: null,
  newStatus: null,
  note: null,
  ...over,
});
const FIELDS: SpoolEventPlan["fields"] = [
  { field: "status", before: "open", after: "open", changed: false },
  { field: "remainingG", before: 850, after: 650, changed: true },
  { field: "remainingOrigin", before: "estimate", after: "estimate", changed: false },
  { field: "lastMeasuredAt", before: null, after: null, changed: false },
  { field: "openedAt", before: "2026-07-01", after: "2026-07-01", changed: false },
  { field: "moistureState", before: null, after: null, changed: false },
];
const planOf = (over: Partial<SpoolEventPlan> = {}): SpoolEventPlan => ({
  kind: "edit",
  spool: { id: 3, code: "S-1" },
  event: { id: 5, before: view(), after: view({ usedG: 300 }) },
  snapshot: { before: { deltaG: -100, remainingG: 900, isEstimate: true }, after: { deltaG: -300, remainingG: 700, isEstimate: true } },
  fields: FIELDS,
  laterEvents: [],
  drift: [],
  blocked: [],
  print: null,
  fingerprint: "a".repeat(64),
  ...over,
});
const reviewOf = (plan: SpoolEventPlan = planOf()): SpoolEventReview => ({ plan, change: JSON.stringify({ kind: plan.kind, eventId: 5 }) });
const NAMES = { 5: "Jul 1, 2026 · Printing", 6: "Jul 10, 2026 · Status change" };

const STORED: EventFormValues = { ...EMPTY_EVENT_FORM, type: "print_use", at: "2026-07-01", usedG: "100", note: "stored note" };
const rawOf = (fd: FormData) =>
  Object.fromEntries(Array.from(fd.entries()).filter(([, v]) => typeof v === "string")) as Record<string, string>;

function controls(over: Partial<React.ComponentProps<typeof SpoolEventControls>> = {}) {
  return renderLocalized(
    <ul>
      <li>
        <SpoolEventControls profileId={1} spoolId={3} eventId={5} initial={STORED} statusUnknown={false} eventNames={NAMES} {...over} />
      </li>
    </ul>,
    "en",
  );
}
const field = (c: HTMLElement, name: string) => c.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
/** The editor form (the delete form has no fields). */
const editForm = (c: HTMLElement) => field(c, "usedG")!.closest("form")!;
/** What the real preview action hands back with its state: the raw values of the submitted form. */
const goToSummary = async (c: HTMLElement, review: SpoolEventReview, title: string) => {
  const before = actions.previewSpoolEventChangeAction.mock.calls.length;
  let result: Promise<SpoolEventReviewState> = Promise.resolve({ errors: [] });
  actions.previewSpoolEventChangeAction.mockImplementation(
    (_p, fd) => (result = Promise.resolve({ errors: [], review, values: rawOf(fd) })),
  );
  fireEvent.submit(editForm(c));
  // A second submit (after Back) shows the PREVIOUS summary again at once, and its title is the same text as the new one: a
  // bare findByText can be answered by that stale panel, and a Cancel clicked on it is undone when the new result lands. On a
  // runner where the worker competes for the CPU the stale panel is seen for a while, so the result is awaited, not the text.
  await waitFor(() => expect(actions.previewSpoolEventChangeAction.mock.calls.length).toBe(before + 1));
  await result;
  await act(async () => {});
  await screen.findByText(title);
};

describe("the controls of an event", () => {
  it("shows Edit and Delete, hidden when printing, and no form until Edit is clicked", () => {
    const { container } = controls();
    const edit = screen.getByRole("button", { name: t("spool.event.edit.button") });
    expect(screen.getByRole("button", { name: t("spool.event.delete.button") })).toBeTruthy();
    expect(edit.parentElement!.className).toContain("no-print");
    expect(field(container, "usedG")).toBeNull();
  });

  it("Edit opens the form with the stored event: type, date, amounts, note", () => {
    const { container } = controls({
      initial: { ...STORED, remainingG: "", dryTempC: "55", dryHours: "4", isEstimate: true, newStatus: "open" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    expect((field(container, "type") as HTMLSelectElement).value).toBe("print_use");
    expect(field(container, "at")!.getAttribute("value")).toBe("2026-07-01");
    expect(field(container, "usedG")!.getAttribute("value")).toBe("100");
    expect(field(container, "dryTempC")!.getAttribute("value")).toBe("55");
    expect(field(container, "dryHours")!.getAttribute("value")).toBe("4");
    expect((field(container, "isEstimate") as HTMLInputElement).defaultChecked).toBe(true);
    expect((field(container, "newStatus") as HTMLSelectElement).value).toBe("open");
    expect(field(container, "note")!.getAttribute("value")).toBe("stored note");
    // the identity of the change travels with the form
    expect(editForm(container).querySelector("[name=eventId]")!.getAttribute("value")).toBe("5");
    expect(editForm(container).querySelector("[name=kind]")!.getAttribute("value")).toBe("edit");
  });

  it("the edit form carries every label of the record form (one shared set of fields)", () => {
    const { container } = controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    const shared = renderLocalized(<SpoolEventFields t={t} values={STORED} />, "en").container;
    const names = (c: HTMLElement) =>
      Array.from(c.querySelectorAll("[name]"))
        .map((e) => e.getAttribute("name"))
        .filter((n) => !["profileId", "spoolId", "eventId", "kind"].includes(n!));
    expect(names(editForm(container).parentElement!)).toEqual(names(shared));
    for (const key of [
      "spool.event.type",
      "common.date",
      "spool.event.remaining",
      "spool.event.used",
      "spool.event.dry",
      "spool.event.newStatus",
      "common.note",
      "spool.event.onlyEstimate",
    ])
      expect(editForm(container).textContent, key).toContain(t(key));
  });

  it("a status event whose status cannot be read opens with no status chosen and says why", () => {
    const { container } = controls({
      initial: { ...EMPTY_EVENT_FORM, type: "status", at: "2026-07-10", note: "old text" },
      statusUnknown: true,
    });
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    expect((field(container, "newStatus") as HTMLSelectElement).value).toBe("");
    expect(screen.getByText(t("spool.event.edit.statusUnknown"))).toBeTruthy();
  });

  it("the known-status form shows no such explanation", () => {
    controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    expect(screen.queryByText(t("spool.event.edit.statusUnknown"))).toBeNull();
  });

  it("'Continue to the summary' posts to the PREVIEW action with kind edit, and never to the apply action", async () => {
    actions.previewSpoolEventChangeAction.mockClear();
    actions.applySpoolEventChangeAction.mockClear();
    const { container } = controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    fireEvent.submit(editForm(container));
    await waitFor(() => expect(actions.previewSpoolEventChangeAction).toHaveBeenCalledTimes(1));
    const posted = actions.previewSpoolEventChangeAction.mock.calls[0][1];
    expect([posted.get("kind"), posted.get("eventId"), posted.get("spoolId"), posted.get("profileId"), posted.get("usedG")]).toEqual([
      "edit",
      "5",
      "3",
      "1",
      "100",
    ]);
    expect(actions.applySpoolEventChangeAction).not.toHaveBeenCalled();
  });

  it("Delete posts to the preview action with kind delete and goes to the summary, with the 'Approve and delete' button", async () => {
    actions.previewSpoolEventChangeAction.mockClear();
    const del = planOf({
      kind: "delete",
      event: { id: 5, before: view(), after: null },
      snapshot: { before: planOf().snapshot.before, after: null },
    });
    actions.previewSpoolEventChangeAction.mockImplementation(async (_p, fd) => ({ errors: [], review: reviewOf(del), values: rawOf(fd) }));
    controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.delete.button") }));
    await screen.findByText(t("spool.event.review.title.delete", { code: "S-1" }));
    const posted = actions.previewSpoolEventChangeAction.mock.calls[0][1];
    expect([posted.get("kind"), posted.get("eventId")]).toEqual(["delete", "5"]);
    expect(screen.getByRole("button", { name: t("spool.event.review.confirm.delete") })).toBeTruthy();
    // a delete has no editor to go back to
    expect(screen.queryByRole("button", { name: t("spool.event.review.back") })).toBeNull();
  });

  it("an invalid edit stays in the form with the message and the typed text", async () => {
    actions.previewSpoolEventChangeAction.mockImplementation(async (_p, fd) => ({ errors: ["bad amount"], values: rawOf(fd) }));
    const { container } = controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    fireEvent.change(field(container, "usedG")!, { target: { value: "777" } });
    fireEvent.submit(editForm(container));
    await screen.findByText("bad amount");
    expect(field(container, "usedG")!.getAttribute("value")).toBe("777");
  });

  it("Back to editing brings the form back with what was typed; Cancel closes everything", async () => {
    const { container } = controls();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.edit.button") }));
    fireEvent.change(field(container, "usedG")!, { target: { value: "300" } });
    await goToSummary(container, reviewOf(), t("spool.event.review.title.edit", { code: "S-1" }));
    expect(field(container, "usedG")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("spool.event.review.back") }));
    expect(field(container, "usedG")!.getAttribute("value")).toBe("300");
    await goToSummary(container, reviewOf(), t("spool.event.review.title.edit", { code: "S-1" }));
    fireEvent.click(screen.getByRole("button", { name: t("common.cancel") }));
    expect(screen.queryByText(t("spool.event.review.title.edit", { code: "S-1" }))).toBeNull();
    expect(field(container, "usedG")).toBeNull();
  });
});

describe("the summary", () => {
  const panel = (plan: SpoolEventPlan, extra: Partial<React.ComponentProps<typeof SpoolEventReviewPanel>> = {}) =>
    renderLocalized(
      <SpoolEventReviewPanel
        profileId={1}
        spoolId={3}
        review={reviewOf(plan)}
        eventNames={NAMES}
        cancelHref="/filaments/1#keszlet"
        {...extra}
      />,
      "en",
    );

  it("lists the filled facts of a new print, and nothing for the empty ones", () => {
    const added = planOf({ kind: "add", event: { id: null, before: null, after: view() } });
    panel({ ...added, print: { failed: false, wasteG: 12.5, failReason: null, project: "Garage" } });
    const ev = within(screen.getByTestId("spool-event-review-event"));
    expect(ev.getByText(t("prints.waste.label")).closest("tr")!.textContent).toContain("12.5 g");
    expect(ev.getByText(t("prints.project")).closest("tr")!.textContent).toContain("Garage");
    expect(ev.queryByText(t("spool.use.failed"))).toBeNull();
    expect(ev.queryByText(t("prints.reason.label"))).toBeNull();
  });

  it("shows a failed new print with its reason", () => {
    panel(planOf({ print: { failed: true, wasteG: null, failReason: "clog", project: null } }));
    const ev = within(screen.getByTestId("spool-event-review-event"));
    expect(ev.getByText(t("spool.use.failed")).closest("tr")!.textContent).toContain(t("common.yes"));
    expect(ev.getByText(t("prints.reason.label")).closest("tr")!.textContent).toContain(t("prints.reason.clog"));
    expect(ev.queryByText(t("prints.waste.label"))).toBeNull();
  });

  it("an edit lists what differs in the event, the spool before and after, and the confirm button sends the change and the fingerprint", () => {
    const { container } = panel(planOf());
    const ev = within(screen.getByTestId("spool-event-review-event"));
    expect(ev.getByText(t("spool.event.used"))).toBeTruthy();
    // only the changed field is listed: the date is the same
    expect(ev.queryByText(t("common.date"))).toBeNull();
    const spool = within(screen.getByTestId("spool-event-review-spool"));
    expect(spool.getAllByRole("row")).toHaveLength(7); // the header and the six fields
    expect(container.querySelector('tr[data-changed="yes"]')!.textContent).toContain("650 g");
    expect((container.querySelector('input[name="fingerprint"]') as HTMLInputElement).value).toBe("a".repeat(64));
    expect((container.querySelector('input[name="change"]') as HTMLInputElement).value).toBe(JSON.stringify({ kind: "edit", eventId: 5 }));
    expect(screen.getByRole("button", { name: t("spool.event.review.confirm.edit") })).toBeTruthy();
  });

  it("the confirm button posts to the APPLY action with the change and the fingerprint of the plan it shows", async () => {
    actions.applySpoolEventChangeAction.mockClear();
    const { container } = panel(planOf());
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(actions.applySpoolEventChangeAction).toHaveBeenCalledTimes(1));
    const posted = actions.applySpoolEventChangeAction.mock.calls[0][1];
    expect([posted.get("spoolId"), posted.get("profileId"), posted.get("fingerprint")]).toEqual(["3", "1", "a".repeat(64)]);
    expect(posted.get("change")).toBe(JSON.stringify({ kind: "edit", eventId: 5 }));
  });

  it("shows the later events whose values move, old and new", () => {
    panel(
      planOf({
        laterEvents: [
          {
            id: 6,
            at: "2026-07-10",
            type: "print_use",
            before: { deltaG: -50, remainingG: 850, isEstimate: true },
            after: { deltaG: -50, remainingG: 650, isEstimate: true },
          },
        ],
      }),
    );
    const later = screen.getByTestId("spool-event-review-later");
    expect(later.textContent).toContain("850 g");
    expect(later.textContent).toContain("650 g");
  });

  it("warns that a hand edit of the spool is overwritten, with the old and new value of each field", () => {
    panel(planOf({ drift: [{ field: "remainingG", stored: 123, after: 650 }] }));
    const w = screen.getByTestId("spool-event-review-drift");
    expect(w.textContent).toContain(t("spool.event.review.drift"));
    expect(w.textContent).toContain("123 g");
    expect(w.textContent).toContain("650 g");
  });

  it("no drift, no warning", () => {
    panel(planOf());
    expect(screen.queryByTestId("spool-event-review-drift")).toBeNull();
  });

  it("a block names the changed event AND the unreadable one, and the confirm button is closed", () => {
    panel(planOf({ blocked: [{ reason: "statusUnknown", eventIds: [6] }] }));
    const b = screen.getByTestId("spool-event-review-blocked").textContent!;
    expect(b).toContain(NAMES[5]);
    expect(b).toContain(NAMES[6]);
    expect((screen.getByRole("button", { name: t("spool.event.review.confirm.edit") }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a block on a new event names the unreadable one with the add wording", () => {
    panel(
      planOf({
        kind: "add",
        event: { id: null, before: null, after: view() },
        snapshot: { before: null, after: planOf().snapshot.after },
        blocked: [{ reason: "statusUnknown", eventIds: [6] }],
      }),
    );
    expect(screen.getByTestId("spool-event-review-blocked").textContent).toContain(NAMES[6]);
    expect(screen.getByTestId("spool-event-review-blocked").textContent).toContain(
      t("spool.event.review.blockedAdd", { events: NAMES[6] }),
    );
  });

  it("a back-dated add has no 'before' of the event and no snapshot before; it lists what the new event holds", () => {
    panel(
      planOf({ kind: "add", event: { id: null, before: null, after: view() }, snapshot: { before: null, after: planOf().snapshot.after } }),
    );
    expect(screen.getByText(t("spool.event.review.title.add", { code: "S-1" }))).toBeTruthy();
    const ev = within(screen.getByTestId("spool-event-review-event"));
    expect(ev.getByText(t("spool.event.used"))).toBeTruthy();
    expect(screen.getByRole("button", { name: t("spool.event.review.confirm.add") })).toBeTruthy();
  });

  it("a change that alters nothing says so and cannot be confirmed", () => {
    panel(
      planOf({ event: { id: 5, before: view(), after: view() }, fields: FIELDS.map((f) => ({ ...f, changed: false, after: f.before })) }),
    );
    expect(screen.getByText(t("spool.event.review.nothing"))).toBeTruthy();
    expect((screen.getByRole("button", { name: t("spool.event.review.confirm.edit") }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a refused confirmation shows the message and a fresh summary of the current state", async () => {
    const fresh = reviewOf(planOf({ fingerprint: "b".repeat(64) }));
    actions.applySpoolEventChangeAction.mockImplementation(async () => ({ errors: [t("stock.error.eventPlanChanged")], review: fresh }));
    const { container } = panel(planOf());
    fireEvent.submit(container.querySelector("form")!);
    await screen.findByText(t("stock.error.eventPlanChanged"));
    expect((container.querySelector('input[name="fingerprint"]') as HTMLInputElement).value).toBe("b".repeat(64));
  });

  it("carries the catalog address to return to, only when there is one", () => {
    const withRet = panel(planOf(), { returnTo: "/catalog?q=pla" });
    expect((withRet.container.querySelector('input[name="returnTo"]') as HTMLInputElement).value).toBe("/catalog?q=pla");
    withRet.unmount();
    const without = panel(planOf());
    expect(without.container.querySelector('input[name="returnTo"]')).toBeNull();
  });
});
