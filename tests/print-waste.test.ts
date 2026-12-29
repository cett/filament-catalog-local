import { describe, expect, it } from "vitest";
import { AppError } from "@/i18n/errors";
import { effectiveWasteG, FAIL_REASONS, NO_OUTCOME_FACTS, resolveFacts, type OutcomeChange } from "@/server/stock/print-waste";

// The rules of the waste grams and the failure reason of a print, on their own (no database).

/** The error key the change is refused with; fails when it is not refused. */
function refusal(change: OutcomeChange, total = 100, stored = NO_OUTCOME_FACTS): string {
  try {
    resolveFacts(stored, change, total);
  } catch (e) {
    if (e instanceof AppError) return e.key;
    throw e;
  }
  throw new Error("accepted");
}

describe("resolveFacts", () => {
  it("has the ten reasons of the list and accepts each on a failed print", () => {
    expect(FAIL_REASONS).toEqual([
      "adhesion",
      "spaghetti",
      "layer_shift",
      "clog",
      "filament",
      "quality",
      "design",
      "stopped",
      "printer",
      "other",
    ]);
    for (const failReason of FAIL_REASONS) {
      expect(resolveFacts(NO_OUTCOME_FACTS, { failed: true, failReason }, 100)).toEqual({ wasteG: null, failReason });
    }
  });

  it("accepts waste from 0 to the total on a successful print, the decimals of a sum included", () => {
    expect(resolveFacts(NO_OUTCOME_FACTS, { failed: false, wasteG: 0 }, 100).wasteG).toBe(0);
    expect(resolveFacts(NO_OUTCOME_FACTS, { failed: false, wasteG: 100 }, 100).wasteG).toBe(100);
    // 0.1 + 0.2 is a hair more than 0.3, 0.7 + 0.1 a hair less than 0.8: both equal their total
    expect(resolveFacts(NO_OUTCOME_FACTS, { failed: false, wasteG: 0.8 }, 0.7 + 0.1).wasteG).toBe(0.8);
    expect(resolveFacts(NO_OUTCOME_FACTS, { failed: false, wasteG: 0.1 + 0.2 }, 0.3).wasteG).toBe(0.1 + 0.2);
  });

  it("refuses what does not fit", () => {
    expect(refusal({ failed: false, wasteG: -1 })).toBe("prints.error.wasteRange");
    expect(refusal({ failed: false, wasteG: 101 })).toBe("prints.error.wasteRange");
    expect(refusal({ failed: false, wasteG: Number.NaN })).toBe("prints.error.wasteRange");
    expect(refusal({ failed: true, wasteG: 1 })).toBe("prints.error.wasteOnFailed");
    expect(refusal({ failed: false, failReason: "clog" })).toBe("prints.error.reasonOnSuccess");
    expect(refusal({ failed: true, failReason: "gremlins" })).toBe("prints.error.reasonUnknown");
  });

  it("keeps a value left out and clears one given as null", () => {
    const success = { wasteG: 10, failReason: null };
    expect(resolveFacts(success, { failed: false }, 100)).toEqual(success);
    expect(resolveFacts(success, { failed: false, wasteG: null }, 100).wasteG).toBeNull();
    const failed = { wasteG: null, failReason: "clog" };
    expect(resolveFacts(failed, { failed: true }, 100)).toEqual(failed);
    expect(resolveFacts(failed, { failed: true, failReason: null }, 100).failReason).toBeNull();
  });

  it("clears the column the new flag does not take, also when the change does not name it", () => {
    expect(resolveFacts({ wasteG: 10, failReason: null }, { failed: true }, 100)).toEqual(NO_OUTCOME_FACTS);
    expect(resolveFacts({ wasteG: null, failReason: "clog" }, { failed: false }, 100)).toEqual(NO_OUTCOME_FACTS);
  });

  it("does not validate the stored value again when it comes back unchanged", () => {
    const over = { wasteG: 80, failReason: null };
    expect(resolveFacts(over, { failed: false, wasteG: 80 }, 50)).toEqual(over);
    // another value is validated as any new one
    expect(refusal({ failed: false, wasteG: 70 }, 50, over)).toBe("prints.error.wasteRange");
  });
});

describe("effectiveWasteG", () => {
  it("is the whole of a failed print, the stored figure of a successful one, never more than the total", () => {
    expect(effectiveWasteG({ failed: true, wasteG: null }, 120)).toBe(120);
    expect(effectiveWasteG({ failed: false, wasteG: null }, 120)).toBe(0);
    expect(effectiveWasteG({ failed: false, wasteG: 30 }, 120)).toBe(30);
    expect(effectiveWasteG({ failed: false, wasteG: 150 }, 120)).toBe(120);
  });
});
