// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompareView, type CompareProfile, type CompareRow } from "@/components/compare-view";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push, refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/compare",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");

/** Neutral demo materials. The search text is pre-folded (lower case, no accents), as the server supplies it. */
const PROFILE = (id: number, label: string, sub: string, hex: string | null, family: string): CompareProfile => ({
  id,
  label,
  sub,
  hex,
  family,
  search: `${label} ${sub} ${family}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""),
});
const ALL: CompareProfile[] = [
  PROFILE(1, "DEMO Polymers DEMO PLA Basic", "black", "#111111", "PLA"),
  PROFILE(2, "DEMO Polymers DEMO PETG", "grey", null, "PETG"),
  PROFILE(3, "DEMO Flex Labs DEMO TPU 95A", "red", "#ff0000", "TPU"),
  PROFILE(4, "DEMO Polymers DEMO ABS", "white", "#ffffff", "ABS"),
  PROFILE(5, "DEMO Szürke PLA", "grey", "#888888", "PLA"),
  PROFILE(6, "DEMO Polymers DEMO PLA Silk", "gold", "#ffd700", "PLA"),
  PROFILE(7, "DEMO Polymers DEMO PLA Matte", "blue", "#0000ff", "PLA"),
];

const cell = (text: string) => ({ text, estimate: false, origin: null });
const ROWS: CompareRow[] = [
  {
    key: "nozzle",
    label: "Nozzle",
    unit: "°C",
    group: "Temperature",
    values: {
      1: cell("210-230"),
      2: cell("230-250"),
      3: null,
      4: { text: "240-260", estimate: true, origin: "estimate" },
      5: null,
      6: null,
      7: null,
    },
  },
  {
    key: "density",
    label: "Density",
    unit: "g/cm3",
    group: "Mechanical",
    values: { 1: cell("1.24"), 2: cell("1.27"), 3: null, 4: null, 5: null, 6: null, 7: null },
  },
  {
    // a second visible row in the Mechanical group: its heading must not repeat above it
    key: "tensile",
    label: "Tensile strength",
    unit: "MPa",
    group: "Mechanical",
    values: { 1: cell("50"), 2: cell("45"), 3: null, 4: null, 5: null, 6: null, 7: null },
  },
  {
    key: "empty",
    label: "Empty row",
    unit: "",
    group: "Mechanical",
    values: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null },
  },
  {
    key: "same",
    label: "Same everywhere",
    unit: "",
    group: "Misc",
    values: { 1: cell("yes"), 2: cell("yes"), 3: cell("yes"), 4: cell("yes"), 5: null, 6: null, 7: null },
  },
];

const renderCompare = (selected: number[], all: CompareProfile[] = ALL, rows: CompareRow[] = ROWS) =>
  renderLocalized(<CompareView all={all} selected={selected} rows={rows} />, "en");
const pickerInput = () => screen.getByPlaceholderText(t("compare.pick.placeholder")) as HTMLInputElement;
const rowSearch = () => screen.getByPlaceholderText(t("compare.rowSearch.placeholder")) as HTMLInputElement;
const chip = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });
/** The labels of the visible data rows: the first cell without a colspan (group headings span the table), its label text only. */
const bodyRowLabels = () =>
  Array.from(document.querySelectorAll("tbody tr > td:first-child:not([colspan])")).map((td) => td.firstChild?.textContent?.trim() ?? "");

beforeEach(() => {
  nav.replace.mockReset();
});
afterEach(() => {
  nav.replace.mockClear();
});

describe("the compare view: choosing the materials", () => {
  it("the heading counts the chosen materials out of six", () => {
    renderCompare([1, 2]);
    expect(screen.getByText("2 / 6")).toBeTruthy();
  });

  it("the picker lists the materials that hold every typed word, ignoring case and accents", () => {
    renderCompare([]);
    fireEvent.change(pickerInput(), { target: { value: "TPU" } });
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(1);
    expect(chip("DEMO Flex Labs")).toBeTruthy();

    fireEvent.change(pickerInput(), { target: { value: "Szürke" } });
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(1);
    expect(chip("DEMO Szürke PLA")).toBeTruthy();
  });

  it("a search with no hit says so in the picker", () => {
    renderCompare([]);
    fireEvent.change(pickerInput(), { target: { value: "no-such-material" } });
    expect(screen.getByText(t("compare.pick.none"))).toBeTruthy();
  });

  it("the picker shows at most sixty candidates", () => {
    const many = Array.from({ length: 70 }, (_, i) => PROFILE(100 + i, `DEMO Bulk ${i}`, "white", null, "PLA"));
    const { container } = renderCompare([], many);
    expect(container.querySelectorAll("button[aria-pressed]")).toHaveLength(60);
  });

  it("choosing a material that is not yet compared adds its id to the address", () => {
    renderCompare([1]);
    fireEvent.click(chip("DEMO Polymers DEMO PETG"));
    expect(nav.replace).toHaveBeenCalledWith("/compare?ids=1,2", { scroll: false });
  });

  it("choosing a chosen material removes its id, and removing the last one leaves the plain address", () => {
    const first = renderCompare([1, 2]);
    fireEvent.click(chip("DEMO Polymers DEMO PLA Basic"));
    expect(nav.replace).toHaveBeenLastCalledWith("/compare?ids=2", { scroll: false });
    first.unmount();

    renderCompare([1]);
    fireEvent.click(chip("DEMO Polymers DEMO PLA Basic"));
    expect(nav.replace).toHaveBeenLastCalledWith("/compare", { scroll: false });
  });

  it("a seventh material is not added: the address keeps the first six", () => {
    renderCompare([1, 2, 3, 4, 5, 6]);
    fireEvent.click(chip("DEMO Polymers DEMO PLA Matte"));
    expect(nav.replace).toHaveBeenLastCalledWith("/compare?ids=1,2,3,4,5,6", { scroll: false });
  });

  it("with nothing chosen the page asks for a choice and shows no comparison table", () => {
    renderCompare([]);
    expect(screen.getByText(t("compare.empty"))).toBeTruthy();
    expect(screen.queryByPlaceholderText(t("compare.rowSearch.placeholder"))).toBeNull();
  });
});

describe("the compare view: the table", () => {
  it("the columns link to their materials and the values follow the rows", () => {
    renderCompare([1, 3]);
    const header = screen.getByRole("link", { name: /DEMO Polymers DEMO PLA Basic/ });
    expect(header.getAttribute("href")).toBe("/filaments/1");
    expect(screen.getByText("210-230")).toBeTruthy();
    // material 3 has no nozzle value: the cell shows the dash
    expect(screen.getAllByText(String.fromCharCode(8212)).length).toBeGreaterThan(0);
  });

  it("an estimated value carries the approximation sign and the estimate badge", () => {
    renderCompare([4]);
    const value = screen.getByText(t("common.estimate")).closest("td") as HTMLElement;
    expect(value.textContent).toContain("≈ 240-260");
  });

  it("each group heading is shown once, above the first row of the group", () => {
    renderCompare([1, 2]);
    expect(screen.getAllByText("Mechanical")).toHaveLength(1);
    expect(screen.getByText("Temperature")).toBeTruthy();
  });

  it("the row search keeps the rows whose label, unit or a value matches every word", () => {
    renderCompare([1, 2]);
    fireEvent.change(rowSearch(), { target: { value: "1.27" } });
    expect(bodyRowLabels()).toEqual(["Density"]);
    expect(screen.getByText(t("common.rows", { count: 1 }))).toBeTruthy();

    fireEvent.change(rowSearch(), { target: { value: "g/cm3" } });
    expect(bodyRowLabels()).toEqual(["Density"]);
  });

  it("a row search that matches nothing shows the no-rows message", () => {
    renderCompare([1, 2]);
    fireEvent.change(rowSearch(), { target: { value: "zzz-nothing" } });
    expect(screen.getByText(t("compare.noRows"))).toBeTruthy();
  });

  it("hiding the empty rows is on by default, and unticking it shows them", () => {
    renderCompare([1, 2]);
    const hide = screen.getByRole("checkbox", { name: t("compare.hideEmpty") }) as HTMLInputElement;
    expect(hide.checked).toBe(true);
    expect(bodyRowLabels()).not.toContain("Empty row");
    fireEvent.click(hide);
    expect(bodyRowLabels()).toContain("Empty row");
  });

  it("the differences-only filter hides the rows whose value is the same for every material", () => {
    renderCompare([1, 2, 4]);
    fireEvent.click(screen.getByRole("checkbox", { name: t("compare.onlyDiff") }));
    expect(bodyRowLabels()).not.toContain("Same everywhere");
    expect(bodyRowLabels()).toContain("Nozzle");
  });

  // Known bug, issue #8 (fixed in a separate PR): with one material, every value "is the same for every material", so the
  // differences-only filter hides every row and shows the empty message. The intended behaviour is that with a single
  // column the filter does not apply and the rows stay. Change to a plain it() once the fix is in.
  it.fails("with a single material the differences-only filter keeps the rows (known bug, issue #8)", () => {
    renderCompare([1]);
    fireEvent.click(screen.getByRole("checkbox", { name: t("compare.onlyDiff") }));
    expect(bodyRowLabels()).toContain("Nozzle");
  });
});
