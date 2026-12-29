// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NewPlaceButton, PlaceActions } from "@/components/locations/place-dialogs";
import { tFor } from "@/i18n/core";
import type { PlaceFormState, PlaceRef } from "@/lib/location-rules";
import { renderLocalized } from "./ui-helpers";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const actions = vi.hoisted(() => ({ create: vi.fn(), rename: vi.fn(), move: vi.fn(), remove: vi.fn() }));
vi.mock("@/app/location-actions", () => ({
  createLocationAction: actions.create,
  renameLocationAction: actions.rename,
  moveLocationAction: actions.move,
  deleteLocationAction: actions.remove,
}));

const t = tFor("en");
const places: PlaceRef[] = [
  { id: 1, parentId: null, name: "Room", kind: "room" },
  { id: 2, parentId: 1, name: "Rack", kind: "rack" },
  { id: 3, parentId: 2, name: "Shelf", kind: "shelf" },
  { id: 4, parentId: 1, name: "Slot", kind: "slot" },
];
const NOTHING = { total: 0, empty: 0, discarded: 0 };

beforeEach(() => {
  router.replace.mockReset();
  for (const a of Object.values(actions))
    a.mockReset().mockImplementation(async (): Promise<PlaceFormState> => ({ errors: [], done: { id: 9, message: "Done" } }));
});

const open = (name: string) => {
  const trigger = screen.getByRole("button", { name });
  trigger.focus();
  fireEvent.click(trigger);
  return { trigger, dialog: screen.getByRole("dialog") };
};
const submit = async (dialog: HTMLElement) => {
  await act(async () => {
    fireEvent.submit(dialog.querySelector("form")!);
  });
};
const sent = (action: ReturnType<typeof vi.fn>) => Object.fromEntries((action.mock.calls[0][1] as FormData).entries());
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLButtonElement>("button", { name });
const nameField = (dialog: HTMLElement) => dialog.querySelector<HTMLInputElement>('input[name="name"]')!;

const actionsFor = (id: number, spools = NOTHING) =>
  renderLocalized(<PlaceActions places={places} node={places.find((p) => p.id === id)!} spools={spools} />, "en");

describe("the dryer of a place in the dialogs", () => {
  const dryers = [
    { id: 5, name: "DEMO Dryer" },
    { id: 6, name: null },
  ];
  const dryerField = (dialog: HTMLElement) => dialog.querySelector<HTMLSelectElement>('select[name="dryerId"]');
  const rename = (dryerId: number | null, list = dryers) => {
    renderLocalized(<PlaceActions places={places} node={places[2]} spools={NOTHING} dryers={list} dryerId={dryerId} />, "en");
    return open(t("locations.action.rename")).dialog;
  };

  it("offers no field while there is no dryer", () => {
    expect(dryerField(rename(null, []))).toBeNull();
  });

  it("a new place sends the chosen dryer, none by default", async () => {
    renderLocalized(<NewPlaceButton places={places} parent={places[0]} dryers={dryers} label="add" className="btn" />, "en");
    const { dialog } = open("add");
    expect(dryerField(dialog)!.value).toBe("");
    expect([...dryerField(dialog)!.options].map((o) => o.text)).toEqual([
      t("locations.form.noDryer"),
      "DEMO Dryer",
      t("equipment.dryer.unnamed"),
    ]);
    fireEvent.change(nameField(dialog), { target: { value: "Drawer" } });
    fireEvent.change(dryerField(dialog)!, { target: { value: "6" } });
    await submit(dialog);
    expect(sent(actions.create)).toEqual({ name: "Drawer", kind: "box", parentId: "1", dryerId: "6" });
  });

  it("the rename dialog starts with the bound dryer, and a change of it alone can be saved, the unbinding too", async () => {
    const dialog = rename(5);
    expect(dryerField(dialog)!.value).toBe("5");
    const save = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(save.disabled).toBe(true);
    fireEvent.change(dryerField(dialog)!, { target: { value: "" } });
    expect(save.disabled).toBe(false);
    await submit(dialog);
    expect(sent(actions.rename)).toMatchObject({ id: "3", name: "Shelf", dryerId: "" });
  });
});

describe("the new place dialog", () => {
  const show = () => renderLocalized(<NewPlaceButton places={places} parent={places[0]} label="add" className="btn" />, "en");

  it("shows the path, names what is wrong and keeps the button off until the name can be saved", () => {
    show();
    const { dialog } = open("add");
    const save = button(dialog, t("locations.submit.create"));
    expect(save.disabled).toBe(true);
    for (const [value, problem] of [
      ["a/b", t("locations.name.slash")],
      ["rack", t("locations.name.taken")],
    ]) {
      fireEvent.change(nameField(dialog), { target: { value } });
      expect(within(dialog).getByRole("alert").textContent).toBe(problem);
      expect(save.disabled).toBe(true);
    }
    fireEvent.change(nameField(dialog), { target: { value: "Drawer" } });
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(dialog.textContent).toContain("Room / Drawer");
    expect(save.disabled).toBe(false);
  });

  it("sends the name, the kind and the parent, then closes and goes to the new place", async () => {
    show();
    const { dialog, trigger } = open("add");
    fireEvent.change(nameField(dialog), { target: { value: "Drawer" } });
    await submit(dialog);
    expect(sent(actions.create)).toEqual({ name: "Drawer", kind: "box", parentId: "1" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.replace).toHaveBeenCalledWith("/locations?id=9&ok=Done", { scroll: false });
    expect(document.activeElement).toBe(trigger);
  });

  it("a refusal stays in the dialog with what was typed", async () => {
    actions.create.mockImplementation(async (): Promise<PlaceFormState> => ({ errors: ["No."] }));
    show();
    const { dialog } = open("add");
    fireEvent.change(nameField(dialog), { target: { value: "Drawer" } });
    await submit(dialog);
    expect(within(dialog).getByRole("alert").textContent).toBe("No.");
    expect(nameField(dialog).value).toBe("Drawer");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a top-level place sends an empty parent and starts as a room", async () => {
    renderLocalized(<NewPlaceButton places={places} parent={null} label="add" className="btn" />, "en");
    const { dialog } = open("add");
    fireEvent.change(nameField(dialog), { target: { value: "Attic" } });
    await submit(dialog);
    expect(sent(actions.create)).toEqual({ name: "Attic", kind: "room", parentId: "" });
  });

  it("Cancel closes it without sending and gives the focus back", () => {
    show();
    const { dialog, trigger } = open("add");
    fireEvent.click(button(dialog, t("common.cancel")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(actions.create).not.toHaveBeenCalled();
  });
});

// a hidden field must not take the focus: it stands first in the panel of three of these dialogs
describe("where the focus is after a dialog opens", () => {
  it.each([
    ["locations.action.new", (d: HTMLElement) => nameField(d)],
    ["locations.action.rename", (d: HTMLElement) => nameField(d)],
    ["locations.action.move", (d: HTMLElement) => d.querySelector('input[type="radio"]:not(:disabled)')],
    ["locations.action.delete", (d: HTMLElement) => button(d, t("common.cancel"))],
  ])("%s", (label, expected) => {
    actionsFor(3);
    const { dialog } = open(t(label));
    expect(document.activeElement).toBe(expected(dialog));
  });
});

describe("the focus trap of the move list", () => {
  // the browser stops only on the chosen radio of a group: it is the first stop, whichever place it has in the list
  it("Shift+Tab from a chosen target that is not the first one wraps to the last button", () => {
    actionsFor(3);
    const { dialog } = open(t("locations.action.move"));
    const second = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]:not(:disabled)')][1];
    fireEvent.click(second);
    second.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(button(dialog, t("locations.action.move")));
  });
});

describe("the buttons of a place", () => {
  it("nothing can be made in a slot", () => {
    actionsFor(4);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("locations.action.new") }).disabled).toBe(true);
  });

  it("rename starts with the current name and kind, off until one of them changes", async () => {
    actionsFor(2, { total: 5, empty: 0, discarded: 0 });
    const { dialog } = open(t("locations.action.rename"));
    const save = button(dialog, t("common.save"));
    expect(nameField(dialog).value).toBe("Rack");
    expect(dialog.textContent).toContain(t("locations.rename.note", { count: 5 }));
    expect(save.disabled).toBe(true);
    fireEvent.change(dialog.querySelector("select")!, { target: { value: "box" } });
    expect(save.disabled).toBe(false);
    await submit(dialog);
    expect(sent(actions.rename)).toEqual({ id: "2", name: "Rack", kind: "box" });
  });

  it("move greys the targets that cannot be, with the reason, and needs a choice", async () => {
    actionsFor(2, { total: 2, empty: 0, discarded: 0 });
    const { dialog } = open(t("locations.action.move"));
    const save = button(dialog, t("locations.action.move"));
    expect(dialog.textContent).toContain(t("locations.move.intro", { places: 1, count: 2 }));
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => [r.value, r.disabled])).toEqual([
      ["", false],
      ["1", true],
      ["2", true],
      ["3", true],
      ["4", true],
    ]);
    for (const reason of ["current", "own", "slot"]) expect(dialog.textContent).toContain(t(`locations.move.block.${reason}`));
    expect(save.disabled).toBe(true);
    fireEvent.click(radios[0]);
    expect(save.disabled).toBe(false);
    await submit(dialog);
    expect(sent(actions.move)).toEqual({ id: "2", parentId: "" });
  });

  it("delete of a place with places or spools in it explains and stays off", () => {
    actionsFor(2, { total: 3, empty: 1, discarded: 0 });
    const { dialog } = open(t("locations.action.delete"));
    expect(dialog.textContent).toContain(t("locations.delete.blocked", { places: 1, count: 3 }));
    expect(dialog.textContent).toContain(t("locations.delete.gone", { list: t("locations.count.empty", { count: 1 }) }));
    expect(button(dialog, t("locations.action.delete")).disabled).toBe(true);
  });

  it("a place with only spools in it is not deletable either", () => {
    actionsFor(3, { total: 1, empty: 0, discarded: 0 });
    const { dialog } = open(t("locations.action.delete"));
    expect(button(dialog, t("locations.action.delete")).disabled).toBe(true);
  });

  it("delete of an empty place asks, then sends the id", async () => {
    actionsFor(3);
    const { dialog } = open(t("locations.action.delete"));
    expect(dialog.textContent).toContain(t("locations.delete.confirm"));
    await submit(dialog);
    expect(sent(actions.remove)).toEqual({ id: "3" });
  });
});
