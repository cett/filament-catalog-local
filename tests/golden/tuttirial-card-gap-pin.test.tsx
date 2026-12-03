// @vitest-environment jsdom
// Gap pin of the entry card of the tuttirial view (the Dots + EntryCard block), added before the block is moved to
// src/components/tuttirial/entry-card.tsx. A mutation run of the block (76 mutants) left eight survivors, all of them inputs that no
// entry of src/data/tuttirial.ts has: a chamber range of [0, 0], a chamber range with the mode "open" or "off", an entry without
// aliases, a drying hint with a duration but no upper bound, a name whose first word ends at "(" or "/", and the click on the heading
// button of the card. Each cell sets the field on the cached localized entry of the "en" locale (the object the view renders) and
// restores it afterwards; the view is the real one, so the cells hold on the code before and after the move. NEW cells, no golden
// file: each expectation is written out. The existing goldens are untouched.
import { fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "../ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const tEn = tFor("en");
const NONE: Equipment = { printer: null, dryer: null };

// The entry the cells rewrite: the cached object of the "en" locale, restored after every cell.
const target = localizeTuttirial("en").entries[0];
const saved = { ...target };
const NAME = "Zzgap Material";

/** Render the view so that only the rewritten entry is listed, and return its card. */
const card = (patch: Partial<typeof saved>) => {
  Object.assign(target, { name: NAME, ...patch });
  renderLocalized(<TuttirialView initialQ="zzgap" stock={{}} equipment={NONE} />, "en");
  return document.getElementById(target.id) as HTMLElement;
};

/** The value of the first stat of the closed card (the four-column strip) under the given column label. */
const strip = (c: HTMLElement, labelKey: string) => {
  const dt = within(c.querySelector("dl") as HTMLElement).getByText(tEn(labelKey), { selector: "dt" });
  return (dt.nextElementSibling as HTMLElement).textContent;
};

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  Object.assign(target, saved);
});

describe("tuttirial entry card: the chamber text", () => {
  it("a range with a zero top is no chamber, whatever the mode", () => {
    const c = card({ chamber: [0, 0], chamberMode: "recommended" });
    expect(strip(c, "tut.col.chamber")).toBe(tEn("tut.chamber.off"));
  });
  it("the mode open hides the chamber range", () => {
    const c = card({ chamber: [0, 60], chamberMode: "open" });
    expect(strip(c, "tut.col.chamber")).toBe(tEn("tut.chamber.off"));
  });
  it("the mode off hides the chamber range", () => {
    const c = card({ chamber: [0, 60], chamberMode: "off" });
    expect(strip(c, "tut.col.chamber")).toBe(tEn("tut.chamber.off"));
  });
  it("a range with only a top and a recommended chamber shows the maximum", () => {
    const c = card({ chamber: [0, 60], chamberMode: "recommended" });
    expect(strip(c, "tut.col.chamber")).toBe(tEn("tut.chamber.max", { value: 60 }));
  });
  it("a range with a bottom shows both ends", () => {
    const c = card({ chamber: [40, 60], chamberMode: "required" });
    expect(strip(c, "tut.col.chamber")).toBe("40–60 °C");
  });
});

describe("tuttirial entry card: the aliases line", () => {
  it("an entry without aliases has no aliases line", () => {
    const c = card({ aliases: [] });
    expect(c.querySelector("p.truncate")).toBeNull();
  });
  it("an entry with aliases lists them with a middle dot", () => {
    const c = card({ aliases: ["Alias A", "Alias B"] });
    expect(c.querySelector("p.truncate")?.textContent).toBe("Alias A · Alias B");
  });
});

describe("tuttirial entry card: a drying hint with a duration but no upper bound", () => {
  it("the closed card shows the dash, the open one the no-drying text", () => {
    const c = card({ dry: [60, 4, 0] });
    expect(strip(c, "tut.col.drying")).toBe("—");
    fireEvent.click(within(c).getByRole("button", { name: tEn("tut.card.details") }));
    const dts = within(c).getAllByText(tEn("tut.col.drying"), { selector: "dt" });
    const panelDt = dts[dts.length - 1];
    expect((panelDt.nextElementSibling as HTMLElement).textContent).toBe(tEn("tut.param.dryNone"));
  });
});

describe("tuttirial entry card: the stock search link", () => {
  const searchHref = (c: HTMLElement) => {
    fireEvent.click(within(c).getByRole("button", { name: tEn("tut.card.details") }));
    return within(c).getByText(tEn("tut.card.searchStock")).getAttribute("href");
  };
  it("the query is the first word of the name, which ends at a space", () => {
    expect(searchHref(card({ name: "Zzgap Mix" }))).toBe("/catalog?q=Zzgap");
  });
  it("the first word also ends at an opening bracket", () => {
    expect(searchHref(card({ name: "Zzgap(CF)" }))).toBe("/catalog?q=Zzgap");
  });
  it("the first word also ends at a slash", () => {
    expect(searchHref(card({ name: "Zzgap/Mix" }))).toBe("/catalog?q=Zzgap");
  });
});

describe("tuttirial entry card: the heading button", () => {
  it("toggles the details open and closed", () => {
    const c = card({});
    const head = c.querySelector("button[aria-expanded]") as HTMLElement;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(within(c).queryByText(tEn("tut.card.params"))).toBeNull();
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(within(c).getByText(tEn("tut.card.params"))).toBeTruthy();
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(within(c).queryByText(tEn("tut.card.params"))).toBeNull();
  });
});
