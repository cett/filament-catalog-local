// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlacePicker } from "@/components/locations/place-picker";
import { SlotsBoard } from "@/components/locations/slots-board";
import type { PickerPlace, PlaceChoice, SlotFormState } from "@/lib/location-rules";
import type { SlotCandidate, SlotCard, SlotsView } from "@/server/slot-view";
import { renderLocalized } from "./ui-helpers";

const actions = vi.hoisted(() => ({ move: vi.fn(), used: vi.fn(), undo: vi.fn(), add: vi.fn() }));
vi.mock("@/app/location-actions", () => ({
  slotMoveAction: actions.move,
  slotUsedUpAction: actions.used,
  slotUndoAction: actions.undo,
  addHolderAction: actions.add,
  createLocationAction: vi.fn(),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const spool = (id: number, more: Partial<SlotCandidate> = {}): SlotCandidate => ({
  id,
  code: `FC-000${id}`,
  status: "open",
  profileId: 1,
  name: `Acme · PLA · ${id}`,
  colorHex: "#112233",
  material: "PLA",
  isDemo: false,
  initialWeightG: 1000,
  stockG: 500,
  stockBasis: "measured",
  lastDriedAt: null,
  lastDryTempC: null,
  lastDryHours: null,
  where: "Shelf",
  placed: true,
  ...more,
});
const slot = (id: number, name: string, more: Partial<SlotCard> = {}): SlotCard => ({
  id,
  name,
  path: `Printer / Unit / ${name}`,
  holders: [],
  spent: [],
  ...more,
});
const VIEW: SlotsView = {
  emptyBags: [],
  bagParents: new Map([[9, 1]]),
  bagNames: new Map(),
  places: [
    { id: 1, path: "Shelf", kind: "shelf" },
    { id: 2, path: "Drawer", kind: "box" },
    { id: 9, path: "Shelf / Bag 0001", kind: "vacbag" },
  ],
  candidates: [spool(5), spool(6, { status: "sealed", stockBasis: "nominal", stockG: 1000 }), spool(7, { where: null, placed: false })],
  groups: [
    {
      key: "unit-3",
      type: "unit",
      name: "Unit",
      kind: "ams",
      printerName: "Printer",
      path: "Printer / Unit",
      printerId: null,
      dryer: null,
      slots: [
        slot(10, "Full", { holders: [{ ...spool(1, { stockG: 100, stockBasis: "estimate" }), homeId: 2, homeInBag: false }] }),
        slot(11, "Free"),
        slot(12, "Spent", { spent: ["FC-0002"] }),
        slot(13, "Crowded", {
          holders: [
            { ...spool(3), homeId: 1, homeInBag: false },
            { ...spool(4, { stockG: null, stockBasis: "unknown" }), homeId: null, homeInBag: false },
          ],
        }),
        slot(14, "Bagged", { holders: [{ ...spool(8), homeId: 9, homeInBag: true }] }),
      ],
    },
    {
      key: "printer-4",
      type: "external",
      name: "Printer",
      kind: "printer",
      printerName: "Printer",
      path: "Printer",
      printerId: 4,
      dryer: null,
      slots: [],
    },
  ],
};

const answer = (done: NonNullable<SlotFormState["done"]>) => async (): Promise<SlotFormState> => ({ errors: [], done });

beforeEach(() => {
  actions.move.mockReset().mockImplementation(answer({ message: "Moved.", token: "t1" }));
  actions.used.mockReset().mockImplementation(answer({ message: "Used.", token: "t2" }));
  actions.undo.mockReset().mockImplementation(answer({ message: "Undone." }));
  actions.add.mockReset().mockImplementation(answer({ message: "Created." }));
});

const show = () => renderLocalized(<SlotsBoard view={VIEW} today="2026-01-15" />, "en");
const card = (name: string) => screen.getByRole("article", { name });
const buttonsOf = (el: HTMLElement) =>
  within(el)
    .queryAllByRole("button")
    .map((b) => b.textContent);
const press = async (el: HTMLElement, name: string | RegExp) => {
  const button = within(el).getByRole("button", { name });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
};
const dialog = () => screen.getByRole("dialog");
const submit = async () => {
  await act(async () => {
    fireEvent.submit(dialog().querySelector("form")!);
  });
};
const sent = (action: ReturnType<typeof vi.fn>) => Object.fromEntries((action.mock.calls[0][1] as FormData).entries());
const pick = (code: string) => fireEvent.click(within(dialog()).getByRole("radio", { name: new RegExp(code) }));

describe("the cards", () => {
  it("offer what fits what is in the slot", () => {
    show();
    expect(buttonsOf(card("Full"))).toEqual(["Swap", "Unload", "Used up"]);
    expect(card("Full").textContent).toContain("≈ 100 g / 1 kg (estimate)");
    expect(card("Full").textContent).toContain("Returns to: Drawer");
    expect(buttonsOf(card("Free"))).toEqual(["Load"]);
    expect(card("Spent").textContent).toContain("used-up spool");
    expect(card("Spent").textContent).toContain("The used-up FC-0002 is still in it.");
    expect(buttonsOf(card("Crowded"))).toEqual(["Unload FC-0003", "Unload FC-0004"]);
    expect(card("Crowded").textContent).toContain("2 spools");
  });
});

describe("the head of a unit", () => {
  const link = "Dry the spools of Unit";

  it("names the dryer and links to the drying of the place it is bound to; nothing without one", () => {
    const [unit, external] = VIEW.groups;
    const bound = { ...VIEW, groups: [{ ...unit, dryer: { placeId: 3, name: "DEMO Dryer", inheritedFrom: null } }, external] };
    renderLocalized(<SlotsBoard view={bound} today="2026-01-15" />, "en");
    expect(screen.getByRole("link", { name: link }).getAttribute("href")).toBe("/equipment?place=3#dry-from");
    expect(screen.getByText("DEMO Dryer").className).toContain("badge");
    // a long dryer name has to wrap on a phone; the width itself is measured in the browser journey
    expect(screen.getByText("DEMO Dryer").className).toContain("whitespace-normal");
    expect(screen.getAllByRole("link", { name: /^Dry the spools of/ })).toHaveLength(1);
  });

  it("names the place above the unit when the dryer is inherited from it: the drying takes everything below that", () => {
    const [unit, external] = VIEW.groups;
    const inherited = { ...VIEW, groups: [{ ...unit, dryer: { placeId: 9, name: "DEMO Dryer", inheritedFrom: "Room" } }, external] };
    renderLocalized(<SlotsBoard view={inherited} today="2026-01-15" />, "en");
    expect(screen.getByRole("link", { name: "Dry the spools of Room" }).getAttribute("href")).toBe("/equipment?place=9#dry-from");
    expect(screen.queryByRole("link", { name: link })).toBeNull();
  });

  it("has no dryer link for a unit with no dryer", () => {
    show();
    expect(screen.queryByRole("link", { name: link })).toBeNull();
  });
});

describe("the dialogs", () => {
  it("load: nothing to send until a spool is picked, a sealed one is opened by default", async () => {
    show();
    await press(card("Free"), "Load");
    const save = within(dialog()).getByRole<HTMLButtonElement>("button", { name: "Load" });
    expect(save.disabled).toBe(true);
    pick("FC-0006");
    expect(within(dialog()).getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
    await submit();
    expect(sent(actions.move)).toEqual({ slotId: "11", inCode: "FC-0006", opened: "on", pick: "on" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Moved.");
  });

  it("load: asks where a spool with no place should return to, and only that one", async () => {
    show();
    await press(card("Free"), "Load");
    pick("FC-0005");
    expect(within(dialog()).queryByRole("combobox")).toBeNull();
    pick("FC-0007");
    // empty until chosen: clicking through must not write the first place as the home
    expect(within(dialog()).getByRole<HTMLSelectElement>("combobox").value).toBe("");
    await submit();
    expect(sent(actions.move)).toMatchObject({ inCode: "FC-0007", home: "" });
  });

  it("load: sends the home that was chosen", async () => {
    show();
    await press(card("Free"), "Load");
    pick("FC-0007");
    fireEvent.change(within(dialog()).getByRole("combobox"), { target: { value: "2" } });
    await submit();
    expect(sent(actions.move)).toMatchObject({ inCode: "FC-0007", home: "2" });
  });

  it("names the slots that belong to no printer by their path, on the card and in the dialog", async () => {
    const loose: SlotsView = {
      ...VIEW,
      groups: [
        {
          key: "loose",
          type: "loose",
          name: "",
          kind: null,
          printerName: null,
          path: "",
          printerId: null,
          dryer: null,
          slots: [slot(20, "A1", { path: "Room / A1" }), slot(21, "A1", { path: "Hall / A1" })],
        },
      ],
    };
    renderLocalized(<SlotsBoard view={loose} today="2026-01-15" />, "en");
    expect(screen.queryByRole("article", { name: "A1" })).toBeNull();
    expect(card("Room / A1")).toBeTruthy();
    await press(card("Hall / A1"), "Load");
    expect(within(dialog()).getByRole("heading").textContent).toContain("Hall / A1");
    pick("FC-0005");
    await submit();
    expect(sent(actions.move)).toMatchObject({ slotId: "21" });
  });

  it("load: searches the list and keeps Enter in the search field from sending", async () => {
    show();
    await press(card("Free"), "Load");
    const search = within(dialog()).getByPlaceholderText("Search by code, name, material or place");
    fireEvent.change(search, { target: { value: "0006" } });
    expect(within(dialog()).getAllByRole("radio")).toHaveLength(1);
    expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);
    fireEvent.change(search, { target: { value: "nothing like it" } });
    expect(dialog().textContent).toContain("No such spool.");
  });

  it("unload: offers the home of the spool, and sends the place and the weight", async () => {
    show();
    await press(card("Full"), "Unload");
    const to = within(dialog()).getByRole<HTMLSelectElement>("combobox");
    expect(to.value).toBe("2");
    fireEvent.change(to, { target: { value: "" } });
    expect(dialog().textContent).toContain("Goes to: No place set");
    fireEvent.change(within(dialog()).getByRole("textbox"), { target: { value: "295" } });
    await submit();
    expect(sent(actions.move)).toEqual({ slotId: "10", outCode: "FC-0001", outTo: "", grams: "295" });
  });

  it("unload: a spool that came out of a bag goes back into that bag: the box and the same-bag choice are on, the place is the bag's own", async () => {
    show();
    await press(card("Full"), "Unload");
    const bagBox = () => within(dialog()).getByRole<HTMLInputElement>("checkbox", { name: "Put it into a bag" });
    expect(bagBox().checked).toBe(false);
    expect(within(dialog()).getByRole<HTMLSelectElement>("combobox").disabled).toBe(false);
    await press(dialog(), "Cancel");
    await press(card("Bagged"), "Unload");
    expect(bagBox().checked).toBe(true);
    expect(within(dialog()).getByRole<HTMLInputElement>("radio", { name: /Ugyanabba|same bag/ }).checked).toBe(true);
    expect(within(dialog()).getByRole<HTMLSelectElement>("combobox").disabled).toBe(true);
    expect(dialog().textContent).toContain("The place is the bag's own");
    await submit();
    expect(sent(actions.move)).toEqual({ slotId: "14", outCode: "FC-0008", grams: "", outBag: "on", outBagMode: "same", outBagId: "9" });
  });

  it("unload: the foot line names the bag that takes the spool, and the place again when no bag does", async () => {
    // the line is read from the dialog's own paragraphs: the one that starts with "Goes to"
    const foot = () => [...dialog().querySelectorAll("p")].find((p) => p.textContent?.startsWith("Goes to:"))?.textContent;
    show();
    await press(card("Bagged"), "Unload");
    expect(foot()).toBe("Goes to: Shelf / Bag 0001");
    await press(dialog(), "Cancel");
    await press(card("Full"), "Unload");
    expect(foot()).toBe("Goes to: Drawer");
    fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Put it into a bag" }));
    // the new bag is made under the place of the list: the line keeps that place
    expect(foot()).toBe("Goes to: Drawer");
    fireEvent.change(within(dialog()).getByRole("combobox"), { target: { value: "1" } });
    expect(foot()).toBe("Goes to: Shelf");
  });

  it("unload: ticking the box for a plain place makes a new bag under it", async () => {
    show();
    await press(card("Full"), "Unload");
    fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Put it into a bag" }));
    fireEvent.click(within(dialog()).getByRole("radio", { name: /new bag/ }));
    await submit();
    expect(sent(actions.move)).toEqual({
      slotId: "10",
      outCode: "FC-0001",
      outTo: "2",
      grams: "",
      outBag: "on",
      outBagMode: "new",
    });
  });

  it("swap: names both spools; a refusal stays in the dialog with what was typed", async () => {
    actions.move.mockImplementation(async (): Promise<SlotFormState> => ({ errors: ["Changed meanwhile."] }));
    show();
    await press(card("Full"), "Swap");
    pick("FC-0005");
    fireEvent.change(within(dialog()).getByRole("textbox", { name: /Weighed/ }), { target: { value: "90" } });
    await submit();
    expect(sent(actions.move)).toMatchObject({ outCode: "FC-0001", outTo: "2", inCode: "FC-0005", grams: "90" });
    expect(within(dialog()).getByRole("alert").textContent).toContain("Changed meanwhile.");
    expect(within(dialog()).getByRole<HTMLInputElement>("textbox", { name: /Weighed/ }).value).toBe("90");
  });

  it("closes on Cancel and gives the focus back to its button", async () => {
    show();
    await press(card("Full"), "Swap");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Swap");
  });
});

describe("used up, undo and a new holder", () => {
  it("sends the spool, offers to undo, and drops the offer once taken", async () => {
    show();
    await press(card("Full"), "Used up");
    expect(sent(actions.used)).toEqual({ slotId: "10", code: "FC-0001" });
    await press(screen.getByRole("status"), "Undo");
    expect(sent(actions.undo)).toEqual({ token: "t2" });
    expect(screen.getByRole("status").textContent).toBe("Undone.");
  });

  it("shows a refused undo as an error, with no success message left", async () => {
    actions.undo.mockImplementation(async (): Promise<SlotFormState> => ({ errors: ["Too late."] }));
    show();
    await press(card("Full"), "Used up");
    await press(screen.getByRole("status"), "Undo");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Too late.");
  });

  it("adds an external holder under the printer", async () => {
    show();
    await press(screen.getByRole("region", { name: "External holders: Printer" }), /External holder/);
    expect(sent(actions.add)).toEqual({ printerId: "4" });
  });

  it("clears an earlier error once a holder is added", async () => {
    actions.used.mockImplementation(async (): Promise<SlotFormState> => ({ errors: ["Changed meanwhile."] }));
    show();
    await press(card("Full"), "Used up");
    expect(screen.getByRole("alert").textContent).toContain("Changed meanwhile.");
    await press(screen.getByRole("region", { name: "External holders: Printer" }), /External holder/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

const PLACES: PickerPlace[] = [
  { id: 1, parentId: null, name: "Shelf", kind: "shelf", path: "Shelf", spoolsDirect: 0, spoolsTotal: 0 },
  { id: 2, parentId: null, name: "AMS 1", kind: "slot", path: "AMS 1", spoolsDirect: 1, spoolsTotal: 1, holder: "FC-0009" },
];

function Picker({ own }: { own?: number }) {
  const [value, setValue] = useState<PlaceChoice>({ text: "" });
  return <PlacePicker places={PLACES} value={value} onChange={setValue} label="Location" own={own} />;
}

describe("a taken slot in the place picker", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: /^Location / }));
  const option = () => screen.getByRole("option", { name: /AMS 1/ });

  it("names the spool in it and cannot be picked, by click or by Enter", () => {
    renderLocalized(<Picker />, "en");
    open();
    expect(option().textContent).toContain("taken: FC-0009");
    expect(option().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(option());
    const search = screen.getByRole("combobox");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Location / }).textContent).toContain("No place set");
  });

  it("is not taken for the spool that is in it", () => {
    renderLocalized(<Picker own={2} />, "en");
    open();
    expect(option().getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(option());
    expect(screen.getByRole("button", { name: /^Location / }).textContent).toContain("AMS 1");
  });
});
