// @vitest-environment jsdom
// Gap pin of the focus of the search box of the tuttirial view, added before the filter section moves to
// src/components/tuttirial/filter-panel.tsx. A mutation run of the section (52 mutants) left two survivors: the view not handing the
// start query to the section, and the search box always taking the focus. The markup goldens only see the `autofocus` attribute that
// the server render drops; no cell looked at the focus of the mounted page. The cells hold on the view before and after the move.
// NEW cells, no golden file; the existing goldens are untouched.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "../ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const tEn = tFor("en");
const NONE: Equipment = { printer: null, dryer: null };
const searchBox = () => screen.getByPlaceholderText(tEn("tut.search.placeholder"));

beforeEach(() => {
  localStorage.clear();
  (document.activeElement as HTMLElement | null)?.blur();
});

describe("tuttirial search box: the focus", () => {
  it("takes the focus when the page starts from a query", () => {
    renderLocalized(<TuttirialView initialQ="pla" stock={{}} equipment={NONE} />, "en");
    expect(document.activeElement).toBe(searchBox());
  });
  it("does not take the focus when the page starts without a query", () => {
    renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={NONE} />, "en");
    expect(document.activeElement).not.toBe(searchBox());
  });
});
