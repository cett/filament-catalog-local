// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EquipmentForms } from "@/components/equipment-form";
import { ProfileForm } from "@/components/profile-form";
import { PurchaseForm } from "@/components/purchase-form";
import { renderLocalized } from "./ui-helpers";

// The error block of the three forms, pinned as literal outerHTML strings taken from the components BEFORE the shared
// FormErrors component exists. The three blocks are not the same bytes (the purchase form has no heading and no mt-1 on
// the list), so the shared component has to reproduce each of them exactly.

const actions = vi.hoisted(() => ({
  saveProfileAction: vi.fn(),
  createPurchaseAction: vi.fn(),
  savePrinterAction: vi.fn(),
  saveDryerAction: vi.fn(),
  clearPrinterAction: vi.fn(async () => undefined),
  clearDryerAction: vi.fn(async () => undefined),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("@/app/equipment-actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const ERRORS = ["First problem", "Second problem"];
// the English heading of both the equipment form and the profile form is "Could not save:"
const WITH_HEADING =
  '<div role="alert" class="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"><p class="font-medium">Could not save:</p><ul class="mt-1 list-inside list-disc"><li>First problem</li><li>Second problem</li></ul></div>';
const WITHOUT_HEADING =
  '<div role="alert" class="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"><ul class="list-inside list-disc"><li>First problem</li><li>Second problem</li></ul></div>';
const DUPLICATE =
  '<div role="alert" class="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"><ul class="list-inside list-disc"><li>Same</li><li>Same</li></ul></div>';

async function alertOf(container: HTMLElement, formIndex = 0): Promise<string> {
  fireEvent.submit(container.querySelectorAll("form")[formIndex]);
  return (await screen.findByRole("alert")).outerHTML;
}

describe("the error blocks of the three forms, byte for byte", () => {
  it("the equipment form: a heading, the list with mt-1, one item per message", async () => {
    actions.savePrinterAction.mockImplementation(async () => ({ ok: false, errors: ERRORS }));
    const { container } = renderLocalized(<EquipmentForms equipment={{ printer: null, dryer: null }} />, "en");
    expect(await alertOf(container)).toBe(WITH_HEADING);
  });

  it("the profile form: a heading, the list with mt-1, one item per message", async () => {
    actions.saveProfileAction.mockImplementation(async () => ({ errors: ERRORS }));
    const { container } = renderLocalized(<ProfileForm initial={{ manufacturer: "A" }} origins={{}} specs={[]} countries={[]} />, "en");
    expect(await alertOf(container)).toBe(WITH_HEADING);
  });

  it("the purchase form: NO heading and NO mt-1 on the list", async () => {
    actions.createPurchaseAction.mockImplementation(async () => ({ errors: ERRORS }));
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={[]} today="2026-12-01" />, "en");
    expect(await alertOf(container)).toBe(WITHOUT_HEADING);
  });

  it("two equal messages stay two items (the key is the message, React only warns about it)", async () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      actions.createPurchaseAction.mockImplementation(async () => ({ errors: ["Same", "Same"] }));
      const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={[]} today="2026-12-01" />, "en");
      expect(await alertOf(container)).toBe(DUPLICATE);
    } finally {
      warn.mockRestore();
    }
  });
});
