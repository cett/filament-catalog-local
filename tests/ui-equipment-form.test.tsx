// @vitest-environment jsdom
// Reference slice: see docs/reference-slice.md
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EquipmentForms } from "@/components/equipment-form";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import type { DryerProfile, Equipment, PrinterProfile } from "@/lib/equipment";
import { renderLocalized } from "./ui-helpers";

const actions = vi.hoisted(() => ({
  savePrinterAction: vi.fn(
    async () => ({ ok: false, errors: [] as string[] }) as { ok: boolean; errors: string[]; values?: Record<string, string> },
  ),
  saveDryerAction: vi.fn(
    async () => ({ ok: false, errors: [] as string[] }) as { ok: boolean; errors: string[]; values?: Record<string, string> },
  ),
  clearPrinterAction: vi.fn(async () => undefined),
  clearDryerAction: vi.fn(async () => undefined),
  addDryerAction: vi.fn(async () => ({ ok: false, errors: [] as string[] })),
  updateDryerAction: vi.fn(async () => ({ ok: false, errors: [] as string[] })),
  deleteDryerAction: vi.fn(async () => undefined),
}));
vi.mock("@/app/equipment-actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");

const SAVED_PRINTER: PrinterProfile = {
  name: "DEMO Printer",
  maxNozzleC: 260,
  maxBedC: 100,
  enclosed: true,
  heatedChamber: false,
  maxChamberC: null,
  heatedToolheads: 1,
  hardenedNozzle: null,
  buildVolume: "DEMO 200 x 200 x 200",
};
const SAVED_DRYER: DryerProfile = { name: "DEMO Dryer", minC: 35, maxC: 65, zones: 1, capacitySpools: 2, powerW: 120 };
const NONE: Equipment = { printer: null, dryer: null };
const SAVED_BOTH: Equipment = { printer: SAVED_PRINTER, dryer: SAVED_DRYER };

const field = (id: string) => document.getElementById(id) as HTMLInputElement | HTMLSelectElement;
/** The form the action was called with: the server action receives (previous state, FormData). */
const sentForm = (mock: { mock: { calls: unknown[][] } }) => mock.mock.calls[0][1] as FormData;
const printerForm = (container: HTMLElement) => container.querySelectorAll("form")[0] as HTMLFormElement;
const dryerForm = (container: HTMLElement) => container.querySelectorAll("form")[1] as HTMLFormElement;

let savedResolve: ((v: { ok: boolean; errors: string[] }) => void) | null = null;

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
});
afterEach(() => {
  actions.savePrinterAction.mockImplementation(async () => ({ ok: false, errors: [] }));
  actions.saveDryerAction.mockImplementation(async () => ({ ok: false, errors: [] }));
  savedResolve = null;
});

describe("the equipment form: the saved values", () => {
  it("the fields show the saved printer values, and the tristate fields show yes, no or unknown", () => {
    renderLocalized(<EquipmentForms equipment={SAVED_BOTH} />, "en");
    expect(field("eq-printer-name").value).toBe("DEMO Printer");
    expect(field("eq-printer-maxNozzleC").value).toBe("260");
    expect(field("eq-printer-buildVolume").value).toBe("DEMO 200 x 200 x 200");
    expect((field("eq-printer-enclosed") as HTMLSelectElement).value).toBe("yes");
    expect((field("eq-printer-heatedChamber") as HTMLSelectElement).value).toBe("no");
    expect((field("eq-printer-hardenedNozzle") as HTMLSelectElement).value).toBe("");
  });

  it("the dryer fields show the saved dryer values", () => {
    renderLocalized(<EquipmentForms equipment={SAVED_BOTH} />, "en");
    expect(field("eq-dryer-name").value).toBe("DEMO Dryer");
    expect(field("eq-dryer-maxC").value).toBe("65");
    expect(field("eq-dryer-powerW").value).toBe("120");
  });

  it("a field with no saved value starts empty, and each field explains itself through its help text", () => {
    renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    expect(field("eq-printer-maxBedC").value).toBe("");
    const input = field("eq-printer-maxNozzleC");
    const help = document.getElementById(input.getAttribute("aria-describedby")!)!;
    expect(help.textContent).toBe(t("equipment.help.printer.maxNozzleC"));
  });

  it("with no saved printer there is no clear button, and with one there is", () => {
    const { unmount } = renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    expect(screen.queryByRole("button", { name: t("equipment.clear") })).toBeNull();
    unmount();
    renderLocalized(<EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />, "en");
    expect(screen.getByRole("button", { name: t("equipment.clear") })).toBeTruthy();
  });
});

describe("the equipment form: saving", () => {
  it("submitting sends the typed values of the printer form to the printer action", async () => {
    const { container } = renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    fireEvent.change(field("eq-printer-maxNozzleC"), { target: { value: "300" } });
    fireEvent.submit(printerForm(container));
    await waitFor(() => expect(actions.savePrinterAction).toHaveBeenCalledTimes(1));
    const data = sentForm(actions.savePrinterAction);
    expect(data.get("maxNozzleC")).toBe("300");
    expect(actions.saveDryerAction).not.toHaveBeenCalled();
  });

  it("submitting the dryer form calls the dryer action, not the printer one", async () => {
    const { container } = renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    fireEvent.submit(dryerForm(container));
    await waitFor(() => expect(actions.saveDryerAction).toHaveBeenCalledTimes(1));
    expect(actions.savePrinterAction).not.toHaveBeenCalled();
  });

  it("the errors of the save are listed in an alert", async () => {
    actions.savePrinterAction.mockImplementation(async () => ({ ok: false, errors: ["Nozzle temperature is too high"] }));
    const { container } = renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    fireEvent.submit(printerForm(container));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Nozzle temperature is too high")).toBeTruthy();
    expect(within(alert).getByText(t("equipment.errors"))).toBeTruthy();
  });

  it("after an error the fields keep the values that were sent instead of the saved ones", async () => {
    actions.savePrinterAction.mockImplementation(async () => ({
      ok: false,
      errors: ["Bed temperature is too high"],
      values: { name: "DEMO Typed Again", maxBedC: "999" },
    }));
    const { container } = renderLocalized(<EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />, "en");
    fireEvent.submit(printerForm(container));
    await screen.findByRole("alert");
    expect(field("eq-printer-name").value).toBe("DEMO Typed Again");
    expect(field("eq-printer-maxBedC").value).toBe("999");
  });

  it("a successful save shows the saved note and a link to the tutorial, and the form falls back to the saved values", async () => {
    actions.savePrinterAction.mockImplementation(async () => ({ ok: true, errors: [] }));
    const { container } = renderLocalized(<EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />, "en");
    fireEvent.change(field("eq-printer-name"), { target: { value: "DEMO Typed" } });
    fireEvent.submit(printerForm(container));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByText(t("equipment.saved"))).toBeTruthy();
    expect(screen.getByRole("link", { name: t("equipment.openTuttirial") }).getAttribute("href")).toBe("/tuttirial");
    // React resets a form after its action succeeds: the fields return to the values the page was given
    await waitFor(() => expect(field("eq-printer-name").value).toBe("DEMO Printer"));
  });

  it("while a save is running the submit is disabled and the form is marked busy", async () => {
    actions.savePrinterAction.mockImplementation(
      () => new Promise((resolve) => (savedResolve = resolve)) as Promise<{ ok: boolean; errors: string[] }>,
    );
    const { container } = renderLocalized(<EquipmentForms equipment={NONE} />, "en");
    fireEvent.submit(printerForm(container));
    const submit = within(printerForm(container)).getByRole("button", { name: t("equipment.save") }) as HTMLButtonElement;
    await waitFor(() => expect(submit.disabled).toBe(true));
    expect(printerForm(container).getAttribute("aria-busy")).toBe("true");
    await act(async () => {
      savedResolve?.({ ok: true, errors: [] });
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(printerForm(container).getAttribute("aria-busy")).toBe("false");
  });
});

describe("the equipment form: clearing", () => {
  it("clearing the saved dryer restarts the dryer form and leaves the printer form as it was", () => {
    const { rerender } = renderLocalized(<EquipmentForms equipment={SAVED_BOTH} />, "en");
    fireEvent.change(field("eq-dryer-name"), { target: { value: "DEMO Typed Dryer" } });
    rerender(
      <I18nProvider locale="en">
        <EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />
      </I18nProvider>,
    );
    expect(field("eq-dryer-name").value).toBe("");
    expect(field("eq-printer-name").value).toBe("DEMO Printer");
    expect(screen.getAllByRole("button", { name: t("equipment.clear") })).toHaveLength(1);
  });

  it("the clear button runs the clear action of its form, not the save", async () => {
    renderLocalized(<EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />, "en");
    fireEvent.click(screen.getByRole("button", { name: t("equipment.clear") }));
    await waitFor(() => expect(actions.clearPrinterAction).toHaveBeenCalledTimes(1));
    expect(actions.savePrinterAction).not.toHaveBeenCalled();
  });

  it("a saved dryer names its places and is cleared only after the second question, which says what goes with it", async () => {
    const dryers = [
      { ...SAVED_DRYER, id: 1, isDefault: true },
      { ...SAVED_DRYER, id: 2, isDefault: false, name: "DEMO Second" },
    ];
    const places = [{ id: 7, path: "DEMO Room / Unit", dryerId: 1 }];
    const { container } = renderLocalized(<EquipmentForms equipment={SAVED_BOTH} dryers={dryers} places={places} />, "en");
    const card = within(dryerForm(container));
    expect(card.getByRole("link", { name: "DEMO Room / Unit" }).getAttribute("href")).toBe("/locations?id=7");
    expect(card.getByRole("link", { name: t("equipment.dryer.dryFrom") }).getAttribute("href")).toBe("/equipment?place=7#dry-from");
    // the card of a dryer no place is bound to offers no drying, and says where it can be bound
    const unbound = container.querySelectorAll("form")[2] as HTMLFormElement;
    const second = within(unbound);
    expect(unbound.textContent).toContain(t("equipment.dryer.boundNone"));
    expect(unbound.textContent).toContain(t("equipment.dryer.boundAny").replace(/<\/?0>/g, ""));
    expect(second.getByRole("link", { name: t("nav.locations") }).getAttribute("href")).toBe("/locations");
    expect(card.queryByRole("link", { name: t("nav.locations") })).toBeNull();
    expect((second.getByRole("button", { name: t("equipment.dryer.dryFrom") }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(card.getByRole("button", { name: t("equipment.clear") }));
    expect(actions.clearDryerAction).not.toHaveBeenCalled();
    const question = card.getByRole("alert").textContent;
    expect(question).toContain(t("equipment.dryer.confirm.heir", { name: "DEMO Dryer", heir: "DEMO Second" }));
    expect(question).toContain(t("equipment.dryer.confirm.unbind", { places: "DEMO Room / Unit" }));
    fireEvent.click(card.getByRole("button", { name: t("common.cancel") }));
    expect(card.queryByRole("alert")).toBeNull();

    fireEvent.click(card.getByRole("button", { name: t("equipment.clear") }));
    await act(async () => {
      fireEvent.click(card.getByRole("button", { name: t("equipment.clear") }));
    });
    expect(actions.clearDryerAction).toHaveBeenCalledTimes(1);
    expect(card.queryByRole("alert")).toBeNull();
  });

  it("the question of a removal says why the heir takes over, and what is missing when no dryer is left", () => {
    const heir = t("equipment.dryer.confirm.heir", { name: "DEMO Dryer", heir: "DEMO Second" });
    const last = t("equipment.dryer.confirm.last", { name: "DEMO Dryer" });
    // the reason of the choice (the oldest of the others) and what stops working, not only the fact
    expect(heir).toContain("added first");
    expect(last).toContain("Tuttirial");
    const only = [{ ...SAVED_DRYER, id: 1, isDefault: true }];
    const { container } = renderLocalized(<EquipmentForms equipment={SAVED_BOTH} dryers={only} places={[]} />, "en");
    const card = within(dryerForm(container));
    fireEvent.click(card.getByRole("button", { name: t("equipment.clear") }));
    expect(card.getByRole("alert").textContent).toContain(last);
  });

  it("after the saved printer is cleared the form starts empty again, even with text typed before", async () => {
    const { rerender } = renderLocalized(<EquipmentForms equipment={{ printer: SAVED_PRINTER, dryer: null }} />, "en");
    fireEvent.change(field("eq-printer-name"), { target: { value: "DEMO Typed" } });
    rerender(
      <I18nProvider locale="en">
        <EquipmentForms equipment={NONE} />
      </I18nProvider>,
    );
    expect(field("eq-printer-name").value).toBe("");
    expect(screen.queryByRole("button", { name: t("equipment.clear") })).toBeNull();
  });
});
