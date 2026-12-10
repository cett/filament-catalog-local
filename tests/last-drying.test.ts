import { describe, expect, it } from "vitest";
import { lastDryingLine } from "@/lib/last-drying";

// The stored last drying of a spool as one line. The date formatter is passed in; here a plain one stands in for fm.date.
const date = (v: string | null | undefined) => (v ? `D(${v})` : "-");
const spool = (over: { lastDriedAt?: string | null; lastDryTempC?: number | null; lastDryHours?: number | null }) => ({
  lastDriedAt: null,
  lastDryTempC: null,
  lastDryHours: null,
  ...over,
});

describe("lastDryingLine", () => {
  it("prints the date, the temperature and the hours when all three are stored", () => {
    expect(lastDryingLine(spool({ lastDriedAt: "2026-12-01", lastDryTempC: 65, lastDryHours: 4 }), date)).toBe(
      "D(2026-12-01) · 65 °C · 4 h",
    );
  });

  it("prints only the date when no temperature and no hours are stored", () => {
    expect(lastDryingLine(spool({ lastDriedAt: "2026-12-01" }), date)).toBe("D(2026-12-01)");
  });

  it("prints the date and the temperature without the hours", () => {
    expect(lastDryingLine(spool({ lastDriedAt: "2026-12-01", lastDryTempC: 50 }), date)).toBe("D(2026-12-01) · 50 °C");
  });

  it("prints the date and the hours without the temperature", () => {
    expect(lastDryingLine(spool({ lastDriedAt: "2026-12-01", lastDryHours: 0 }), date)).toBe("D(2026-12-01) · 0 h");
  });

  it("returns null when the spool has no last drying, even if a temperature or hours are left behind", () => {
    expect(lastDryingLine(spool({}), date)).toBeNull();
    expect(lastDryingLine(spool({ lastDryTempC: 65, lastDryHours: 4 }), date)).toBeNull();
  });

  it("keeps the order date, temperature, hours (a swap would print 4 °C · 65 h)", () => {
    expect(lastDryingLine(spool({ lastDriedAt: "2026-12-01", lastDryTempC: 4, lastDryHours: 65 }), date)).toBe(
      "D(2026-12-01) · 4 °C · 65 h",
    );
  });
});
