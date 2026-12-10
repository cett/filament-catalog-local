import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { DEFAULT_DRYING_THRESHOLDS } from "@/lib/drying";
import {
  DRYING_SETTING_KEYS,
  clearDryingThresholds,
  getDryingThresholds,
  getStoredDryingTexts,
  saveDryingThresholds,
} from "@/server/drying-settings";
import { getSetting, setSetting } from "@/server/settings";
import { translateError } from "@/i18n/errors";
import { tFor } from "@/i18n/core";
import { parseDryingDaysText } from "@/lib/drying-thresholds";

// The Equipment page writes the four drying thresholds. An empty field deletes its key (the default applies, nothing is copied),
// a valid number is stored as typed, and a bad field makes the whole save fail before anything is written.

beforeEach(() => {
  getSqlite().prepare("delete from settings where key like 'drying_days_%'").run();
});

const keysStored = () => Object.values(DRYING_SETTING_KEYS).filter((k) => getSetting(k) !== null);

describe("parseDryingDaysText", () => {
  it("returns null for an empty or blank text (use the default)", () => {
    expect(parseDryingDaysText("")).toBeNull();
    expect(parseDryingDaysText("   ")).toBeNull();
  });

  it("accepts whole numbers from 1 to 365 and trims the spaces", () => {
    expect(parseDryingDaysText("1")).toBe(1);
    expect(parseDryingDaysText("365")).toBe(365);
    expect(parseDryingDaysText(" 14 ")).toBe(14);
  });

  it.each(["0", "366", "400", "-3", "1.5", "abc", "7 days", "+5", "1e2"])("rejects %j", (text) => {
    expect(parseDryingDaysText(text)).toBe("invalid");
  });
});

describe("saveDryingThresholds", () => {
  it("writes all four keys and reads them back as the thresholds in effect", () => {
    saveDryingThresholds({ low: "45", medium: "10", high: "5", very_high: "2" });
    expect(getDryingThresholds()).toEqual({ low: 45, medium: 10, high: 5, very_high: 2 });
    expect(keysStored()).toHaveLength(4);
  });

  it("stores a value equal to the default as typed (the user chose it)", () => {
    saveDryingThresholds({ medium: "7" });
    expect(getSetting(DRYING_SETTING_KEYS.medium)).toBe("7");
  });

  it("deletes only the key whose field is empty, so the default applies and nothing is copied", () => {
    setSetting(DRYING_SETTING_KEYS.low, "45");
    setSetting(DRYING_SETTING_KEYS.medium, "10");
    saveDryingThresholds({ low: "", medium: "14" });
    expect(getSetting(DRYING_SETTING_KEYS.low)).toBeNull();
    expect(getSetting(DRYING_SETTING_KEYS.medium)).toBe("14");
    expect(getDryingThresholds().low).toBe(DEFAULT_DRYING_THRESHOLDS.low);
  });

  it("trims a valid value before storing it", () => {
    saveDryingThresholds({ high: "  9 " });
    expect(getSetting(DRYING_SETTING_KEYS.high)).toBe("9");
  });

  it.each([
    ["the lowest", "1", 1],
    ["the highest", "365", 365],
  ])("accepts the boundary %s", (_name, text, days) => {
    saveDryingThresholds({ very_high: text });
    expect(getDryingThresholds().very_high).toBe(days);
  });

  it.each(["0", "366", "1.5", "abc", "-3"])("rejects %j and writes NOTHING, not even the valid fields", (bad) => {
    expect(() => saveDryingThresholds({ low: "45", medium: bad, high: "5", very_high: "2" })).toThrow();
    expect(keysStored()).toEqual([]);
  });

  it("keeps the stored values when the save fails", () => {
    saveDryingThresholds({ low: "45", medium: "10" });
    expect(() => saveDryingThresholds({ low: "60", medium: "0" })).toThrow();
    expect(getDryingThresholds()).toMatchObject({ low: 45, medium: 10 });
  });

  it("names the level of every bad field in the error", () => {
    let caught: unknown;
    try {
      saveDryingThresholds({ low: "x", high: "400" });
    } catch (e) {
      caught = e;
    }
    const en = translateError(caught, tFor("en"));
    expect(en).toHaveLength(2);
    expect(en[0]).toContain("Low");
    expect(en[0]).toContain("1");
    expect(en[0]).toContain("365");
    expect(en[1]).toContain("High");
  });

  it("treats a missing field as empty (the default), not as an error", () => {
    saveDryingThresholds({ low: "45" });
    expect(keysStored()).toEqual([DRYING_SETTING_KEYS.low]);
  });
});

describe("clearDryingThresholds", () => {
  it("deletes all four keys: the defaults apply again", () => {
    saveDryingThresholds({ low: "45", medium: "10", high: "5", very_high: "2" });
    clearDryingThresholds();
    expect(keysStored()).toEqual([]);
    expect(getDryingThresholds()).toEqual(DEFAULT_DRYING_THRESHOLDS);
  });
});

describe("getStoredDryingTexts", () => {
  it("returns the stored text per level, and null where nothing is stored", () => {
    setSetting(DRYING_SETTING_KEYS.very_high, "2");
    expect(getStoredDryingTexts()).toEqual({ low: null, medium: null, high: null, very_high: "2" });
  });
});
