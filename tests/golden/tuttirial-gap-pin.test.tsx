// @vitest-environment jsdom
// Gap pin of the equipment cards of the tuttirial view (the EquipmentCards block), added before the view is cut into files of
// src/components/tuttirial/. A mutation run of the block (23 mutants) left one hole: a printer whose number of heated toolheads is
// unknown. No fixture of tuttirial-markup.test.tsx or of the behaviour cells has such a printer, so printing `null` instead of the
// unknown mark rendered the same bytes. NEW cells, no golden file: each expectation is written out. The existing goldens are untouched.
//
// The cell holds on the code before the move as well: the block is byte for byte the same.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "../ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const tEn = tFor("en");

const printer = (heatedToolheads: number | null): Equipment => ({
  printer: {
    name: "Printer Z",
    maxNozzleC: 260,
    maxBedC: 100,
    enclosed: false,
    heatedChamber: false,
    maxChamberC: null,
    heatedToolheads,
    hardenedNozzle: false,
    buildVolume: null,
  },
  dryer: null,
});

/** The value shown under the label of one equipment stat. */
const stat = (labelKey: string) => {
  const dt = screen.getByText(tEn(labelKey), { selector: "dt" });
  return (dt.nextElementSibling as HTMLElement).textContent;
};

beforeEach(() => {
  localStorage.clear();
});

describe("tuttirial equipment cards: the heated toolheads", () => {
  it("an unknown number shows the unknown mark, a known one shows the number", () => {
    renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={printer(null)} />, "en");
    expect(stat("tut.equipment.toolheads")).toBe(tEn("fit.unknownMark"));
  });
  it("a known number is printed as it is", () => {
    renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={printer(2)} />, "en");
    expect(stat("tut.equipment.toolheads")).toBe("2");
  });
  it("zero toolheads is a number, not an unknown", () => {
    renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={printer(0)} />, "en");
    expect(stat("tut.equipment.toolheads")).toBe("0");
  });
});
