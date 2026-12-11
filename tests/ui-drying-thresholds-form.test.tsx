// @vitest-environment jsdom
// The Drying thresholds card on the Equipment page (filament-catalog-local#3, slice S5).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DryingThresholdsForm } from "@/components/drying-thresholds-form";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import type { HygroscopicLevel } from "@/lib/drying";
import { renderLocalized } from "./ui-helpers";

const actions = vi.hoisted(() => ({
  saveDryingThresholdsAction: vi.fn(
    async () => ({ ok: false, errors: [] as string[] }) as { ok: boolean; errors: string[]; values?: Record<string, string> },
  ),
  resetDryingThresholdsAction: vi.fn(async () => undefined),
}));
vi.mock("@/app/equipment-actions", () => actions);

const t = tFor("en");
const NOTHING: Record<HygroscopicLevel, string | null> = { low: null, medium: null, high: null, very_high: null };
const field = (level: string) => document.getElementById(`eq-drying-${level}`) as HTMLInputElement;

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
});

describe("the drying thresholds card: what it shows", () => {
  it("shows the stored value of a key, and an empty field where nothing is stored", () => {
    renderLocalized(<DryingThresholdsForm stored={{ ...NOTHING, medium: "14" }} />, "en");
    expect(field("medium").value).toBe("14");
    expect(field("low").value).toBe("");
  });

  it("shows the default of each level as the placeholder, not as a value", () => {
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    expect(field("low").placeholder).toBe("30");
    expect(field("medium").placeholder).toBe("7");
    expect(field("high").placeholder).toBe("3");
    expect(field("very_high").placeholder).toBe("3");
    expect(field("medium").value).toBe("");
  });

  it("labels each field with the level word and the unit", () => {
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    const label = field("very_high").closest("div")!.querySelector("label")!;
    expect(label.textContent).toBe(`${t("drying.level.very_high")} (${t("equipment.drying.unit")})`);
  });

  it("shows the card title, the counting explanation and the reset button in both languages", () => {
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "hu");
    const hu = tFor("hu");
    expect(screen.getByRole("heading", { name: hu("equipment.drying.title") })).toBeTruthy();
    expect(screen.getByText(hu("equipment.drying.sub"))).toBeTruthy();
    expect(screen.getByRole("button", { name: hu("equipment.drying.reset") })).toBeTruthy();
  });
});

describe("the drying thresholds card: saving", () => {
  it("sends the four typed values to the save action", async () => {
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    fireEvent.change(field("low"), { target: { value: "45" } });
    fireEvent.change(field("very_high"), { target: { value: "2" } });
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(actions.saveDryingThresholdsAction).toHaveBeenCalledTimes(1));
    // the server action receives (previous state, FormData)
    const data = (actions.saveDryingThresholdsAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(data.get("low")).toBe("45");
    expect(data.get("medium")).toBe("");
    expect(data.get("high")).toBe("");
    expect(data.get("very_high")).toBe("2");
  });

  it("shows the errors of a failed save and keeps the typed text in the fields", async () => {
    actions.saveDryingThresholdsAction.mockImplementation(async () => ({
      ok: false,
      errors: ["Medium: enter a whole number of days from 1 to 365, or leave it empty for the default."],
      values: { low: "", medium: "1.5", high: "", very_high: "" },
    }));
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    fireEvent.change(field("medium"), { target: { value: "1.5" } });
    fireEvent.submit(document.querySelector("form")!);
    expect(await screen.findByText(/Medium: enter a whole number/)).toBeTruthy();
    expect(field("medium").value).toBe("1.5");
  });

  it("shows the saved message after a successful save", async () => {
    actions.saveDryingThresholdsAction.mockImplementation(async () => ({ ok: true, errors: [] }));
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    fireEvent.submit(document.querySelector("form")!);
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(t("equipment.saved"));
  });
});

describe("the drying thresholds card: reset", () => {
  it("empties the fields once the stored keys are gone (after the reset)", () => {
    const { rerender } = renderLocalized(<DryingThresholdsForm stored={{ ...NOTHING, medium: "14", low: "45" }} />, "en");
    expect(field("medium").value).toBe("14");
    rerender(
      <I18nProvider locale="en">
        <DryingThresholdsForm stored={NOTHING} />
      </I18nProvider>,
    );
    expect(field("medium").value).toBe("");
    expect(field("low").value).toBe("");
  });

  it("keeps a value typed into a field while the stored set stays the same", () => {
    const { rerender } = renderLocalized(<DryingThresholdsForm stored={{ ...NOTHING, medium: "14" }} />, "en");
    fireEvent.change(field("high"), { target: { value: "4" } });
    rerender(
      <I18nProvider locale="en">
        <DryingThresholdsForm stored={{ ...NOTHING, medium: "14" }} />
      </I18nProvider>,
    );
    expect(field("high").value).toBe("4");
  });

  it("a reset clears a typed value that was never saved, even when nothing is stored", async () => {
    renderLocalized(<DryingThresholdsForm stored={NOTHING} />, "en");
    fireEvent.change(field("low"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: t("equipment.drying.reset") }));
    await waitFor(() => expect(actions.resetDryingThresholdsAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(field("low").value).toBe(""));
  });

  it("the reset button calls the reset action", async () => {
    renderLocalized(<DryingThresholdsForm stored={{ ...NOTHING, medium: "14" }} />, "en");
    fireEvent.click(screen.getByRole("button", { name: t("equipment.drying.reset") }));
    await waitFor(() => expect(actions.resetDryingThresholdsAction).toHaveBeenCalledTimes(1));
    expect(actions.saveDryingThresholdsAction).not.toHaveBeenCalled();
  });
});
