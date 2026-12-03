// @vitest-environment jsdom
// Gap pin of the table view of the tuttirial view (the DataTable block), added before the block moves to
// src/components/tuttirial/results-table.tsx. A mutation run of the block (33 mutants) left four survivors that the real data cannot
// show: a click on a row other than the first one, a chamber range with a zero top and a heated mode, a chamber top above 99, and a
// drying hint with a duration but no upper bound. Each cell rewrites fields of the cached localized entries of the "en" locale (the
// objects the view renders) and restores them afterwards; the view is the real one, so the cells hold on the code before and after the
// move. NEW cells, no golden file; the existing goldens are untouched.
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "../ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const tEn = tFor("en");
const NONE: Equipment = { printer: null, dryer: null };

// The two entries the cells rewrite: cached objects of the "en" locale, restored after every cell.
const [first, second] = localizeTuttirial("en").entries;
const saved = [{ ...first }, { ...second }];

const showTable = () => {
  renderLocalized(<TuttirialView initialQ="zzgap" stock={{}} equipment={NONE} />, "en");
  fireEvent.click(screen.getByRole("button", { name: tEn("catalog.view.table") }));
};
/** The cells of the table row of the entry with this name. */
const cells = (name: string) => {
  const row = screen.getByText(name, { selector: "span" }).closest("tr") as HTMLElement;
  return within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);
};
const COL_CHAMBER = 5;
const COL_DRYING = 7;

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  Object.assign(first, saved[0]);
  Object.assign(second, saved[1]);
});

describe("tuttirial table: a click on a row", () => {
  it("opens the card of the clicked entry, not of the first one", () => {
    Object.assign(first, { name: "Zzgap One" });
    Object.assign(second, { name: "Zzgap Two" });
    showTable();
    fireEvent.click(screen.getByText("Zzgap Two", { selector: "span" }));
    const heads = screen.queryAllByRole("heading", { level: 4 });
    expect(heads.map((h) => h.textContent)).toEqual(["Zzgap Two"]);
    const card = document.getElementById(second.id) as HTMLElement;
    expect(within(card).getByRole("button", { name: tEn("tut.card.close") })).toBeTruthy();
  });
});

describe("tuttirial table: the chamber column", () => {
  it("a heated mode with a zero top range is no chamber", () => {
    Object.assign(first, { name: "Zzgap One", chamber: [0, 0], chamberMode: "recommended" });
    showTable();
    expect(cells("Zzgap One")[COL_CHAMBER]).toBe(tEn("tut.chamber.off"));
  });
  it("a range with only a top shows that top, up to 999", () => {
    Object.assign(first, { name: "Zzgap One", chamber: [0, 500], chamberMode: "required" });
    showTable();
    expect(cells("Zzgap One")[COL_CHAMBER]).toBe("500 °C");
  });
  it("a range with a bottom shows both ends", () => {
    Object.assign(first, { name: "Zzgap One", chamber: [40, 60], chamberMode: "required" });
    showTable();
    expect(cells("Zzgap One")[COL_CHAMBER]).toBe("40–60 °C");
  });
});

describe("tuttirial table: the drying column", () => {
  it("a hint with a duration but no upper bound is the dash", () => {
    Object.assign(first, { name: "Zzgap One", dry: [60, 4, 0] });
    showTable();
    expect(cells("Zzgap One")[COL_DRYING]).toBe("—");
  });
  it("a hint with an upper bound shows the temperature and the hours", () => {
    Object.assign(first, { name: "Zzgap One", dry: [60, 4, 8] });
    showTable();
    expect(cells("Zzgap One")[COL_DRYING]).toBe("60 °C · 4–8 h");
  });
});
