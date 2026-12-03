// @vitest-environment jsdom
// The remembered view and sort of the tutorial, read back from localStorage: the stored texts that parse to something that is not an
// object. The JSON text `null` parses fine, so the try block around the read never sees an error, and the property reads that follow
// used to run later (inside the state updater, during render) where nothing caught them: the whole view crashed instead of using the
// defaults. Every other odd stored value reads a property of a number, a boolean, a string or an array, which never throws, so the
// existing cells never noticed. These cells mount the real view with each stored text and assert the rendered state and what is
// written back; the last one is the guard against a fix that falls back to the defaults too eagerly.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { TUTTIRIAL } from "@/data/tuttirial";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const KEY = "tuttirial-prefs";
const NO_EQUIPMENT: Equipment = { printer: null, dryer: null };

const renderView = () => renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={NO_EQUIPMENT} />, "en");
/** The sort select is the first combobox of the filter bar. */
const sortValue = () => (screen.getAllByRole("combobox")[0] as HTMLSelectElement).value;
const headings = () => screen.queryAllByRole("heading", { level: 4 });
const stored = () => JSON.parse(localStorage.getItem(KEY)!);

beforeEach(() => {
  localStorage.clear();
});

describe("the tutorial: stored preferences that are not an object", () => {
  // each text is stored verbatim; the label says what JSON.parse gives for it
  const NOT_AN_OBJECT: [string, string][] = [
    ["the JSON null (parses to null)", "null"],
    ["a JSON string that reads null (parses to a string)", JSON.stringify("null")],
    ["a JSON true (parses to a boolean)", "true"],
    ["an object whose fields are null", JSON.stringify({ view: null, sort: null })],
    ["an object with a number as the view", JSON.stringify({ view: 7 })],
  ];

  it.each(NOT_AN_OBJECT)("%s: the page opens with the cards view and the default sort, and stores those", (_label, text) => {
    localStorage.setItem(KEY, text);
    renderView();
    expect(headings()).toHaveLength(TUTTIRIAL.length);
    expect(screen.getByRole("button", { name: t("catalog.view.cards"), pressed: true })).toBeTruthy();
    expect(sortValue()).toBe("group");
    expect(stored()).toEqual({ view: "cards", sort: "group" });
  });

  it("a stored object that names the table view and a known sort is still restored (the defaults are not used too eagerly)", () => {
    localStorage.setItem(KEY, JSON.stringify({ view: "table", sort: "name" }));
    renderView();
    expect(screen.getByRole("button", { name: t("catalog.view.table"), pressed: true })).toBeTruthy();
    expect(sortValue()).toBe("name");
    expect(stored()).toEqual({ view: "table", sort: "name" });
  });
});
