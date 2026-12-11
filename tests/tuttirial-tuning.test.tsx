// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import type { FitTuning } from "@/lib/fit";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

// The advanced thresholds reach the cards: the same printer gets fewer "Ideal" verdicts with a larger headroom and more with a
// smaller one. The default (no tuning given) is the built-in one, so the default render and an explicit default render agree.

const t = tFor("en");

/** The printer of the tutorial's own examples: the open frame, no heated chamber. PLA is "Ideal" on it with the defaults. */
const OPEN_PRINTER: Equipment = {
  printer: {
    name: "Test printer",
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

const idealCount = (tuning?: FitTuning): number => {
  // an undefined tuning is the component's default, so "no tuning" and the default tuning are the same render
  const { unmount } = renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={OPEN_PRINTER} tuning={tuning} />, "en");
  const n = screen.queryAllByText(t("fit.label.ideal")).length;
  unmount();
  return n;
};

describe("the tutorial verdicts follow the fit thresholds", () => {
  it("the default tuning gives the same verdicts as no tuning at all", () => {
    expect(idealCount({ reserveC: 10, hardEase: 2 })).toBe(idealCount());
  });

  it("a larger headroom gives fewer ideal verdicts, and a zero headroom more than the default", () => {
    const def = idealCount();
    expect(def).toBeGreaterThan(0);
    expect(idealCount({ reserveC: 50, hardEase: 2 })).toBeLessThan(def);
    expect(idealCount({ reserveC: 0, hardEase: 2 })).toBeGreaterThanOrEqual(def);
  });

  it("turning the difficulty cap off can only give more ideal verdicts", () => {
    expect(idealCount({ reserveC: 10, hardEase: 0 })).toBeGreaterThanOrEqual(idealCount());
  });
});
