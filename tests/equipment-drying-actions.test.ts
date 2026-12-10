import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { resetDryingThresholdsAction, saveDryingThresholdsAction } from "@/app/equipment-actions";
import { DEFAULT_DRYING_THRESHOLDS } from "@/lib/drying";
import { DRYING_SETTING_KEYS, getDryingThresholds, getStoredDryingTexts } from "@/server/drying-settings";
import { getSetting } from "@/server/settings";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// the error path reads the locale from the request cookies; no request here, so an empty cookie store
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const EMPTY = { ok: false, errors: [] as string[] };

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

beforeEach(() => {
  getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
});

describe("drying thresholds server actions", () => {
  it("saves the four values and reads them back as the thresholds in effect", async () => {
    const r = await saveDryingThresholdsAction(EMPTY, form({ low: "45", medium: "10", high: "5", very_high: "2" }));
    expect(r).toEqual({ ok: true, errors: [] });
    expect(getDryingThresholds()).toEqual({ low: 45, medium: 10, high: 5, very_high: 2 });
  });

  it("an empty field deletes its key; the others are saved", async () => {
    await saveDryingThresholdsAction(EMPTY, form({ low: "45", medium: "10", high: "5", very_high: "2" }));
    const r = await saveDryingThresholdsAction(EMPTY, form({ low: "", medium: "14", high: "5", very_high: "2" }));
    expect(r.ok).toBe(true);
    expect(getSetting(DRYING_SETTING_KEYS.low)).toBeNull();
    expect(getDryingThresholds()).toEqual({ low: DEFAULT_DRYING_THRESHOLDS.low, medium: 14, high: 5, very_high: 2 });
  });

  it("an invalid field returns its error and the submitted text, and saves nothing", async () => {
    const r = await saveDryingThresholdsAction(EMPTY, form({ low: "45", medium: "1.5", high: "3", very_high: "3" }));
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    // no request here: the error is translated in the default language (hu), and it names the level
    expect(r.errors[0]).toContain("Közepes");
    expect(r.values).toEqual({ low: "45", medium: "1.5", high: "3", very_high: "3" });
    expect(getStoredDryingTexts()).toEqual({ low: null, medium: null, high: null, very_high: null });
  });

  it("a missing field counts as empty (the default), not as an error", async () => {
    const r = await saveDryingThresholdsAction(EMPTY, form({ very_high: "9" }));
    expect(r).toEqual({ ok: true, errors: [] });
    expect(getStoredDryingTexts().very_high).toBe("9");
  });

  it("reset deletes all four keys", async () => {
    await saveDryingThresholdsAction(EMPTY, form({ low: "45", medium: "10", high: "5", very_high: "2" }));
    await resetDryingThresholdsAction();
    expect(getStoredDryingTexts()).toEqual({ low: null, medium: null, high: null, very_high: null });
    expect(getDryingThresholds()).toEqual(DEFAULT_DRYING_THRESHOLDS);
  });
});
