// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PurchaseForm, type ProfileOption, type PurchaseEditInit } from "@/components/purchase-form";
import { tFor } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import type { PurchaseReview, PurchaseReviewState } from "@/lib/purchase-review";
import type { PurchasePlan } from "@/server/stock";
import { renderLocalized } from "./ui-helpers";

// The edit mode of the purchase form and the summary step: the form posts to the PREVIEW action, the summary shows the plan it gets
// back, and only the confirm button posts to the APPLY action, with the input and the fingerprint of that very plan.
const actions = vi.hoisted(() => ({
  createPurchaseAction: vi.fn(async (): Promise<PurchaseReviewState> => ({ errors: [] })),
  previewPurchaseUpdateAction: vi.fn<(prev: PurchaseReviewState, fd: FormData) => Promise<PurchaseReviewState>>(async () => ({
    errors: [],
  })),
  applyPurchaseUpdateAction: vi.fn<(prev: PurchaseReviewState, fd: FormData) => Promise<PurchaseReviewState>>(async () => ({ errors: [] })),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const f = makeFormat("en");
const PROFILES: ProfileOption[] = [
  { id: 1, label: "Maker One PLA · black", search: "maker one pla black", netWeightG: 1000 },
  { id: 2, label: "Maker Two PETG · grey", search: "maker two petg grey", netWeightG: 1000 },
  { id: 3, label: "Maker Three TPU · red", search: "maker three tpu red", netWeightG: 500 },
];
/** Item 11 is untouched; item 12 has two touched spools. */
const EDIT: PurchaseEditInit = {
  id: 7,
  header: {
    purchasedAt: "2026-11-20",
    seller: "Shop A",
    sellerUrl: "",
    orderReference: "R-1",
    currency: "EUR",
    shippingTotal: "5",
    discountTotal: "",
    orderTotal: "",
    notes: "stored note",
  },
  items: [
    {
      id: 11,
      profileId: "1",
      variant: "",
      quantity: "2",
      unitPrice: "20",
      shippingShare: "",
      discountShare: "",
      touchedCodes: [],
      minQuantity: 1,
    },
    {
      id: 12,
      profileId: "2",
      variant: "matte",
      quantity: "3",
      unitPrice: "30",
      shippingShare: "1",
      discountShare: "2",
      touchedCodes: ["FC-0001", "FC-0002"],
      minQuantity: 2,
    },
  ],
};

const planOf = (over: Partial<PurchasePlan> = {}): PurchasePlan => ({
  header: [],
  items: [],
  spoolsToCreate: [],
  spoolsToDelete: [],
  spoolsToMove: [],
  blocked: [],
  costBefore: { perItem: [{ itemId: 11, index: null, effective: 2000, quantity: 2 }], total: 4000 },
  costAfter: { perItem: [{ itemId: 11, index: 0, effective: 2500, quantity: 2 }], total: 5000 },
  warnings: [],
  fingerprint: "a".repeat(64),
  ...over,
});
const reviewOf = (plan: PurchasePlan, currency = "EUR"): PurchaseReview => ({
  plan,
  input: JSON.stringify({ currency, items: [{ profileId: 1, variant: "" }] }),
});

afterEach(() => {
  for (const a of Object.values(actions)) a.mockReset();
  actions.createPurchaseAction.mockImplementation(async () => ({ errors: [] }));
  actions.previewPurchaseUpdateAction.mockImplementation(async () => ({ errors: [] }));
  actions.applyPurchaseUpdateAction.mockImplementation(async () => ({ errors: [] }));
});

const edit = () => renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" edit={EDIT} />, "en");
const input = (c: HTMLElement, name: string) => c.querySelector<HTMLInputElement>(`input[name="${name}"]`);
const itemsOf = (c: HTMLElement) => JSON.parse(input(c, "items")!.value) as Array<Record<string, string>>;
const selects = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLSelectElement>("select"));
const qtyInputs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLInputElement>('input[type="number"][max="200"]'));
const removal = (n: number) => screen.getByRole("button", { name: t("purchase.form.itemDeleteAria", { n }) }) as HTMLButtonElement;
/** The editor form (the summary is a form too, and comes first in the page while it is shown). */
const form = (c: HTMLElement) => input(c, "items")!.closest("form")!;
/** What the real actions hand back with their state: the raw values of the submitted form. */
const rawOf = (fd: FormData) =>
  Object.fromEntries(Array.from(fd.entries()).filter(([, v]) => typeof v === "string")) as Record<string, string>;
const goToSummary = async (c: HTMLElement, review: PurchaseReview) => {
  actions.previewPurchaseUpdateAction.mockImplementation(async (_p, fd) => ({ errors: [], review, values: rawOf(fd) }));
  fireEvent.submit(form(c));
  await screen.findByText(t("purchase.update.review.title"));
};

describe("the purchase form in edit mode", () => {
  it("is prefilled from the stored purchase: the header, the items with their stored ids, the purchase id", () => {
    const { container } = edit();
    expect(input(container, "id")!.value).toBe("7");
    expect(input(container, "purchasedAt")!.value).toBe("2026-11-20");
    expect(input(container, "seller")!.value).toBe("Shop A");
    expect(input(container, "orderReference")!.value).toBe("R-1");
    // the currency is shown, not edited: the system currency (HUF here), whatever the stored row holds
    expect(container.querySelector<HTMLInputElement>('input[aria-describedby="purchase-currency-hint"]')!.value).toBe("HUF");
    expect(input(container, "shippingTotal")!.value).toBe("5");
    expect(input(container, "notes")!.value).toBe("stored note");
    expect(itemsOf(container)).toEqual([
      { id: "11", profileId: "1", variant: "", quantity: "2", unitPrice: "20", shippingShare: "", discountShare: "" },
      { id: "12", profileId: "2", variant: "matte", quantity: "3", unitPrice: "30", shippingShare: "1", discountShare: "2" },
    ]);
  });

  it("the currency note shows only when the stored currency differs from the system currency (EUR row, HUF system here)", () => {
    const differs = edit().container.querySelector('[role="note"]');
    expect(differs?.textContent).toContain("recorded in EUR");
    const same = renderLocalized(<PurchaseForm systemCurrency="EUR" profiles={PROFILES} today="2026-12-01" edit={EDIT} />, "en").container;
    expect(same.querySelector('[role="note"]')).toBeNull();
  });

  it("has no save button: it goes on to the summary, and posts to the preview action, not to the create action", async () => {
    const { container } = edit();
    expect(screen.getByRole("button", { name: t("purchase.edit.toReview") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("purchase.form.submit") })).toBeNull();
    fireEvent.submit(form(container));
    await waitFor(() => expect(actions.previewPurchaseUpdateAction).toHaveBeenCalledTimes(1));
    expect(actions.createPurchaseAction).not.toHaveBeenCalled();
    const posted = actions.previewPurchaseUpdateAction.mock.calls[0][1];
    expect(posted.get("id")).toBe("7");
    expect(posted.get("seller")).toBe("Shop A");
    expect(JSON.parse(String(posted.get("items")))).toHaveLength(2);
  });

  it("the new-purchase form is unchanged: create action, no id, no review", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    expect(input(container, "id")).toBeNull();
    expect(screen.getByRole("button", { name: t("purchase.form.submit") })).toBeTruthy();
    expect(input(container, "receivedAt")).not.toBeNull();
    expect(input(container, "location")).not.toBeNull();
  });

  it("an item with touched spools has its product and removal closed, the reasons with the codes, and a lowest quantity", () => {
    const { container } = edit();
    expect(selects(container).map((s) => s.disabled)).toEqual([false, true]);
    expect([removal(1).disabled, removal(2).disabled]).toEqual([false, true]);
    expect(qtyInputs(container).map((q) => q.min)).toEqual(["1", "2"]);
    const locks = screen.getByTestId("purchase-item-locks");
    expect(locks.textContent).toContain(t("purchase.edit.lock.product", { count: 2, codes: "FC-0001, FC-0002" }));
    expect(locks.textContent).toContain(t("purchase.edit.lock.remove", { count: 2, codes: "FC-0001, FC-0002" }));
    expect(locks.textContent).toContain(t("purchase.edit.lock.quantity", { min: 2, count: 2 }));
    // the untouched item has no reasons
    expect(screen.getAllByTestId("purchase-item-locks")).toHaveLength(1);
  });

  it("an open item can change its product and be removed; the closed one cannot be removed by a click either", () => {
    const { container } = edit();
    fireEvent.change(selects(container)[0], { target: { value: "3" } });
    expect(itemsOf(container)[0].profileId).toBe("3");
    fireEvent.click(removal(2));
    expect(itemsOf(container)).toHaveLength(2);
    fireEvent.click(removal(1));
    expect(itemsOf(container).map((i) => i.id)).toEqual(["12"]);
  });

  it("the received date and the location appear only while new spools will be created", () => {
    const { container } = edit();
    expect(input(container, "receivedAt")).toBeNull();
    expect(input(container, "location")).toBeNull();
    fireEvent.change(qtyInputs(container)[0], { target: { value: "3" } }); // above the stored 2
    expect(input(container, "receivedAt")).not.toBeNull();
    expect(input(container, "location")).not.toBeNull();
    fireEvent.change(qtyInputs(container)[0], { target: { value: "2" } }); // back to the stored quantity
    expect(input(container, "receivedAt")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("purchase.form.addItem") })); // a new item
    expect(input(container, "receivedAt")).not.toBeNull();
    expect(itemsOf(container)[2].id).toBe("");
  });

  it("the items header counts only the NEW spools (never the stored ones), and says so when there are none", () => {
    const { container } = edit();
    const headerOf = () =>
      Array.from(container.querySelectorAll("h2")).find((h) => h.textContent!.startsWith(t("purchase.form.items")))!.textContent!;
    // stored 2 + 3 pieces: nothing is created, the old create-mode sentence (5 spools) must not appear
    expect(headerOf()).toContain(t("purchase.edit.itemsCreatedNone"));
    expect(headerOf()).not.toContain(t("purchase.form.itemsCreated", { count: 5 }));
    // one stored item grows by two
    fireEvent.change(qtyInputs(container)[0], { target: { value: "4" } });
    expect(headerOf()).toContain(t("purchase.edit.itemsCreated", { count: 2 }));
    // a new item of one piece joins: 2 + 1
    fireEvent.click(screen.getByRole("button", { name: t("purchase.form.addItem") }));
    expect(headerOf()).toContain(t("purchase.edit.itemsCreated", { count: 3 }));
    // a stored item that shrinks creates nothing and does not take away from the others
    fireEvent.change(qtyInputs(container)[1], { target: { value: "2" } });
    expect(headerOf()).toContain(t("purchase.edit.itemsCreated", { count: 3 }));
    // the singular form
    fireEvent.change(qtyInputs(container)[0], { target: { value: "2" } });
    expect(headerOf()).toContain(t("purchase.edit.itemsCreated", { count: 1 }));
  });

  it("the received date label says it is for the new spools; the create form keeps its own wording and counts every piece", () => {
    const { container } = edit();
    fireEvent.change(qtyInputs(container)[0], { target: { value: "3" } });
    expect(screen.getByLabelText(t("purchase.edit.receivedAt"))).toBeTruthy();
    expect(screen.queryByLabelText(t("purchase.form.receivedAt"))).toBeNull();
    const created = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(created.container.querySelector('input[type="number"][max="200"]')!, { target: { value: "2" } });
    expect(created.container.textContent).toContain(t("purchase.form.itemsCreated", { count: 2 }));
    expect(created.container.textContent).not.toContain(t("purchase.edit.itemsCreated", { count: 2 }));
    expect(screen.getAllByLabelText(t("purchase.form.receivedAt"))).toHaveLength(1);
  });

  it("a failure of the preview is listed and the typed values stay", async () => {
    actions.previewPurchaseUpdateAction.mockImplementation(async (_p, fd) => ({
      errors: ["The change cannot be carried out"],
      values: rawOf(fd),
    }));
    const { container } = edit();
    fireEvent.change(input(container, "seller")!, { target: { value: "Typed" } });
    fireEvent.submit(form(container));
    expect((await screen.findByRole("alert")).textContent).toContain("The change cannot be carried out");
    expect(input(container, "seller")!.value).toBe("Typed");
    expect(screen.queryByText(t("purchase.update.review.title"))).toBeNull();
  });
});

describe("the summary step", () => {
  const full = planOf({
    header: [
      { field: "seller", before: "Shop A", after: "Shop B" },
      { field: "shippingTotal", before: 5, after: null },
      { field: "purchasedAt", before: "2026-11-20", after: "2026-11-21" },
    ],
    items: [
      {
        kind: "changed",
        itemId: 11,
        index: 0,
        before: { profileId: 1, variant: null, quantity: 2, unitPrice: 20, shippingShare: null, discountShare: null },
        after: { profileId: 3, variant: null, quantity: 4, unitPrice: 25, shippingShare: null, discountShare: null },
      },
      {
        kind: "added",
        itemId: null,
        index: 1,
        before: null,
        after: { profileId: 2, variant: "new", quantity: 1, unitPrice: 9, shippingShare: null, discountShare: null },
      },
      {
        kind: "removed",
        itemId: 12,
        index: null,
        before: { profileId: 2, variant: "matte", quantity: 3, unitPrice: 30, shippingShare: 1, discountShare: 2 },
        after: null,
      },
    ],
    spoolsToCreate: [
      { index: 0, itemId: 11, profileId: 3, count: 2 },
      { index: 1, itemId: null, profileId: 2, count: 1 },
    ],
    spoolsToDelete: [
      { id: 5, code: "FC-0005", itemId: 12 },
      { id: 6, code: "FC-0006", itemId: 12 },
    ],
    spoolsToMove: [{ id: 8, code: "FC-0008", fromProfileId: 1, toProfileId: 3, initialWeightG: 500 }],
    costBefore: {
      perItem: [
        { itemId: 11, index: null, effective: 2000, quantity: 2 },
        { itemId: 12, index: null, effective: 3300, quantity: 3 },
      ],
      total: 13900,
    },
    costAfter: {
      perItem: [
        { itemId: 11, index: 0, effective: 2500, quantity: 4 },
        { itemId: null, index: 1, effective: null, quantity: 1 },
      ],
      total: null,
    },
    warnings: [{ key: "purchase.update.warn.currency", params: { from: "EUR", to: "HUF" } }],
  });
  const fullReview: PurchaseReview = {
    plan: full,
    input: JSON.stringify({
      currency: "HUF",
      items: [
        { profileId: 3, variant: "" },
        { profileId: 2, variant: "new" },
      ],
    }),
  };

  it("a currency change needs the confirmation checkbox (required); a row in the same currency does not show it", async () => {
    const changed = edit();
    await goToSummary(changed.container, reviewOf(planOf(), "HUF"));
    const box = changed.container.querySelector<HTMLInputElement>('input[name="confirm_currency"]');
    expect(box).not.toBeNull();
    expect(box!.required).toBe(true);
    const same = edit();
    await goToSummary(same.container, reviewOf(planOf(), "EUR"));
    expect(same.container.querySelector('input[name="confirm_currency"]')).toBeNull();
  });

  it("replaces the form: the form is hidden, nothing was saved, and it says so", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    expect(form(container).hidden).toBe(true);
    expect(screen.getByText(t("purchase.update.review.sub"))).toBeTruthy();
    expect(actions.applyPurchaseUpdateAction).not.toHaveBeenCalled();
  });

  it("lists the header changes with the old and new value, and only the changed fields", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    const rows = within(screen.getByTestId("purchase-review-header")).getAllByRole("row").slice(1);
    expect(rows.map((r) => Array.from(r.querySelectorAll("td")).map((c) => c.textContent))).toEqual([
      [t("purchase.form.seller"), "Shop A", "Shop B"],
      [t("purchase.form.shipping"), "5", "—"],
      [t("purchase.form.date"), f.date("2026-11-20"), f.date("2026-11-21")],
    ]);
  });

  it("lists the changed, added and removed items, a changed item with only the fields that changed", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    const items = within(screen.getByTestId("purchase-review-items"));
    const li = items.getAllByRole("listitem").filter((e) => e.hasAttribute("data-kind"));
    expect(li.map((e) => e.getAttribute("data-kind"))).toEqual(["changed", "added", "removed"]);
    const changed = li[0].textContent!;
    expect(changed).toContain(`${t("purchase.form.profile")}: Maker One PLA · black → Maker Three TPU · red`);
    expect(changed).toContain(`${t("purchase.form.qty")}: 2 → 4`);
    expect(changed).toContain(`${t("purchase.form.unitPrice")}: ${f.num(20, 2)} → ${f.num(25, 2)}`);
    expect(changed).not.toContain(t("purchase.form.variant")); // the variant did not change
    expect(li[1].textContent).toContain("Maker Two PETG · grey · new");
    expect(li[2].textContent).toContain("Maker Two PETG · grey · matte");
  });

  it("names the spools: how many are created, the codes that are deleted, the codes that move and where to", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    expect(screen.getByTestId("review-create").textContent).toBe(t("purchase.update.review.create", { count: 3 }));
    expect(screen.getByTestId("review-delete").textContent).toContain(t("purchase.update.review.delete", { count: 2 }));
    expect(screen.getByTestId("review-delete").textContent).toContain("FC-0005, FC-0006");
    expect(screen.getByTestId("review-move").textContent).toContain("FC-0008");
    expect(screen.getByTestId("review-move").textContent).toContain("Maker Three TPU · red");
  });

  it("shows the cost per spool before and after, the totals, and an unknown value as a dash", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    const rows = within(screen.getByTestId("purchase-review-costs")).getAllByRole("row").slice(1);
    const cells = rows.map((r) => Array.from(r.querySelectorAll("td")).map((c) => c.textContent));
    expect(cells).toEqual([
      ["Maker Three TPU · red", f.money(2000, "EUR"), f.money(2500, "HUF")],
      ["Maker Two PETG · grey · new", "—", "—"],
      ["Maker Two PETG · grey", f.money(3300, "EUR"), "—"],
      [t("purchase.update.review.total"), f.money(13900, "EUR"), "—"],
    ]);
  });

  it("shows the warnings", async () => {
    const { container } = edit();
    await goToSummary(container, fullReview);
    expect(screen.getByTestId("purchase-review-warnings").textContent).toContain(
      t("purchase.update.warn.currency", { from: "EUR", to: "HUF" }),
    );
  });

  it("a plan without changes says nothing changes and has no empty sections", async () => {
    const { container } = edit();
    await goToSummary(container, reviewOf(planOf()));
    expect(screen.getByText(t("purchase.update.review.nothing"))).toBeTruthy();
    for (const id of ["purchase-review-header", "purchase-review-items", "purchase-review-spools", "purchase-review-warnings"])
      expect(screen.queryByTestId(id)).toBeNull();
  });

  it("'Back to editing' returns to the form with everything that was typed, and a new preview shows the summary again", async () => {
    const { container } = edit();
    fireEvent.change(input(container, "seller")!, { target: { value: "Typed" } });
    fireEvent.change(qtyInputs(container)[0], { target: { value: "5" } });
    await goToSummary(container, reviewOf(planOf()));
    fireEvent.click(screen.getByRole("button", { name: t("purchase.update.review.back") }));
    expect(screen.queryByText(t("purchase.update.review.title"))).toBeNull();
    expect(form(container).hidden).toBe(false);
    expect(input(container, "seller")!.value).toBe("Typed");
    expect(itemsOf(container)[0].quantity).toBe("5");
    // the second round trip: the same screen again
    await goToSummary(container, reviewOf(planOf({ fingerprint: "b".repeat(64) })));
    expect(form(container).hidden).toBe(true);
  });

  it("'Approve and save' posts the purchase id, the exact input and the fingerprint of the plan that was shown", async () => {
    const { container } = edit();
    const review = reviewOf(planOf({ fingerprint: "c".repeat(64) }));
    await goToSummary(container, review);
    fireEvent.submit(screen.getByTestId("purchase-update-review"));
    await waitFor(() => expect(actions.applyPurchaseUpdateAction).toHaveBeenCalledTimes(1));
    const posted = actions.applyPurchaseUpdateAction.mock.calls[0][1];
    expect(posted.get("id")).toBe("7");
    expect(posted.get("input")).toBe(review.input);
    expect(posted.get("fingerprint")).toBe("c".repeat(64));
    expect(actions.previewPurchaseUpdateAction).toHaveBeenCalledTimes(1);
  });

  it("when the server refuses, the message is shown and the summary is replaced by the fresh one (new fingerprint, new content)", async () => {
    const { container } = edit();
    await goToSummary(container, reviewOf(planOf({ fingerprint: "c".repeat(64) })));
    const fresh = planOf({ fingerprint: "d".repeat(64), spoolsToDelete: [{ id: 9, code: "FC-0009", itemId: 11 }] });
    actions.applyPurchaseUpdateAction.mockImplementation(async () => ({ errors: [t("stock.error.planChanged")], review: reviewOf(fresh) }));
    fireEvent.submit(screen.getByTestId("purchase-update-review"));
    expect((await screen.findByRole("alert")).textContent).toContain(t("stock.error.planChanged"));
    expect(screen.getByTestId("review-delete").textContent).toContain("FC-0009");
    // the next confirmation carries the NEW fingerprint
    actions.applyPurchaseUpdateAction.mockClear();
    fireEvent.submit(screen.getByTestId("purchase-update-review"));
    await waitFor(() => expect(actions.applyPurchaseUpdateAction).toHaveBeenCalledTimes(1));
    expect(actions.applyPurchaseUpdateAction.mock.calls[0][1].get("fingerprint")).toBe("d".repeat(64));
  });

  it("a plan with a block cannot be confirmed", async () => {
    const { container } = edit();
    await goToSummary(container, reviewOf(planOf({ blocked: [{ reason: "product", itemId: 12, spoolCodes: ["FC-0001"] }] })));
    expect((screen.getByRole("button", { name: t("purchase.update.review.confirm") }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("an open plan can be confirmed, and Cancel leaves for the purchases list", async () => {
    const { container } = edit();
    await goToSummary(container, reviewOf(planOf()));
    expect((screen.getByRole("button", { name: t("purchase.update.review.confirm") }) as HTMLButtonElement).disabled).toBe(false);
    const cancel = within(screen.getByTestId("purchase-update-review")).getByText(t("common.cancel"));
    expect(cancel.getAttribute("href")).toBe("/purchases");
  });
});
