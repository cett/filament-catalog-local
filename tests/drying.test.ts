import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MATERIAL_FAMILIES } from "@/lib/fields";
import { familyFromMaterial } from "@/lib/normalize";
import {
  DEFAULT_DRYING_THRESHOLDS,
  calendarDayNumber,
  dryingReferenceDate,
  dryingStatus,
  hygroscopicLevel,
  type DryingInput,
} from "@/lib/drying";

// A fixed local "now" (noon, so no day boundary is near it in any time zone).
const NOW = new Date(2026, 11, 10, 12, 0);

/** The local calendar date `days` days before `from`, as the forms write it (YYYY-MM-DD). */
function localDaysAgo(days: number, from: Date = NOW): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const base: DryingInput = {
  level: "low",
  status: "open",
  lastDriedAt: null,
  openedAt: null,
  thresholds: DEFAULT_DRYING_THRESHOLDS,
  now: NOW,
};

describe("hygroscopicLevel: the family map", () => {
  const fam = (materialFamily: string | null | undefined, materialNameRaw: string | null = null) =>
    hygroscopicLevel({ materialFamily, materialNameRaw });

  it.each([
    ["PLA", "low"],
    ["PLA+", "low"],
    ["ABS", "low"],
    ["ASA", "low"],
    ["PETG", "medium"],
    ["PCTG", "medium"],
    ["PET", "medium"],
    ["TPU", "high"],
    ["TPE", "medium"],
    ["PC", "high"],
    ["PA/Nylon", "very_high"],
    ["PVA", "very_high"],
    ["PVB", "high"],
    ["HIPS", "low"],
  ])("%s is %s", (family, level) => {
    expect(fam(family)).toBe(level);
  });

  it("pure PET is medium, and PETG stays medium, in separate cells", () => {
    expect(hygroscopicLevel({ materialFamily: "PET" })).toBe("medium");
    expect(hygroscopicLevel({ materialFamily: "PETG" })).toBe("medium");
  });

  it("PVB is high", () => {
    expect(fam("PVB")).toBe("high");
  });

  it("HIPS is low, like ABS", () => {
    expect(fam("HIPS")).toBe("low");
  });

  it("PP has no level", () => {
    expect(fam("PP")).toBeNull();
  });

  it("PPS has no level", () => {
    expect(fam("PPS")).toBeNull();
  });

  it.each(["PP", "PPS", "Egyéb", "Kompozit"])("%s has no level without a usable raw name", (family) => {
    expect(fam(family)).toBeNull();
  });

  it("a composite of PET takes the medium level of PET", () => {
    expect(fam("Kompozit", "PET-CF")).toBe("medium");
    expect(fam("Kompozit", "PET CF")).toBe("medium");
  });

  it("gives no level to an empty, missing or unknown family", () => {
    expect(fam("")).toBeNull();
    expect(fam("   ")).toBeNull();
    expect(fam(null)).toBeNull();
    expect(fam(undefined)).toBeNull();
    expect(fam("Unknown family")).toBeNull();
  });

  it("is case sensitive: the stored family values are exact", () => {
    expect(fam("pla")).toBeNull();
  });

  it("does not match inherited object keys", () => {
    expect(fam("constructor")).toBeNull();
    expect(fam("__proto__")).toBeNull();
  });

  it("a non-composite family decides alone: the raw name is not read", () => {
    expect(fam("PLA", "PETG CF")).toBe("low");
    expect(fam("TPU", "PA6-CF")).toBe("high");
  });

  it("a family outside the map keeps no level, even with a raw name that has one", () => {
    expect(fam("PP", "PLA Basic")).toBeNull();
    expect(fam("Egyéb", "PA6-CF")).toBeNull();
  });

  it("a family with surrounding spaces is read by its trimmed value", () => {
    expect(fam(" PETG ")).toBe("medium");
    expect(fam("PA/Nylon ")).toBe("very_high");
  });

  it("maps only values the app really stores (a typo in the map would fail here)", () => {
    const known: readonly string[] = MATERIAL_FAMILIES;
    for (const family of ["PLA", "PLA+", "ABS", "ASA", "PETG", "PCTG", "PET", "TPU", "TPE", "PC", "PA/Nylon", "PVA"]) {
      expect(known).toContain(family);
    }
  });

  it("a composite takes the level of its matrix from the raw name", () => {
    expect(fam("Kompozit", "PETG-CF")).toBe("medium");
    expect(fam("Kompozit", "PA6-CF")).toBe("very_high");
    expect(fam("Kompozit", "PLA CF")).toBe("low");
    expect(fam("Kompozit", "PA-GF")).toBe("very_high");
    expect(fam("Kompozit", "PC cf")).toBe("high");
    expect(fam("Kompozit", "  TPU - GF  ")).toBe("high");
    expect(fam("Kompozit", "PA Kevlar")).toBe("very_high");
    expect(fam("Kompozit", "PLA Carbon")).toBe("low");
    expect(fam("Kompozit", "PA Glass")).toBe("very_high");
    expect(fam("Kompozit", "PA Aramid")).toBe("very_high");
    expect(fam("Kompozit", "Polycarbonate CF")).toBe("high");
    expect(fam("Kompozit", "Polycarbonate")).toBe("high");
  });

  it("a composite whose raw name has no matrix has no level", () => {
    expect(fam("Kompozit", "Carbon fibre")).toBeNull();
    expect(fam("Kompozit", "Glass fibre")).toBeNull();
    expect(fam("Kompozit", "CF")).toBeNull();
  });

  it("a filled PLA takes the PLA level: PLA Wood, PLA Metal and Marble PLA are low", () => {
    expect(fam("Kompozit", "PLA Wood")).toBe("low");
    expect(fam("Kompozit", "PLA Metal")).toBe("low");
    expect(fam("Kompozit", "Marble PLA")).toBe("low");
  });

  it("a stone-filled PLA is low", () => {
    expect(fam("Kompozit", "Stone PLA")).toBe("low");
  });

  it("a metallic PLA is low: the filler is a substring, so Metallic loses metal like the app's rule", () => {
    expect(fam("Kompozit", "Metallic PLA")).toBe("low");
  });

  it("a PLA+ with wood filler is low, like PLA+", () => {
    expect(fam("Kompozit", "PLA+ Wood")).toBe("low");
  });

  it("a PETG with wood filler is medium", () => {
    expect(fam("Kompozit", "PETG Wood")).toBe("medium");
  });

  it("a polyamide with metal filler is very high", () => {
    expect(fam("Kompozit", "PA Metal")).toBe("very_high");
  });

  it("a polycarbonate with marble filler is high", () => {
    expect(fam("Kompozit", "PC Marble")).toBe("high");
  });

  it("a TPU with stone filler is high", () => {
    expect(fam("Kompozit", "TPU Stone")).toBe("high");
  });

  it("a filler and a fibre together are both removed: PLA Wood CF is low", () => {
    expect(fam("Kompozit", "PLA Wood CF")).toBe("low");
  });

  it("a name that is only filler has no matrix and no level", () => {
    expect(fam("Kompozit", "Wood")).toBeNull();
    expect(fam("Kompozit", "Marble")).toBeNull();
    expect(fam("Kompozit", "Metal")).toBeNull();
  });

  // The app's family rule and the composite branch must read the same matrix: a name the app calls a composite must be one the
  // branch can read, and a name the app calls something else must keep the level of its own family. A drift between the two
  // rules shows here.
  it.each([
    ["PLA Wood", "Kompozit", "low"],
    ["Metallic PLA", "Kompozit", "low"],
    ["PA Metal", "Kompozit", "very_high"],
    ["PLA CF", "Kompozit", "low"],
    ["PETG-GF", "Kompozit", "medium"],
    ["PLA", "PLA", "low"],
    ["PETG", "PETG", "medium"],
    ["Polycarbonate", "PC", "high"],
  ])("the app's family rule and the composite branch agree on %s", (name, appFamily, level) => {
    expect(familyFromMaterial(name)).toBe(appFamily);
    expect(fam(appFamily, name)).toBe(level);
    if (appFamily !== "Kompozit") expect(fam("Kompozit", name)).toBe(level);
  });

  it("a composite without a raw name has no level", () => {
    expect(fam("Kompozit")).toBeNull();
    expect(fam("Kompozit", "")).toBeNull();
    expect(fam("Kompozit", "   ")).toBeNull();
  });

  it("a fibre token must stand on its own, not inside a word", () => {
    expect(fam("Kompozit", "PLACF")).toBe("low");
  });
});

describe("calendarDayNumber: reading the stored dates", () => {
  it("reads a date-only value as its own calendar day", () => {
    expect(calendarDayNumber("2026-12-11")! - calendarDayNumber("2026-12-10")!).toBe(1);
    expect(calendarDayNumber("2026-12-10T00:00")).toBe(calendarDayNumber("2026-12-10"));
  });

  it("rejects a date that does not exist", () => {
    expect(calendarDayNumber("2026-02-30")).toBeNull();
    expect(calendarDayNumber("2026-13-01")).toBeNull();
    expect(calendarDayNumber("2025-02-29")).toBeNull();
  });

  it("accepts 29 February of a leap year", () => {
    expect(calendarDayNumber("2028-02-29")).not.toBeNull();
  });

  it("rejects an unreadable value and empty input", () => {
    expect(calendarDayNumber("not a date")).toBeNull();
    expect(calendarDayNumber("")).toBeNull();
    expect(calendarDayNumber("   ")).toBeNull();
    expect(calendarDayNumber(null)).toBeNull();
    expect(calendarDayNumber(undefined)).toBeNull();
  });

  it("reads a full timestamp on its local calendar day, whatever the time zone of the machine", () => {
    // 23:30 local on 28 March: the instant as UTC text may be on another date, but its local day is 28 March
    const instant = new Date(2026, 2, 28, 23, 30).toISOString();
    expect(calendarDayNumber(instant)).toBe(calendarDayNumber("2026-03-28"));
    expect(calendarDayNumber("2026-03-28T23:30")).toBe(calendarDayNumber("2026-03-28"));
  });
});

describe("dryingReferenceDate: last drying, else opened date of an open spool", () => {
  it("uses the last drying when there is one, even for an open spool", () => {
    expect(dryingReferenceDate({ lastDriedAt: "2026-12-01", openedAt: "2026-11-01", status: "open" })).toBe("2026-12-01");
  });

  it("uses the opened date of an open spool that was never dried", () => {
    expect(dryingReferenceDate({ lastDriedAt: null, openedAt: "2026-11-01", status: "open" })).toBe("2026-11-01");
  });

  it("has no reference for a sealed spool, an empty or a discarded one that was never dried", () => {
    expect(dryingReferenceDate({ lastDriedAt: null, openedAt: "2026-11-01", status: "sealed" })).toBeNull();
    expect(dryingReferenceDate({ lastDriedAt: null, openedAt: "2026-11-01", status: "empty" })).toBeNull();
    expect(dryingReferenceDate({ lastDriedAt: null, openedAt: "2026-11-01", status: "discarded" })).toBeNull();
  });

  it("has no reference when the spool was never opened and never dried", () => {
    expect(dryingReferenceDate({ lastDriedAt: null, openedAt: null, status: "open" })).toBeNull();
  });
});

describe("dryingStatus: the threshold day", () => {
  it.each([
    [29, "ok"],
    [30, "advised"],
    [31, "advised"],
  ])("low level, %i days open: %s", (days, state) => {
    const r = dryingStatus({ ...base, level: "low", openedAt: localDaysAgo(days) });
    expect(r.state).toBe(state);
    if (r.state === "advised") expect(r.days).toBe(days);
  });

  it("uses the threshold of each level", () => {
    const at = (level: "medium" | "high" | "very_high", days: number) =>
      dryingStatus({ ...base, level, openedAt: localDaysAgo(days) }).state;
    expect(at("medium", 6)).toBe("ok");
    expect(at("medium", 7)).toBe("advised");
    expect(at("high", 2)).toBe("ok");
    expect(at("high", 3)).toBe("advised");
    expect(at("very_high", 2)).toBe("ok");
    expect(at("very_high", 3)).toBe("advised");
  });

  it("the defaults are 30 / 7 / 3 / 3 days", () => {
    expect(DEFAULT_DRYING_THRESHOLDS).toEqual({ low: 30, medium: 7, high: 3, very_high: 3 });
  });

  it("uses the thresholds it is given, not the defaults", () => {
    const r = dryingStatus({ ...base, openedAt: localDaysAgo(5), thresholds: { ...DEFAULT_DRYING_THRESHOLDS, low: 5 } });
    expect(r).toEqual({ state: "advised", days: 5 });
  });

  it("a spool opened today is ok", () => {
    expect(dryingStatus({ ...base, level: "very_high", openedAt: localDaysAgo(0) })).toEqual({ state: "ok" });
  });
});

describe("dryingStatus: reference date and calendar days", () => {
  it("counts calendar days across a month boundary (1 March minus 22 February = 7 days in 2026)", () => {
    const now = new Date(2026, 2, 1, 0, 30);
    const r = dryingStatus({ ...base, level: "medium", openedAt: "2026-02-22", status: "open", now });
    expect(r).toEqual({ state: "advised", days: 7 });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-02-23", status: "open", now })).toEqual({ state: "ok" });
  });

  it("counts a leap-year February correctly (1 March minus 27 February 2028 = 3 days, minus 28 February = 2 days)", () => {
    const now = new Date(2028, 2, 1, 12, 0);
    expect(dryingStatus({ ...base, level: "high", openedAt: "2028-02-27", status: "open", now })).toEqual({ state: "advised", days: 3 });
    expect(dryingStatus({ ...base, level: "high", openedAt: "2028-02-28", status: "open", now })).toEqual({ state: "ok" });
  });

  it("counts whole days across the spring DST change (Europe/Budapest, 29 March 2026): 23 to 30 March is 7 days", () => {
    // the elapsed time is 7 days minus one hour across the switch; the calendar count is exactly 7
    const now = new Date(2026, 2, 30, 12, 0);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-03-23", status: "open", now })).toEqual({ state: "advised", days: 7 });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-03-24", status: "open", now })).toEqual({ state: "ok" });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-03-23T23:30", status: "open", now })).toEqual({
      state: "advised",
      days: 7,
    });
  });

  it("reads a stored timestamp on its local day", () => {
    const now = new Date(2026, 11, 10, 9, 0);
    const openedAt = new Date(2026, 11, 3, 23, 30).toISOString();
    expect(dryingStatus({ ...base, level: "high", openedAt, status: "open", now })).toEqual({ state: "advised", days: 7 });
  });

  it("counts today on the local day, late in the evening and early in the morning (not the UTC day)", () => {
    // 23:30 local on 10 December: already 11 December in UTC in the Americas, still 10 December in Europe
    const late = new Date(2026, 11, 10, 23, 30);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-04", status: "open", now: late })).toEqual({ state: "ok" });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-03", status: "open", now: late })).toEqual({
      state: "advised",
      days: 7,
    });
    // 00:30 local on 10 December: still 9 December in UTC east of Greenwich
    const early = new Date(2026, 11, 10, 0, 30);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-03", status: "open", now: early })).toEqual({
      state: "advised",
      days: 7,
    });
  });

  it("uses the last drying over an older opened date", () => {
    const r = dryingStatus({
      ...base,
      level: "high",
      status: "open",
      openedAt: localDaysAgo(100),
      lastDriedAt: localDaysAgo(1),
    });
    expect(r).toEqual({ state: "ok" });
  });

  it("an opened spool that was never dried counts from its opened date", () => {
    expect(dryingStatus({ ...base, level: "low", openedAt: localDaysAgo(31), status: "open" })).toEqual({ state: "advised", days: 31 });
  });

  it("a reference date later than now counts as age 0 (visible with a threshold of 0 days)", () => {
    expect(dryingStatus({ ...base, level: "low", openedAt: localDaysAgo(-5), status: "open" })).toEqual({ state: "ok" });
    const zero = { ...DEFAULT_DRYING_THRESHOLDS, low: 0 };
    expect(dryingStatus({ ...base, level: "low", openedAt: localDaysAgo(-5), status: "open", thresholds: zero })).toEqual({
      state: "advised",
      days: 0,
    });
  });

  it("an unreadable reference date is unknown, not a warning", () => {
    expect(dryingStatus({ ...base, level: "low", openedAt: "2026-02-30", status: "open" })).toEqual({ state: "unknown" });
    expect(dryingStatus({ ...base, level: "low", lastDriedAt: "soon", status: "open" })).toEqual({ state: "unknown" });
  });
});

describe("dryingStatus: no warning cases", () => {
  it("an unknown family (no level) is unknown, however old the spool", () => {
    expect(dryingStatus({ ...base, level: null, openedAt: localDaysAgo(900) })).toEqual({ state: "unknown" });
  });

  it("a sealed spool is never advised, even when it was dried long ago", () => {
    expect(dryingStatus({ ...base, level: "very_high", status: "sealed", lastDriedAt: localDaysAgo(400) })).toEqual({ state: "ok" });
    expect(dryingStatus({ ...base, level: "very_high", status: "sealed", openedAt: localDaysAgo(400) })).toEqual({ state: "ok" });
  });

  it("an empty or discarded spool is never advised, even when it was dried long ago", () => {
    for (const status of ["empty", "discarded"]) {
      expect(dryingStatus({ ...base, level: "very_high", status, lastDriedAt: localDaysAgo(400) })).toEqual({ state: "ok" });
      expect(dryingStatus({ ...base, level: "low", status, openedAt: localDaysAgo(90) })).toEqual({ state: "ok" });
      expect(dryingStatus({ ...base, level: "low", status })).toEqual({ state: "ok" });
    }
  });

  it("an empty spool with no level is still unknown, not ok", () => {
    expect(dryingStatus({ ...base, level: null, status: "empty" })).toEqual({ state: "unknown" });
  });

  it("a sealed spool with no reference date is ok, not unknown", () => {
    expect(dryingStatus({ ...base, level: "low", status: "sealed" })).toEqual({ state: "ok" });
  });

  it("an open spool with no reference date is unknown", () => {
    expect(dryingStatus({ ...base, level: "low", status: "open" })).toEqual({ state: "unknown" });
  });

  it("an opened date on a spool with no status is not a reference", () => {
    expect(dryingStatus({ ...base, level: "low", status: null, openedAt: localDaysAgo(90) })).toEqual({ state: "unknown" });
  });
});

// The local-day rules depend on the time zone of the machine, and CI runs in UTC. These cells switch the zone themselves
// (process.env.TZ, restored afterwards) so the same rule is checked in zones east and west of UTC, and across a DST change.
// The first assertion of each cell proves the switch took effect: without it the other assertions would prove nothing.
const ZONES: [string, string][] = [
  ["America/Los_Angeles", "2026-12-10T08:30:00.000Z"],
  ["Pacific/Kiritimati", "2026-12-09T10:30:00.000Z"],
  ["Europe/Budapest", "2026-12-09T23:30:00.000Z"],
];

describe.each(ZONES)("the local-day rules in %s", (zone, midnightOnTheTenthAsUtc) => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.TZ;
    process.env.TZ = zone;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  it("applies the zone to Date", () => {
    expect(new Date(2026, 11, 10, 0, 30).toISOString()).toBe(midnightOnTheTenthAsUtc);
  });

  it("counts today on the local day, late in the evening and early in the morning", () => {
    const late = new Date(2026, 11, 10, 23, 30);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-04", status: "open", now: late })).toEqual({ state: "ok" });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-03", status: "open", now: late })).toEqual({
      state: "advised",
      days: 7,
    });
    const early = new Date(2026, 11, 10, 0, 30);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-12-03", status: "open", now: early })).toEqual({
      state: "advised",
      days: 7,
    });
  });

  it("counts whole calendar days across the spring DST change", () => {
    const now = new Date(2026, 2, 30, 12, 0);
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-03-23", status: "open", now })).toEqual({ state: "advised", days: 7 });
    expect(dryingStatus({ ...base, level: "medium", openedAt: "2026-03-24", status: "open", now })).toEqual({ state: "ok" });
  });

  it("reads a stored timestamp on its local calendar day", () => {
    expect(calendarDayNumber(new Date(2026, 2, 28, 23, 30).toISOString())).toBe(calendarDayNumber("2026-03-28"));
    expect(calendarDayNumber("2026-03-28T23:30")).toBe(calendarDayNumber("2026-03-28"));
  });
});
