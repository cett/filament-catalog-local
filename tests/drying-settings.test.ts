import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { DEFAULT_DRYING_THRESHOLDS } from "@/lib/drying";
import { DRYING_SETTING_KEYS, getDryingThresholds, parseDryingDays } from "@/server/drying-settings";
import { setSetting } from "@/server/settings";

// The four drying thresholds are read from the settings table, one key per level. A value that is not a whole number of days
// in 1..365 falls back to the default of that key only; the other keys are not affected.

beforeEach(() => {
  getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
});

describe("getDryingThresholds", () => {
  it("returns the defaults when no key is stored", () => {
    expect(getDryingThresholds()).toEqual(DEFAULT_DRYING_THRESHOLDS);
  });

  it("changes only the key that is set", () => {
    setSetting(DRYING_SETTING_KEYS.medium, "14");
    expect(getDryingThresholds()).toEqual({ ...DEFAULT_DRYING_THRESHOLDS, medium: 14 });
  });

  it("reads all four keys", () => {
    setSetting(DRYING_SETTING_KEYS.low, "45");
    setSetting(DRYING_SETTING_KEYS.medium, "10");
    setSetting(DRYING_SETTING_KEYS.high, "5");
    setSetting(DRYING_SETTING_KEYS.very_high, "2");
    expect(getDryingThresholds()).toEqual({ low: 45, medium: 10, high: 5, very_high: 2 });
  });

  it.each(["abc", "0", "-3", "1.5", "400", ""])("falls back to the default of that key for %j", (garbage) => {
    setSetting(DRYING_SETTING_KEYS.high, garbage);
    setSetting(DRYING_SETTING_KEYS.low, "60");
    expect(getDryingThresholds()).toEqual({ ...DEFAULT_DRYING_THRESHOLDS, low: 60 });
  });
});

describe("parseDryingDays", () => {
  it("accepts a whole number of days from 1 to 365, with surrounding spaces", () => {
    expect(parseDryingDays("1", 7)).toBe(1);
    expect(parseDryingDays("365", 7)).toBe(365);
    expect(parseDryingDays(" 14 ", 7)).toBe(14);
  });

  it("returns the fallback for a missing value", () => {
    expect(parseDryingDays(null, 7)).toBe(7);
    expect(parseDryingDays(undefined, 7)).toBe(7);
  });

  it.each(["", "   ", "abc", "0", "-3", "1.5", "366", "400", "7 days"])("returns the fallback for %j", (value) => {
    expect(parseDryingDays(value, 7)).toBe(7);
  });
});
