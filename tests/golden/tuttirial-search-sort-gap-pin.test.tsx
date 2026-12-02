// @vitest-environment jsdom
// Gap pin of the search and of the name sort of the tuttirial view, added before the filter and sort code moves out of
// src/components/tuttirial-view.tsx into src/components/tuttirial/filtering.ts. A mutation run of the extraction left four survivors that
// the real data cannot show: the view passing a fixed locale to the name sort (no pair of the real names sorts differently in the two
// locales), the search words split on a plain space instead of any white space, the fields of the search text joined without a
// separator, and the name sort of the English locale. Each cell rewrites the name or the aliases of the cached localized entries of the
// "en" locale (the objects the view renders) and restores them afterwards. The view is the real one, so the cells hold on the code before
// and after the move. NEW cells, no golden file; the existing goldens are untouched.
import { fireEvent, screen } from "@testing-library/react";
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
// The same two entries of the "hu" locale (its own cached objects), for the cell that shows the view in Hungarian.
const [huFirst, huSecond] = localizeTuttirial("hu").entries;
const huSaved = [{ ...huFirst }, { ...huSecond }];

const headings = () => screen.queryAllByRole("heading", { level: 4 }).map((h) => h.textContent);

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  Object.assign(first, saved[0]);
  Object.assign(second, saved[1]);
  Object.assign(huFirst, huSaved[0]);
  Object.assign(huSecond, huSaved[1]);
});

describe("tuttirial name sort: the locale of the view", () => {
  // "cs" is one letter after "c" in Hungarian, so "csa" follows "cz" there and precedes it in English
  it("sorts the names by the collation of the locale it is shown in", () => {
    Object.assign(first, { name: "Zzgap cz" });
    Object.assign(second, { name: "Zzgap csa" });
    renderLocalized(<TuttirialView initialQ="zzgap" stock={{}} equipment={NONE} />, "en");
    const sort = screen.getAllByRole("combobox")[0];
    fireEvent.change(sort, { target: { value: "name" } });
    expect(headings()).toEqual(["Zzgap csa", "Zzgap cz"]);
  });
  it("sorts the same names in the Hungarian order in the Hungarian view", () => {
    Object.assign(huFirst, { name: "Zzgap cz" });
    Object.assign(huSecond, { name: "Zzgap csa" });
    renderLocalized(<TuttirialView initialQ="zzgap" stock={{}} equipment={NONE} />, "hu");
    const sort = screen.getAllByRole("combobox")[0];
    fireEvent.change(sort, { target: { value: "name" } });
    expect(headings()).toEqual(["Zzgap cz", "Zzgap csa"]);
  });
});

describe("tuttirial search: the words and the search text", () => {
  it("the words of the query are split on any white space", () => {
    Object.assign(first, { name: "Zzgap Alpha" });
    renderLocalized(<TuttirialView initialQ={"zzgap\talpha"} stock={{}} equipment={NONE} />, "en");
    expect(headings()).toEqual(["Zzgap Alpha"]);
  });
  it("the fields of the search text are separated, so a word cannot span two of them", () => {
    Object.assign(first, { name: "Zzgapx", aliases: ["Zzgapy"] });
    renderLocalized(<TuttirialView initialQ="zzgapxzzgapy" stock={{}} equipment={NONE} />, "en");
    expect(headings()).toEqual([]);
    expect(screen.queryByText(tEn("tut.empty.title"))).not.toBeNull();
  });
  it("a word of either field finds the entry", () => {
    Object.assign(first, { name: "Zzgapx", aliases: ["Zzgapy"] });
    renderLocalized(<TuttirialView initialQ="zzgapx zzgapy" stock={{}} equipment={NONE} />, "en");
    expect(headings()).toEqual(["Zzgapx"]);
  });
});
