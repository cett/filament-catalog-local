// @vitest-environment jsdom
// Reference slice: see docs/reference-slice.md

import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EquipmentForms, type DryerRow } from "@/components/equipment-form";
import type { DryerProfile, Equipment } from "@/lib/equipment";
import { renderLocalized } from "./ui-helpers";

vi.mock("@/app/equipment-actions", () => ({
  savePrinterAction: vi.fn(),
  saveDryerAction: vi.fn(),
  clearPrinterAction: vi.fn(),
  clearDryerAction: vi.fn(),
  addDryerAction: vi.fn(),
  updateDryerAction: vi.fn(),
  deleteDryerAction: vi.fn(),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const DEFAULT_DRYER: DryerProfile = { name: "DEMO Dryer", minC: 35, maxC: 65, zones: 1, capacitySpools: 2, powerW: 120 };
const ROWS: DryerRow[] = [
  { id: 7, isDefault: true, ...DEFAULT_DRYER },
  { id: 9, isDefault: false, name: "DEMO Second", minC: null, maxC: 80, zones: null, capacitySpools: null, powerW: null },
  { id: 12, isDefault: false, name: null, minC: null, maxC: null, zones: null, capacitySpools: null, powerW: null },
];
const EQUIPMENT: Equipment = { printer: null, dryer: DEFAULT_DRYER };

/** The form of one dryer row: the form that holds its hidden id. */
const rowForm = (container: HTMLElement, id: number) =>
  container.querySelector(`form input[type="hidden"][name="id"][value="${id}"]`)?.closest("form") as HTMLFormElement;

describe("the dryer list on the equipment page", () => {
  it("each dryer other than the default has a card of its own, with its id in a hidden field", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={EQUIPMENT} dryers={ROWS} />, "en");
    expect(rowForm(container, 9)).toBeTruthy();
    expect(rowForm(container, 12)).toBeTruthy();
    expect(rowForm(container, 7)).toBeUndefined();
    // a card per dryer: printer, the default dryer, the two others, and the add form
    expect(container.querySelectorAll("form")).toHaveLength(5);
  });

  it("the field ids of two dryer cards do not clash, and the default card keeps its own ids", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={EQUIPMENT} dryers={ROWS} />, "en");
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    const dups = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect([...new Set(dups)]).toEqual([]);
    expect(ids).toContain("eq-dryer-9-name");
    expect(ids).toContain("eq-dryer-12-name");
    expect(ids).toContain("eq-dryer-name");
  });

  it("a card that is not the default offers Make default and Delete; the default card offers neither", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={EQUIPMENT} dryers={ROWS} />, "en");
    const row = within(rowForm(container, 9));
    const makeDefault = row.getByRole("button", { name: "Make default" });
    expect(makeDefault.getAttribute("name")).toBe("setDefault");
    expect(makeDefault.getAttribute("value")).toBe("yes");
    expect(row.getByRole("button", { name: "Delete" })).toBeTruthy();
    const defaultCard = within(container.querySelector("#eq-dryer-name")!.closest("form") as HTMLElement);
    expect(defaultCard.queryByRole("button", { name: "Make default" })).toBeNull();
    expect(defaultCard.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("an unnamed dryer is titled from the translation, and the new-dryer form sits behind a collapsed details", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={EQUIPMENT} dryers={ROWS} />, "en");
    expect(screen.getByText("Unnamed dryer")).toBeTruthy();
    const details = container.querySelector("details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe("Add a dryer");
  });

  it("the blank-save hint is only on the printer and the default dryer: a dryer of the list and a new one do not delete on a blank save", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={EQUIPMENT} dryers={ROWS} />, "en");
    const hint = "If you leave every field blank, saving removes the details.";
    expect(screen.getAllByText(hint)).toHaveLength(2);
    expect(rowForm(container, 9).textContent).not.toContain(hint);
    expect(container.querySelector("details")?.textContent).not.toContain(hint);
  });

  it("with no default dryer there is no add form: the dryer card itself adds the first one", () => {
    const { container } = renderLocalized(<EquipmentForms equipment={{ printer: null, dryer: null }} dryers={[]} />, "en");
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelectorAll("form")).toHaveLength(2);
  });
});
