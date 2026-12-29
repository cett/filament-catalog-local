// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlacePicker, SpoolPlaceField } from "@/components/locations/place-picker";
import { PurchaseForm, type ProfileOption, type PurchaseEditInit } from "@/components/purchase-form";
import { tFor } from "@/i18n/core";
import { matchesPlaceSearch, type PickerPlace, type PlaceChoice, type PlaceFormState } from "@/lib/location-rules";
import { renderLocalized } from "./ui-helpers";

const actions = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/app/location-actions", () => ({ createLocationAction: actions.create }));
vi.mock("@/app/actions", () => ({
  createPurchaseAction: vi.fn(async () => ({ errors: ["refused"] })),
  previewPurchaseUpdateAction: vi.fn(async () => ({ errors: [] })),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const place = (id: number, parentId: number | null, path: string, kind: PickerPlace["kind"], direct = 0, total = direct): PickerPlace => ({
  id,
  parentId,
  path,
  name: path.split(" / ").at(-1)!,
  kind,
  spoolsDirect: direct,
  spoolsTotal: total,
});
const PLACES: PickerPlace[] = [
  place(1, null, "Room", "room", 2, 7),
  place(2, 1, "Room / Rack", "rack", 0, 5),
  place(3, 2, "Room / Rack / Zsák 0003", "vacbag", 5),
  place(4, 1, "Room / AMS slot", "slot"),
  place(5, null, "Cellar", "room"),
];

beforeEach(() => {
  actions.create.mockReset().mockImplementation(async (): Promise<PlaceFormState> => ({ errors: [], done: { id: 9, message: "Done" } }));
});

const sent = vi.fn();
/** The picker inside a form that records its submits, holding its value the way a caller does. */
function Host({ start, stored, places = PLACES }: { start: PlaceChoice; stored?: string; places?: PickerPlace[] }) {
  const [value, setValue] = useState<PlaceChoice>(start);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        sent();
      }}
    >
      <input name="note" defaultValue="kept" />
      <PlacePicker places={places} value={value} onChange={setValue} label="Location" stored={stored} />
      <button type="submit">save</button>
    </form>
  );
}
const show = (start: PlaceChoice = { text: "" }, stored?: string, places?: PickerPlace[]) => {
  sent.mockReset();
  return renderLocalized(<Host start={start} stored={stored} places={places} />, "en");
};
/** What the surrounding form would send for the place. */
const fields = (container: HTMLElement) =>
  Object.fromEntries([...new FormData(container.querySelector("form")!).entries()].filter(([k]) => k !== "note"));
const trigger = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Location / });
const openPicker = () => fireEvent.click(trigger());
const search = () => screen.getByRole<HTMLInputElement>("combobox", { name: t("picker.searchLabel") });
const options = () => screen.getAllByRole("option");
const optionTexts = () => options().map((o) => o.textContent);
const activeText = () => document.getElementById(search().getAttribute("aria-activedescendant")!)?.textContent;
const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

describe("matchesPlaceSearch", () => {
  it("finds every word anywhere in the path, without regard to case or accents", () => {
    expect(matchesPlaceSearch("Room / Rack / Zsák 0003", "zsak")).toBe(true);
    expect(matchesPlaceSearch("Room / Rack / Zsák 0003", "  ROOM 0003 ")).toBe(true);
    expect(matchesPlaceSearch("Room / Rack", "room zsak")).toBe(false);
    expect(matchesPlaceSearch("Room", "")).toBe(true);
  });
});

describe("the place picker: what it shows and sends", () => {
  it("with nothing chosen says so and sends an empty text, so the save clears nothing it never had", () => {
    const { container } = show();
    expect(trigger().textContent).toContain(t("picker.none"));
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(fields(container)).toEqual({ location: "" });
  });

  it("a chosen place shows its whole path and sends only its id", () => {
    const { container } = show({ locationId: 3 });
    expect(trigger().textContent).toContain("Room / Rack / Zsák 0003");
    expect(trigger().querySelector(".text-muted")?.textContent).toBe("Room / Rack / ");
    expect(fields(container)).toEqual({ locationId: "3" });
  });

  it("lists every place with the spools directly in it, and 'empty' for an empty branch", () => {
    show({ locationId: 2 });
    openPicker();
    expect(optionTexts()).toEqual([
      "Room2 spools",
      "Room / Rack0 spools",
      "Room / Rack / Zsák 00035 spools",
      `Room / AMS slot${t("locations.tree.empty")}`,
      `Cellar${t("locations.tree.empty")}`,
    ]);
    expect(options().map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true", "false", "false", "false"]);
    expect(document.activeElement).toBe(search());
  });

  it("searches in the paths and says when nothing matches", () => {
    show();
    openPicker();
    fireEvent.change(search(), { target: { value: "zsak" } });
    expect(optionTexts()).toEqual(["Room / Rack / Zsák 00035 spools"]);
    fireEvent.change(search(), { target: { value: "attic" } });
    expect(screen.queryAllByRole("option")).toEqual([]);
    expect(screen.getByText(t("picker.noHit"))).toBeTruthy();
    expect(search().getAttribute("aria-activedescendant")).toBeNull();
    // Enter with nothing to pick neither picks nor sends the surrounding form
    expect(fireEvent.keyDown(search(), { key: "Enter" })).toBe(false);
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("a click picks and closes, and 'no place' clears", () => {
    const { container } = show({ locationId: 3 });
    openPicker();
    fireEvent.click(options()[4]);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(fields(container)).toEqual({ locationId: "5" });
    expect(document.activeElement).toBe(trigger());
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: t("picker.clear") }));
    expect(fields(container)).toEqual({ location: "" });
    expect(trigger().textContent).toContain(t("picker.none"));
    // none of the picker's buttons is the surrounding form's submit
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("the place picker: keyboard", () => {
  it("opens on the chosen place, walks with the arrows without leaving the ends, and picks with Enter without sending the form", () => {
    const { container } = show({ locationId: 2 });
    expect(key(trigger(), "ArrowDown")).toBe(false);
    expect(document.activeElement).toBe(search());
    expect(activeText()).toBe("Room / Rack0 spools");
    for (let i = 0; i < 9; i++) key(search(), "ArrowDown");
    expect(activeText()).toBe(`Cellar${t("locations.tree.empty")}`);
    for (let i = 0; i < 9; i++) key(search(), "ArrowUp");
    expect(activeText()).toBe("Room2 spools");
    key(search(), "ArrowDown");
    key(search(), "ArrowDown");
    // the default is prevented: a browser would send the form on Enter in a text field
    expect(fireEvent.keyDown(search(), { key: "Enter" })).toBe(false);
    expect(fields(container)).toEqual({ locationId: "3" });
    expect(sent).not.toHaveBeenCalled();
  });

  it("Escape closes it, keeps the choice and gives the focus back", () => {
    const { container } = show({ locationId: 2 });
    openPicker();
    key(search(), "ArrowDown");
    key(search(), "Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(fields(container)).toEqual({ locationId: "2" });
  });

  it("closes when the pointer goes down outside or the focus leaves, not when it stays inside", () => {
    show();
    openPicker();
    fireEvent.pointerDown(search());
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "save" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    openPicker();
    fireEvent.blur(search(), { relatedTarget: screen.getByRole("button", { name: t("picker.clear") }) });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.blur(search(), { relatedTarget: screen.getByRole("button", { name: "save" }) });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("the place picker: a text that names no place", () => {
  it("shows it as such, sends it back unchanged and lets a pick be taken back", () => {
    const { container } = show({ text: "Shelf by the door" }, "Shelf by the door");
    expect(trigger().textContent).toContain("Shelf by the door");
    expect(trigger().textContent).toContain(t("picker.unlinked"));
    expect(fields(container)).toEqual({ location: "Shelf by the door" });
    openPicker();
    expect(optionTexts()[0]).toBe(`Shelf by the door${t("picker.unlinked")}`);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.click(options()[1]);
    expect(fields(container)).toEqual({ locationId: "1" });
    openPicker();
    fireEvent.click(options()[0]);
    expect(fields(container)).toEqual({ location: "Shelf by the door" });
  });

  it("is searched like a path", () => {
    show({ text: "Door shelf" }, "Door shelf");
    openPicker();
    fireEvent.change(search(), { target: { value: "cellar" } });
    expect(optionTexts()).toEqual([`Cellar${t("locations.tree.empty")}`]);
  });
});

describe("the place picker: a new place on the spot", () => {
  const startNew = (query = "") => {
    openPicker();
    if (query) fireEvent.change(search(), { target: { value: query } });
    fireEvent.click(screen.getByRole("button", { name: t("picker.new.open") }));
  };
  const nameBox = () => screen.getByRole<HTMLInputElement>("textbox", { name: t("picker.new.name") });
  const parentBox = () => screen.getByRole<HTMLSelectElement>("combobox", { name: t("picker.new.parent") });
  const createButton = () => screen.getByRole<HTMLButtonElement>("button", { name: t("picker.new.submit") });
  const sentFields = () => Object.fromEntries((actions.create.mock.calls[0][1] as FormData).entries());

  it("starts from the search words and the chosen place; a slot is no parent", () => {
    show({ locationId: 2 });
    startNew("Shelf 3");
    expect(nameBox().value).toBe("Shelf 3");
    expect(parentBox().value).toBe("2");
    expect([...parentBox().options].map((o) => o.textContent)).toEqual([
      t("locations.move.root"),
      "Room",
      "Room / Rack",
      "Room / Rack / Zsák 0003",
      "Cellar",
    ]);
  });

  it("a chosen slot is not offered as the parent, and is not sent as one", async () => {
    show({ locationId: 4 });
    startNew("Nook");
    expect(parentBox().value).toBe("");
    // the select shows the root for a value it has no option for, so what is sent is what counts
    await act(async () => {
      fireEvent.click(createButton());
    });
    expect(sentFields().parentId).toBe("");
  });

  it("a click on the button makes it without sending the surrounding form", async () => {
    const { container } = show();
    startNew("Nook");
    await act(async () => {
      fireEvent.click(createButton());
    });
    expect(actions.create).toHaveBeenCalledTimes(1);
    expect(fields(container)).toEqual({ locationId: "9" });
    expect(sent).not.toHaveBeenCalled();
  });

  it("makes it by its own call, picks it, and does not send or empty the surrounding form", async () => {
    const { container } = show();
    fireEvent.change(container.querySelector('input[name="note"]')!, { target: { value: "typed" } });
    startNew();
    fireEvent.change(nameBox(), { target: { value: "  New   shelf " } });
    fireEvent.change(parentBox(), { target: { value: "2" } });
    let prevented = false;
    await act(async () => {
      prevented = !fireEvent.keyDown(nameBox(), { key: "Enter" });
    });
    expect(prevented).toBe(true);
    expect(sentFields()).toEqual({ name: "  New   shelf ", kind: "shelf", parentId: "2" });
    expect(sent).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLInputElement>('input[name="note"]')!.value).toBe("typed");
    // the page has not handed the new place down yet: the picker names it all the same
    expect(fields(container)).toEqual({ locationId: "9" });
    expect(trigger().textContent).toContain("Room / Rack / New shelf");
    openPicker();
    expect(optionTexts().at(-1)).toBe(`Room / Rack / New shelf${t("locations.tree.empty")}`);
  });

  it("keeps the button off for an empty, a taken and a slashed name", () => {
    show();
    startNew();
    expect(createButton().disabled).toBe(true);
    for (const [value, message] of [
      ["cellar", t("locations.name.taken")],
      ["a/b", t("locations.name.slash")],
      ["x".repeat(61), t("locations.name.long", { max: 60 })],
    ]) {
      fireEvent.change(nameBox(), { target: { value } });
      expect(screen.getByRole("alert").textContent).toBe(message);
      expect(createButton().disabled).toBe(true);
      key(nameBox(), "Enter");
    }
    expect(actions.create).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and keeps the choice", async () => {
    actions.create.mockImplementation(async (): Promise<PlaceFormState> => ({ errors: ["Not like this"] }));
    const { container } = show({ locationId: 5 });
    startNew("Nook");
    await act(async () => {
      fireEvent.click(createButton());
    });
    expect(screen.getByText("Not like this")).toBeTruthy();
    expect(fields(container)).toEqual({ locationId: "5" });
    expect(nameBox().value).toBe("Nook");
    // typing again takes the message away
    fireEvent.change(nameBox(), { target: { value: "Nook 2" } });
    expect(screen.queryByText("Not like this")).toBeNull();
  });

  it("Escape and Cancel close only the new-place fields first", () => {
    show();
    startNew();
    key(nameBox(), "Escape");
    expect(screen.queryByRole("textbox", { name: t("picker.new.name") })).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.activeElement).toBe(search());
    fireEvent.click(screen.getByRole("button", { name: t("picker.new.open") }));
    fireEvent.click(screen.getByRole("button", { name: t("common.cancel") }));
    expect(screen.queryByRole("textbox", { name: t("picker.new.name") })).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("the picker of the spool form", () => {
  it("starts over with the stored place when the form is reset", () => {
    const { container } = renderLocalized(
      <form>
        <SpoolPlaceField places={PLACES} locationId={3} location="Room / Rack / Zsák 0003" label="Location" />
      </form>,
      "en",
    );
    openPicker();
    fireEvent.click(options()[4]);
    expect(fields(container)).toEqual({ locationId: "5" });
    act(() => container.querySelector("form")!.reset());
    expect(fields(container)).toEqual({ locationId: "3" });
  });

  it("offers the stored text of an unlinked spool, and no stored entry for a linked one", () => {
    renderLocalized(<SpoolPlaceField places={PLACES} locationId={null} location="Old box" label="Location" />, "en");
    openPicker();
    expect(options()).toHaveLength(PLACES.length + 1);
  });
});

describe("the purchase form: the place", () => {
  const PROFILES: ProfileOption[] = [{ id: 1, label: "Acme PLA", search: "acme pla", netWeightG: 1000 }];
  const form = (props: Partial<Parameters<typeof PurchaseForm>[0]> = {}) =>
    renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" places={PLACES} {...props} />, "en");
  const sentPlace = (container: HTMLElement) =>
    Object.fromEntries(
      [...new FormData(container.querySelector("form")!).entries()].filter(([k]) => k === "location" || k === "locationId"),
    );
  const placeButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: new RegExp(`^${t("purchase.form.location").slice(0, 8)}`) });
  const badge = () => screen.queryByText(t("picker.lastUsed"));

  it("a new purchase starts with the place used last and says so until another one is picked", () => {
    const { container } = form({ lastUsedPlaceId: 3 });
    expect(sentPlace(container)).toEqual({ locationId: "3" });
    expect(badge()).not.toBeNull();
    fireEvent.click(placeButton());
    fireEvent.click(options()[0]);
    expect(sentPlace(container)).toEqual({ locationId: "1" });
    expect(badge()).toBeNull();
    fireEvent.click(placeButton());
    fireEvent.click(options()[2]);
    expect(badge()).not.toBeNull();
  });

  it("with no place used yet it starts with none and no badge", () => {
    const { container } = form();
    expect(sentPlace(container)).toEqual({ location: "" });
    expect(badge()).toBeNull();
  });

  it("with an empty tree it stays the text input with the suggestions", () => {
    const { container } = form({
      places: [],
      lastUsedPlaceId: null,
      suggestions: { sellers: [], locations: ["Old box"], sellerUrls: {} },
    });
    const input = container.querySelector<HTMLInputElement>('input[name="location"]')!;
    expect(input.type).toBe("text");
    expect(input.getAttribute("list")).toBe("sug-location");
    expect(screen.queryByRole("button", { name: t("picker.none") })).toBeNull();
    expect(container.querySelector('input[name="locationId"]')).toBeNull();
  });

  it("keeps the picked place after a refused save", async () => {
    const { container } = form({ lastUsedPlaceId: 3 });
    fireEvent.click(placeButton());
    fireEvent.click(options()[4]);
    fireEvent.change(screen.getByLabelText(t("purchase.form.profile")), { target: { value: "1" } });
    await act(async () => {
      fireEvent.submit(container.querySelector("form")!);
    });
    expect(await screen.findByText("refused")).toBeTruthy();
    expect(sentPlace(container)).toEqual({ locationId: "5" });
  });

  const EDIT: PurchaseEditInit = {
    id: 7,
    header: {
      purchasedAt: "2026-01-01",
      seller: "",
      sellerUrl: "",
      orderReference: "",
      currency: "HUF",
      shippingTotal: "",
      discountTotal: "",
      orderTotal: "",
      notes: "",
    },
    items: [
      {
        id: 11,
        profileId: "1",
        variant: "",
        quantity: "1",
        unitPrice: "",
        shippingShare: "",
        discountShare: "",
        touchedCodes: [],
        minQuantity: 1,
      },
    ],
  };

  it("an edit starts with no place, and keeps the pick while the field is away", () => {
    const { container } = form({ edit: EDIT, lastUsedPlaceId: 3 });
    const quantity = container.querySelector<HTMLInputElement>('input[type="number"][max="200"]')!;
    // no new spool: no place to ask for
    expect(sentPlace(container)).toEqual({});
    fireEvent.change(quantity, { target: { value: "2" } });
    expect(sentPlace(container)).toEqual({ location: "" });
    expect(badge()).toBeNull();
    fireEvent.click(placeButton());
    fireEvent.click(within(screen.getByRole("listbox")).getAllByRole("option")[2]);
    fireEvent.change(quantity, { target: { value: "1" } });
    fireEvent.change(quantity, { target: { value: "3" } });
    expect(sentPlace(container)).toEqual({ locationId: "3" });
  });
});
