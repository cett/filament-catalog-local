import { describe, expect, it } from "vitest";
import { DEFAULT_DRYING_THRESHOLDS, type DryingThresholds } from "@/lib/drying";
import { dryingAdvice, dryingAdviceMap, type DryingAdviceInput } from "@/lib/drying-advice";

// A fixed local "now" (noon, so no day boundary is near it in any time zone).
const NOW = new Date(2026, 11, 10, 12, 0);

/** The local calendar date `days` days before NOW, as the forms write it (YYYY-MM-DD). Negative values are in the future. */
function localDaysAgo(days: number): string {
  const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PLA = { materialFamily: "PLA", materialNameRaw: "PLA Basic" };

type Over = { spool?: Partial<DryingAdviceInput["spool"]>; profile?: DryingAdviceInput["profile"]; thresholds?: DryingThresholds };

// An open spool that was never dried, PLA, default thresholds, NOW; `over` replaces any of them.
const input = (over: Over = {}): DryingAdviceInput => ({
  profile: over.profile ?? PLA,
  thresholds: over.thresholds ?? DEFAULT_DRYING_THRESHOLDS,
  now: NOW,
  spool: { status: "open", openedAt: null, lastDriedAt: null, ...over.spool },
});

describe("dryingAdvice: the threshold day", () => {
  it("is advised on the exact threshold day and not the day before", () => {
    expect(dryingAdvice(input({ spool: { openedAt: localDaysAgo(30) } }))).toMatchObject({ days: 30, threshold: 30 });
    expect(dryingAdvice(input({ spool: { openedAt: localDaysAgo(29) } }))).toBeNull();
  });

  it("uses the default threshold of each of the four levels", () => {
    const cases: Array<[string, { materialFamily: string; materialNameRaw?: string }, number, string]> = [
      ["low", { materialFamily: "PLA" }, 30, "low"],
      ["medium", { materialFamily: "PETG" }, 7, "medium"],
      ["high", { materialFamily: "TPU" }, 3, "high"],
      ["very_high", { materialFamily: "PA/Nylon" }, 3, "very_high"],
    ];
    for (const [, profile, threshold, level] of cases) {
      expect(dryingAdvice(input({ profile, spool: { openedAt: localDaysAgo(threshold) } }))).toMatchObject({ threshold, level });
      expect(dryingAdvice(input({ profile, spool: { openedAt: localDaysAgo(threshold - 1) } }))).toBeNull();
    }
  });

  it("uses the thresholds it is given, not the defaults", () => {
    const thresholds = { ...DEFAULT_DRYING_THRESHOLDS, medium: 14 };
    const profile = { materialFamily: "PETG" };
    expect(dryingAdvice(input({ profile, thresholds, spool: { openedAt: localDaysAgo(7) } }))).toBeNull();
    expect(dryingAdvice(input({ profile, thresholds, spool: { openedAt: localDaysAgo(14) } }))).toMatchObject({ days: 14, threshold: 14 });
  });
});

describe("dryingAdvice: statuses", () => {
  it.each(["sealed", "empty", "discarded"])("never advises a %s spool", (status) => {
    expect(dryingAdvice(input({ spool: { status, openedAt: localDaysAgo(400) } }))).toBeNull();
  });

  it("advises an open spool with no drying from its opened date", () => {
    expect(dryingAdvice(input({ spool: { openedAt: localDaysAgo(31) } }))).toEqual({
      days: 31,
      level: "low",
      threshold: 30,
      reference: "opened",
      date: localDaysAgo(31),
    });
  });

  it("returns null for an open spool with neither a drying nor an opened date", () => {
    expect(dryingAdvice(input({ spool: { openedAt: null, lastDriedAt: null } }))).toBeNull();
  });
});

describe("dryingAdvice: reference date", () => {
  it("counts from the last drying, which resets the age of an older opening", () => {
    const result = dryingAdvice(input({ spool: { openedAt: localDaysAgo(60), lastDriedAt: localDaysAgo(2) } }));
    expect(result).toBeNull();
  });

  it("reports the drying as the reference when the spool was dried long ago", () => {
    expect(dryingAdvice(input({ spool: { openedAt: localDaysAgo(90), lastDriedAt: localDaysAgo(45) } }))).toEqual({
      days: 45,
      level: "low",
      threshold: 30,
      reference: "dried",
      date: localDaysAgo(45),
    });
  });

  it("never advises a back-dated drying that lies in the future", () => {
    expect(dryingAdvice(input({ spool: { openedAt: localDaysAgo(90), lastDriedAt: localDaysAgo(-5) } }))).toBeNull();
  });
});

describe("dryingAdvice: unknown materials", () => {
  it("returns null for a family without a level", () => {
    expect(dryingAdvice(input({ profile: { materialFamily: "PP" }, spool: { openedAt: localDaysAgo(400) } }))).toBeNull();
  });

  it("returns null for a composite whose raw name gives no matrix", () => {
    expect(
      dryingAdvice(
        input({ profile: { materialFamily: "Kompozit", materialNameRaw: "Carbon fibre" }, spool: { openedAt: localDaysAgo(400) } }),
      ),
    ).toBeNull();
  });

  it("reads the matrix of a composite from its raw name", () => {
    expect(
      dryingAdvice(input({ profile: { materialFamily: "Kompozit", materialNameRaw: "PA CF" }, spool: { openedAt: localDaysAgo(3) } })),
    ).toMatchObject({ level: "very_high", threshold: 3 });
    expect(
      dryingAdvice(input({ profile: { materialFamily: "Kompozit", materialNameRaw: "PLA Wood" }, spool: { openedAt: localDaysAgo(30) } })),
    ).toMatchObject({ level: "low", threshold: 30 });
  });
});

describe("dryingAdviceMap", () => {
  it("keys the advice by spool id and leaves out the spools without advice", () => {
    const spools = [
      { id: 1, status: "open", openedAt: localDaysAgo(30), lastDriedAt: null },
      { id: 2, status: "open", openedAt: localDaysAgo(29), lastDriedAt: null },
      { id: 3, status: "sealed", openedAt: localDaysAgo(400), lastDriedAt: null },
      { id: 4, status: "open", openedAt: localDaysAgo(90), lastDriedAt: localDaysAgo(3) },
    ];
    const map = dryingAdviceMap({ materialFamily: "PLA" }, spools, DEFAULT_DRYING_THRESHOLDS, NOW);
    expect([...map.keys()]).toEqual([1]);
    expect(map.get(1)).toMatchObject({ days: 30, reference: "opened" });
  });

  it("gives an empty map for a profile without a drying level", () => {
    const spools = [{ id: 1, status: "open", openedAt: localDaysAgo(400), lastDriedAt: null }];
    expect(dryingAdviceMap({ materialFamily: "PP" }, spools, DEFAULT_DRYING_THRESHOLDS, NOW).size).toBe(0);
  });
});
