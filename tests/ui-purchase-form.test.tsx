// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PurchaseForm, type ProfileOption } from "@/components/purchase-form";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

const actions = vi.hoisted(() => ({
  createPurchaseAction: vi.fn(async () => ({ errors: [] as string[] }) as { errors: string[] }),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const PROFILES: ProfileOption[] = [
  { id: 1, label: "DEMO Polymers DEMO PLA Basic · black", search: "demo polymers demo pla basic black", netWeightG: 1000 },
  { id: 2, label: "DEMO Polymers DEMO PETG · grey", search: "demo polymers demo petg grey", netWeightG: 1000 },
  { id: 3, label: "DEMO Flex Labs DEMO TPU 95A · red", search: "demo flex labs demo tpu 95a red", netWeightG: 500 },
];

afterEach(() => {
  actions.createPurchaseAction.mockReset();
  actions.createPurchaseAction.mockImplementation(async () => ({ errors: [] }));
});

const itemsOf = (container: HTMLElement) =>
  JSON.parse(container.querySelector<HTMLInputElement>('input[name="items"]')!.value) as Array<Record<string, string>>;
const addButton = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.className === "btn btn-sm")!;
const profileSelects = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLSelectElement>("select"));

describe("the purchase form: the order header", () => {
  it("starts with one blank item, today's date and the currency of the order", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    expect(itemsOf(container)).toHaveLength(1);
    expect(container.querySelector<HTMLInputElement>('input[name="purchasedAt"]')?.value).toBe("2026-12-01");
    expect(container.querySelector<HTMLInputElement>('input[aria-describedby="purchase-currency-hint"]')?.value).toBe("HUF");
  });

  it("the calculated total is the items plus the shipping minus the discount", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    const unitPrice = screen.getByLabelText(t("purchase.form.unitPrice"));
    fireEvent.change(unitPrice, { target: { value: "1000" } });
    fireEvent.change(container.querySelector('input[type="number"][max="200"]')!, { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(t("purchase.form.shipping")), { target: { value: "300" } });
    // items 2 x 1000 + shipping 300 = 2300: without a discount nothing is subtracted
    expect(container.textContent).toContain("calculated total: 2,300 HUF");
    fireEvent.change(screen.getByLabelText(t("purchase.form.discount")), { target: { value: "500" } });
    // 2300 - 500 = 1800 (a discount that is added instead would read 2,800)
    expect(container.textContent).toContain("calculated total: 1,800 HUF");
    expect(container.querySelector<HTMLInputElement>('input[name="orderTotal"]')!.placeholder).toBe("calculated: 1,800 HUF");
    expect(container.textContent).not.toContain("2,800");
  });

  it("a price, shipping and discount typed with the decimal comma are read as numbers", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(screen.getByLabelText(t("purchase.form.unitPrice")), { target: { value: "1,5" } });
    fireEvent.change(container.querySelector('input[type="number"][max="200"]')!, { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(t("purchase.form.shipping")), { target: { value: "0,5" } });
    expect(container.textContent).toContain("calculated total: 3.5 HUF");
  });

  it("an item without a price leaves the total unknown, shipping and discount do not change that", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(screen.getByLabelText(t("purchase.form.shipping")), { target: { value: "300" } });
    fireEvent.change(screen.getByLabelText(t("purchase.form.discount")), { target: { value: "500" } });
    expect(container.textContent).not.toContain("calculated total");
  });

  it("the currency is shown read-only and has no name, so a typed or submitted value is never read", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    const currency = container.querySelector<HTMLInputElement>('input[aria-describedby="purchase-currency-hint"]')!;
    expect(currency.readOnly).toBe(true);
    expect(currency.hasAttribute("name")).toBe(false);
    fireEvent.change(currency, { target: { value: "eurox" } });
    expect(currency.value).toBe("HUF");
  });

  it("the submit is disabled when there is no profile to buy", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={[]} today="2026-12-01" />, "en");
    expect(container.querySelector<HTMLButtonElement>("button.btn-primary")!.disabled).toBe(true);
  });

  it("errors from the save action are listed in an alert", async () => {
    actions.createPurchaseAction.mockImplementation(async () => ({ errors: ["Quantity must be positive"] }));
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.submit(container.querySelector("form")!);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Quantity must be positive");
    await waitFor(() => expect(actions.createPurchaseAction).toHaveBeenCalledTimes(1));
  });
});

describe("the purchase form: the item rows", () => {
  it("choosing a profile and typing the quantity and price is kept in the items the form submits", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(profileSelects(container)[0], { target: { value: "2" } });
    // the quantity of the item row is the number input capped at 200 (the totals above it are decimal text fields)
    const quantity = container.querySelector<HTMLInputElement>('input[type="number"][max="200"]')!;
    fireEvent.change(quantity, { target: { value: "3" } });
    const [first] = itemsOf(container);
    expect(first.profileId).toBe("2");
    expect(first.quantity).toBe("3");
  });

  it("add appends a blank row, and its delete control removes that row again", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.click(addButton(container));
    expect(itemsOf(container)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: t("purchase.form.itemDeleteAria", { n: 2 }) }));
    expect(itemsOf(container)).toHaveLength(1);
  });

  it("the only row cannot be removed, with two rows each can, and removing one locks the last again", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    const remove = (n: number) => screen.getByRole("button", { name: t("purchase.form.itemDeleteAria", { n }) }) as HTMLButtonElement;
    expect(remove(1).disabled).toBe(true);
    fireEvent.click(remove(1));
    expect(itemsOf(container)).toHaveLength(1);
    fireEvent.click(addButton(container));
    expect(remove(1).disabled).toBe(false);
    expect(remove(2).disabled).toBe(false);
    fireEvent.click(remove(1));
    expect(itemsOf(container)).toHaveLength(1);
    expect(remove(1).disabled).toBe(true);
  });

  it("the profile list narrows to the words typed in the filter, keeping the chosen profiles", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    const filter = screen.getByLabelText(t("purchase.form.filterAria")) as HTMLInputElement;
    fireEvent.change(filter, { target: { value: "petg" } });
    const options = Array.from(profileSelects(container)[0].options).map((o) => o.value);
    expect(options).toEqual(["", "2"]);
    fireEvent.change(filter, { target: { value: "" } });
    expect(profileSelects(container)[0].options.length).toBe(PROFILES.length + 1);
  });

  it("a profile that is already chosen stays in the list even when the filter does not match it", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(profileSelects(container)[0], { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(t("purchase.form.filterAria")), { target: { value: "petg" } });
    const options = Array.from(profileSelects(container)[0].options).map((o) => o.value);
    expect(options).toContain("3");
  });
});
