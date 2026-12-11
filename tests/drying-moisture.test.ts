import { describe, expect, it } from "vitest";
import { tFor } from "@/i18n/core";
import { moistureLine } from "@/components/drying-badge";
import { DEFAULT_DRYING_THRESHOLDS, moistureOf } from "@/lib/drying";

// The moisture sensitivity line: the level of a profile (the same rule as the drying badge) and the days in effect for it.

describe("moistureOf: the level and the threshold in effect", () => {
  it.each([
    ["PLA", "low", 30],
    ["PETG", "medium", 7],
    ["TPU", "high", 3],
    ["PA/Nylon", "very_high", 3],
  ])("%s is %s and takes that level's threshold", (family, level, days) => {
    expect(moistureOf({ materialFamily: family }, DEFAULT_DRYING_THRESHOLDS)).toEqual({ level, days });
  });

  it("a composite takes the level of its matrix from the raw name", () => {
    expect(moistureOf({ materialFamily: "Kompozit", materialNameRaw: "PA CF" }, DEFAULT_DRYING_THRESHOLDS)).toEqual({
      level: "very_high",
      days: 3,
    });
    expect(moistureOf({ materialFamily: "Kompozit", materialNameRaw: "PLA Wood" }, DEFAULT_DRYING_THRESHOLDS)).toEqual({
      level: "low",
      days: 30,
    });
  });

  it("uses the threshold passed in, not the default (the Equipment page can change it)", () => {
    expect(moistureOf({ materialFamily: "PETG" }, { ...DEFAULT_DRYING_THRESHOLDS, medium: 42 })).toEqual({ level: "medium", days: 42 });
  });

  it("returns null when the profile has no level, so no line is shown", () => {
    expect(moistureOf({ materialFamily: "PP" }, DEFAULT_DRYING_THRESHOLDS)).toBeNull();
    expect(moistureOf({ materialFamily: "PPS" }, DEFAULT_DRYING_THRESHOLDS)).toBeNull();
    expect(moistureOf({ materialFamily: "Kompozit", materialNameRaw: "Carbon fibre" }, DEFAULT_DRYING_THRESHOLDS)).toBeNull();
    expect(moistureOf({ materialFamily: null }, DEFAULT_DRYING_THRESHOLDS)).toBeNull();
  });
});

describe("moistureLine: the text in both languages", () => {
  it("reads the level and the days in English", () => {
    expect(moistureLine(tFor("en"), { level: "medium", days: 7 })).toBe("Moisture sensitivity: Medium (drying advised after 7 days)");
  });

  it("uses the singular for one day", () => {
    expect(moistureLine(tFor("en"), { level: "high", days: 1 })).toBe("Moisture sensitivity: High (drying advised after 1 day)");
  });

  it("reads the level and the days in Hungarian", () => {
    expect(moistureLine(tFor("hu"), { level: "medium", days: 7 })).toBe("Nedvességérzékenység: Közepes (szárítás javasolt 7 nap után)");
  });
});
