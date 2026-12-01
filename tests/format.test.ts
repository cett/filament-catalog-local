import { describe, expect, it } from "vitest";
import { fmtDate, fmtDateTime, fmtG, fmtMoney, fmtNum, fmtRange, makeFormat, safeHex, todayIso } from "@/lib/format";

describe("fmtNum and fmtG: numbers and weights", () => {
  it("shows a dash for a missing or NaN number", () => {
    expect(fmtNum(null)).toBe("—");
    expect(fmtNum(undefined)).toBe("—");
    expect(fmtNum(Number.NaN)).toBe("—");
  });

  it("formats with the locale's separators and the given digits", () => {
    expect(fmtNum(1234.5, 1, "hu")).toBe("1234,5");
    expect(fmtNum(1234.5, 1, "en")).toBe("1,234.5");
  });

  it("shows grams below a kilogram and kilograms from 1000 g on", () => {
    expect(fmtG(750, "en")).toBe("750 g");
    expect(fmtG(1500, "en")).toBe("1.5 kg");
    expect(fmtG(null)).toBe("—");
  });
});

describe("fmtMoney: the currency", () => {
  it("drops the fraction for forints and keeps two digits for other currencies", () => {
    expect(fmtMoney(1234.56, "HUF", "en")).toMatch(/1,235/);
    expect(fmtMoney(9.5, "EUR", "en")).toMatch(/9\.50/);
    expect(fmtMoney(undefined)).toBe("—");
  });

  it("falls back to the number and the code when the currency is not one the runtime knows", () => {
    expect(fmtMoney(3.5, "NOTACODE", "en")).toBe("3.5 NOTACODE");
  });
});

describe("fmtDate and fmtDateTime: dates", () => {
  it("shows a dash when there is no date, and the text itself when it is not a date", () => {
    expect(fmtDate(null)).toBe("—");
    expect(fmtDate("")).toBe("—");
    expect(fmtDate("not a date")).toBe("not a date");
    expect(fmtDateTime(undefined)).toBe("—");
    expect(fmtDateTime("nope")).toBe("nope");
  });

  it("formats a UTC date in the locale, without a time", () => {
    expect(fmtDate("2026-03-05T00:00:00Z", "en")).toBe("5 Mar 2026");
  });

  it("formats a date and time for the locale", () => {
    expect(fmtDateTime("2026-03-05T10:30:00Z", "en")).toMatch(/2026/);
  });
});

describe("fmtRange and makeFormat", () => {
  it("shows the range, a single value when both ends are equal, and the one end that is set", () => {
    expect(fmtRange(10, 20, "C", "en")).toBe("10–20 C");
    expect(fmtRange(15, 15, "", "en")).toBe("15");
    expect(fmtRange(null, 30, "", "en")).toBe("30");
    expect(fmtRange(5, null, "g", "en")).toBe("5 g");
    expect(fmtRange(null, null)).toBe("—");
  });

  it("binds the locale once for the bundle of formatters", () => {
    const f = makeFormat("en");
    expect(f.num(1500)).toBe("1,500");
    expect(f.g(2500)).toBe("2.5 kg");
    expect(f.money(100, "EUR")).toMatch(/100\.00/);
    expect(f.date("2026-01-02T00:00:00Z")).toBe("2 Jan 2026");
    expect(f.dateTime("2026-01-02T00:00:00Z")).toMatch(/2026/);
    expect(f.range(1, 2, "g")).toBe("1–2 g");
  });
});

describe("safeHex and todayIso", () => {
  it("passes only a #RGB or #RRGGBB colour", () => {
    expect(safeHex("#abc")).toBe("#abc");
    expect(safeHex("#AABBCC")).toBe("#AABBCC");
    expect(safeHex("red")).toBeNull();
    expect(safeHex("#abcd")).toBeNull();
    expect(safeHex("url(javascript:1)")).toBeNull();
    expect(safeHex(null)).toBeNull();
  });

  it("gives today as an ISO date", () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
