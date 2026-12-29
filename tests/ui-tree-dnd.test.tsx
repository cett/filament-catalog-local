// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceActions } from "@/components/locations/place-dialogs";
import { TreeDnd, type TreeDndItem } from "@/components/locations/tree-dnd";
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
// Shelf 3 is dragged. Rack 2 is its parent (current), 3 is itself (own), Slot 4 takes nothing (slot), Room 1 already has a Shelf
// (taken); the top level, Drawer 5, Shelf 6, and the long chain 7 / 8 / 9 accept it. Place 10 sits at the end of a chain of four
// names of the longest length, so a shelf under it would make the path too long (path).
const long = (c: string) => c.repeat(60);
const places: PlaceRef[] = [
  { id: 1, parentId: null, name: "Room", kind: "room" },
  { id: 2, parentId: 1, name: "Rack", kind: "rack" },
  { id: 3, parentId: 2, name: "Shelf", kind: "shelf" },
  { id: 4, parentId: 1, name: "Slot", kind: "slot" },
  { id: 5, parentId: 1, name: "Drawer", kind: "box" },
  { id: 6, parentId: 1, name: "Shelf", kind: "shelf" },
  { id: 7, parentId: null, name: long("A"), kind: "room" },
  { id: 8, parentId: 7, name: long("B"), kind: "box" },
  { id: 9, parentId: 8, name: long("C"), kind: "box" },
  { id: 10, parentId: 9, name: long("D"), kind: "box" },
];
const items: TreeDndItem[] = places.map((p) => ({ place: p, total: p.id === 3 ? 2 : 0 }));

const setPointer = (fine: boolean) => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: fine && query === "(pointer: fine)",
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  setPointer(true);
  router.replace.mockReset();
  for (const a of Object.values(actions))
    a.mockReset().mockImplementation(async (): Promise<PlaceFormState> => ({ errors: [], done: { id: 9, message: "Done" } }));
});

// a DataTransfer stand-in: `types` follows what was set, as a browser's does
const transfer = () => {
  const data = new Map<string, string>();
  return {
    effectAllowed: "none",
    dropEffect: "none",
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
  } as unknown as DataTransfer;
};

const row = (id: number) => document.querySelector<HTMLElement>(`[data-place-id="${id}"]`)!;
const band = () => document.querySelector<HTMLElement>("[data-drop-root]");
const drag = (id: number) => {
  const dt = transfer();
  fireEvent.dragStart(row(id), { dataTransfer: dt });
  return dt;
};
/** true when the target takes the drop (the event was not prevented) */
const dropOn = (el: Element, dt: DataTransfer) => fireEvent.dragOver(el, { dataTransfer: dt }) === false;

const renderTree = (withButtons = false) =>
  renderLocalized(
    <>
      <TreeDnd places={places} items={items}>
        <ul>
          {places.map((p) => (
            <li key={p.id}>
              <a href={`#${p.id}`} data-place-id={p.id}>
                {p.name}
              </a>
            </li>
          ))}
        </ul>
      </TreeDnd>
      {withButtons && <PlaceActions places={places} node={places[2]} spools={{ total: 2, empty: 0, discarded: 0 }} />}
    </>,
    "en",
  );

const submit = async (dialog: HTMLElement) => {
  await act(async () => {
    fireEvent.submit(dialog.querySelector("form")!);
  });
};
const sent = (action: ReturnType<typeof vi.fn>) => Object.fromEntries((action.mock.calls[0][1] as FormData).entries());

describe("dragging a place in the tree", () => {
  it("shows the top-level band only while a place is dragged, and the rows are draggable on a fine pointer", () => {
    renderTree();
    expect(row(3).draggable).toBe(true);
    expect(band()!.className).toContain("invisible");
    const dt = drag(3);
    expect(band()!.className).not.toContain("invisible");
    fireEvent.dragEnd(row(3), { dataTransfer: dt });
    expect(band()!.className).toContain("invisible");
  });

  it("a drop on a row that accepts it opens the move window with that row chosen, and writes nothing before approval", async () => {
    renderTree();
    const dt = drag(3);
    expect(dropOn(row(5), dt)).toBe(true);
    fireEvent.drop(row(5), { dataTransfer: dt });
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("radio", { name: "Drawer" }) as HTMLInputElement).checked).toBe(true);
    expect(actions.move).not.toHaveBeenCalled();
    await submit(dialog);
    expect(sent(actions.move)).toEqual({ id: "3", parentId: "5" });
  });

  it("a drop on the top-level band opens the window with the top level chosen", () => {
    renderTree();
    const dt = drag(3);
    expect(dropOn(band()!, dt)).toBe(true);
    fireEvent.drop(band()!, { dataTransfer: dt });
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("radio", { name: t("locations.move.root") }) as HTMLInputElement).checked).toBe(true);
    expect(actions.move).not.toHaveBeenCalled();
  });

  it.each([
    [2, "current"],
    [3, "own"],
    [4, "slot"],
    [1, "taken"],
    [10, "path"],
  ] as const)("refuses row %i (%s): no window, the reason is said and the row is greyed out", (id, reason) => {
    renderTree();
    const dt = drag(3);
    expect(dropOn(row(id), dt)).toBe(false);
    fireEvent.drop(row(id), { dataTransfer: dt });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(t("locations.drag.refused", { reason: t(`locations.move.block.${reason}`) }));
    // the reason sits in the top strip, not in the flow above the rows
    expect(band()!.contains(screen.getByRole("status"))).toBe(true);
    expect(row(id).style.opacity).toBe("0.45");
    expect(row(5).style.opacity).toBe("");
  });

  it("text, a link or a file dragged in from outside is not accepted", () => {
    renderTree();
    const outside = { types: ["text/plain"], effectAllowed: "", dropEffect: "" } as unknown as DataTransfer;
    expect(dropOn(row(5), outside)).toBe(false);
    fireEvent.drop(row(5), { dataTransfer: outside });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("on a touch screen the rows are plain links: no drag, no help line, the Move button stays", () => {
    setPointer(false);
    renderTree(true);
    expect(row(3).draggable).toBe(false);
    expect(screen.queryByText(t("locations.drag.help"))).toBeNull();
    drag(3);
    expect(band()).toBeNull();
    expect(screen.getByRole("button", { name: t("locations.action.move") })).toBeTruthy();
  });

  it("on a fine pointer the help line says the place can also be dragged", () => {
    renderTree();
    expect(screen.getByText(t("locations.drag.help"))).toBeTruthy();
  });

  it("accepts exactly the targets the Move button's window accepts", () => {
    renderTree(true);
    const dt = drag(3);
    const accepted = [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((id) => (id === null ? dropOn(band()!, dt) : dropOn(row(id), dt)));
    fireEvent.dragEnd(row(3), { dataTransfer: dt });
    fireEvent.click(screen.getByRole("button", { name: t("locations.action.move") }));
    const enabled = within(screen.getByRole("dialog"))
      .getAllByRole("radio")
      .filter((r) => !(r as HTMLInputElement).disabled)
      .map((r) => r.getAttribute("value"));
    expect(enabled.sort()).toEqual(accepted.map((id) => String(id ?? "")).sort());
  });
});
