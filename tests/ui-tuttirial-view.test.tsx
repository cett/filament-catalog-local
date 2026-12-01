// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { TUTTIRIAL } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const L = localizeTuttirial("en");
const TOTAL = TUTTIRIAL.length;

/** A printer with an open frame and no heated chamber: PLA fits ideally, ABS needs a chamber and gets "no". */
const OPEN_PRINTER: Equipment = {
  printer: {
    name: "DEMO Printer",
    maxNozzleC: 260,
    maxBedC: 100,
    enclosed: false,
    heatedChamber: false,
    maxChamberC: null,
    heatedToolheads: 1,
    hardenedNozzle: false,
    buildVolume: null,
  },
  dryer: null,
};
const NO_EQUIPMENT: Equipment = { printer: null, dryer: null };

const nameOf = (id: string) => L.entries.find((e) => e.id === id)!.name;
const headings = () => screen.queryAllByRole("heading", { level: 4 }).map((h) => h.textContent ?? "");
const shownLabel = (shown: number) => t("tut.count", { shown, total: TOTAL });
const renderView = (props: { initialQ?: string; stock?: Record<string, number>; equipment?: Equipment } = {}) =>
  renderLocalized(
    <TuttirialView initialQ={props.initialQ ?? ""} stock={props.stock ?? {}} equipment={props.equipment ?? OPEN_PRINTER} />,
    "en",
  );
/** The filter controls in DOM order: sort, fit, hardened nozzle, chamber. */
const selects = () => screen.getAllByRole("combobox") as HTMLSelectElement[];
const sliders = () => screen.getAllByRole("slider") as HTMLInputElement[];

beforeEach(() => {
  localStorage.clear();
});

describe("the tutorial: the search and the list", () => {
  it("shows all entries with the count of the whole tutorial when nothing is filtered", () => {
    renderView();
    expect(headings()).toHaveLength(TOTAL);
    expect(screen.getByText(shownLabel(TOTAL))).toBeTruthy();
  });

  it("a search keeps only the entries whose text holds every typed word", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "TPU 95a" } });
    const shown = headings();
    expect(shown).toContain(nameOf("tpu-95a"));
    expect(shown).not.toContain(nameOf("abs"));
    expect(shown.length).toBeLessThan(TOTAL);
  });

  it("a search with no hit shows the empty state and a zero count", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "zz-no-such-material" } });
    expect(headings()).toHaveLength(0);
    expect(screen.getByText(t("tut.empty.title"))).toBeTruthy();
    expect(screen.getByText(shownLabel(0))).toBeTruthy();
  });

  it("the search term from the link fills the box and filters the list on the first render", () => {
    renderView({ initialQ: "PETG" });
    expect((screen.getByPlaceholderText(t("tut.search.placeholder")) as HTMLInputElement).value).toBe("PETG");
    expect(headings()).toContain(nameOf("petg"));
    expect(headings()).not.toContain(nameOf("abs"));
  });

  it("sorting by name lists the entries alphabetically, and sorting by ease puts the easiest first", () => {
    renderView();
    fireEvent.change(selects()[0], { target: { value: "name" } });
    const byName = headings();
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, "en")));

    fireEvent.change(selects()[0], { target: { value: "ease" } });
    const idOf = (name: string) => L.entries.find((e) => e.name === name)!.id;
    const first = TUTTIRIAL.find((e) => e.id === idOf(headings()[0]))!;
    expect(first.r[0]).toBe(Math.max(...TUTTIRIAL.map((e) => e.r[0])));
  });
});

describe("the tutorial: the filters", () => {
  it("a group chip narrows the list to that group and its sub-group chips narrow it again", () => {
    renderView();
    const flexible = L.groups.find((g) => g.id === "flexible")!;
    fireEvent.click(screen.getByRole("button", { name: (n) => n.startsWith(flexible.label) }));
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.group === "flexible").length);

    const sub = TUTTIRIAL.find((e) => e.group === "flexible" && e.id === "tpu-95a")!.sub;
    fireEvent.click(screen.getByRole("button", { name: L.sub(sub) }));
    const expected = TUTTIRIAL.filter((e) => e.sub === sub).map((e) => nameOf(e.id));
    expect(headings().sort()).toEqual(expected.sort());
  });

  it("pressing the active group chip again lifts the group filter", () => {
    renderView();
    const flexible = L.groups.find((g) => g.id === "flexible")!;
    const chip = screen.getByRole("button", { name: (n) => n.startsWith(flexible.label) });
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(headings()).toHaveLength(TOTAL);
  });

  it("the hardened nozzle filter keeps only the entries that need a hardened nozzle, and the plain one the rest", () => {
    renderView();
    fireEvent.change(selects()[2], { target: { value: "yes" } });
    const hardened = TUTTIRIAL.filter((e) => e.hardened);
    expect(hardened.length).toBeGreaterThan(0);
    expect(headings().sort()).toEqual(hardened.map((e) => nameOf(e.id)).sort());

    fireEvent.change(selects()[2], { target: { value: "no" } });
    expect(headings()).toHaveLength(TOTAL - hardened.length);
  });

  it("the chamber filter separates the entries that want a heated chamber from the rest", () => {
    renderView();
    fireEvent.change(selects()[3], { target: { value: "heated" } });
    const heated = TUTTIRIAL.filter((e) => e.chamberMode === "recommended" || e.chamberMode === "required");
    expect(headings()).toHaveLength(heated.length);
    expect(headings()).toContain(nameOf("abs"));
    expect(headings()).not.toContain(nameOf("pla"));
  });

  it("the printable option hides the entries that do not fit the printer, and a fit level keeps only that level", () => {
    renderView();
    fireEvent.change(selects()[1], { target: { value: "printable" } });
    expect(headings()).toContain(nameOf("pla"));
    expect(headings()).not.toContain(nameOf("abs"));

    fireEvent.change(selects()[1], { target: { value: "no" } });
    expect(headings()).toContain(nameOf("abs"));
    expect(headings()).not.toContain(nameOf("pla"));
  });

  it("the fit filter is disabled until a printer is saved", () => {
    renderView({ equipment: NO_EQUIPMENT });
    expect(selects()[1].disabled).toBe(true);
  });

  it("the nozzle slider hides the entries whose nozzle minimum is above it", () => {
    renderView();
    expect(screen.getByText(t("tut.filter.anyTemp"))).toBeTruthy();
    fireEvent.change(sliders()[0], { target: { value: "200" } });
    expect(screen.getByText("200 °C")).toBeTruthy();
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.nozzle[0] <= 200).length);
  });

  it("the drying slider hides the entries whose drying temperature is above it", () => {
    renderView();
    fireEvent.change(sliders()[1], { target: { value: "45" } });
    expect(screen.getByText("45 °C")).toBeTruthy();
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.dry[0] <= 45).length);
  });

  it("the tag chips keep only the entries that carry every chosen tag", () => {
    renderView();
    const abs = TUTTIRIAL.find((e) => e.id === "abs")!;
    const [first, second] = abs.tags;
    fireEvent.click(screen.getByRole("button", { name: L.tag(first) }));
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.tags.includes(first)).length);

    fireEvent.click(screen.getByRole("button", { name: L.tag(second) }));
    const both = TUTTIRIAL.filter((e) => e.tags.includes(first) && e.tags.includes(second));
    expect(headings()).toHaveLength(both.length);
    expect(screen.getByRole("button", { name: L.tag(first), pressed: true })).toBeTruthy();
  });

  it("the in-stock checkbox keeps the entries whose family is in stock, and the card links to the stock", () => {
    renderView({ stock: { PLA: 2 } });
    fireEvent.click(screen.getByRole("checkbox", { name: t("tut.filter.onlyStock") }));
    const plaFamily = TUTTIRIAL.filter((e) => e.family === "PLA");
    expect(headings().sort()).toEqual(plaFamily.map((e) => nameOf(e.id)).sort());
    const card = document.getElementById("pla")!;
    const link = within(card).getByRole("link", { name: t("tut.card.inStock", { count: 2, family: "PLA" }) });
    expect(link.getAttribute("href")).toBe("/catalog?family=PLA&status=instock");
  });

  it("the clear button resets the search and the filters but keeps the chosen sort", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "pla" } });
    fireEvent.change(selects()[0], { target: { value: "name" } });
    fireEvent.change(sliders()[0], { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: t("catalog.filter.clear", { count: 2 }) }));
    expect((screen.getByPlaceholderText(t("tut.search.placeholder")) as HTMLInputElement).value).toBe("");
    expect(headings()).toHaveLength(TOTAL);
    expect(selects()[0].value).toBe("name");
  });

  it("the clear button is not shown while no filter is set", () => {
    renderView();
    expect(screen.queryByRole("button", { name: t("catalog.filter.clear", { count: 1 }) })).toBeNull();
  });
});
