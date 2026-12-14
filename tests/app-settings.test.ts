import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { LOW_STOCK_DEFAULT_G, LOW_STOCK_KEY, parseLowStockG, parseLowStockText } from "@/lib/app-settings";
import { isLowStock, type SpoolView } from "@/server/catalog";
import { getLowStockG, saveLowStockG } from "@/server/app-settings";
import { AppError } from "@/i18n/errors";
import { setSetting } from "@/server/settings";

// The low-stock limit: one whole number of grams in 1..100000, default 200. A stored value that is not one falls back to the
// default; the writer never stores a bad value.

beforeEach(() => {
  getSqlite().prepare("delete from settings where key = ?").run(LOW_STOCK_KEY);
});

const keyOf = (fn: () => void): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};

describe("parseLowStockText", () => {
  it.each([
    ["1", 1],
    ["350", 350],
    [" 350 ", 350],
    ["100000", 100000],
  ])("accepts %j as %i", (text, grams) => {
    expect(parseLowStockText(text)).toBe(grams);
  });

  it.each(["", " ", "0", "100001", "-5", "+5", "3.5", "1e3", "abc", "350g", "1 000"])("refuses %j", (text) => {
    expect(parseLowStockText(text)).toBeNull();
  });
});

describe("parseLowStockG", () => {
  it("gives the default for a missing or invalid stored value", () => {
    expect(LOW_STOCK_DEFAULT_G).toBe(200);
    expect(parseLowStockG(null)).toBe(200);
    expect(parseLowStockG(undefined)).toBe(200);
    expect(parseLowStockG("bad")).toBe(200);
    expect(parseLowStockG("0")).toBe(200);
  });

  it("gives the stored value when it is valid", () => {
    expect(parseLowStockG("350")).toBe(350);
  });
});

describe("getLowStockG and saveLowStockG", () => {
  it("is the default while nothing is stored, and reads the stored value on the next call", () => {
    expect(getLowStockG()).toBe(200);
    saveLowStockG("350");
    expect(getLowStockG()).toBe(350);
    saveLowStockG("120");
    expect(getLowStockG()).toBe(120);
  });

  it("refuses an invalid value and keeps the stored one", () => {
    saveLowStockG("350");
    expect(keyOf(() => saveLowStockG("0"))).toBe("settings.lowStock.invalid");
    expect(keyOf(() => saveLowStockG("abc"))).toBe("settings.lowStock.invalid");
    expect(getLowStockG()).toBe(350);
  });

  it("an invalid stored value reads as the default", () => {
    setSetting(LOW_STOCK_KEY, "-1");
    expect(getLowStockG()).toBe(200);
  });
});

describe("isLowStock with a limit", () => {
  const spool = (stockG: number, status = "open") => ({ stockG, status }) as unknown as SpoolView;

  it("counts an open spool at or under the given limit", () => {
    expect(isLowStock(spool(300), 350)).toBe(true);
    expect(isLowStock(spool(350), 350)).toBe(true);
    expect(isLowStock(spool(351), 350)).toBe(false);
  });

  it("uses the default limit when none is given", () => {
    expect(isLowStock(spool(200))).toBe(true);
    expect(isLowStock(spool(201))).toBe(false);
  });

  it("never counts a sealed spool or one without a known stock", () => {
    expect(isLowStock(spool(10, "sealed"), 350)).toBe(false);
    expect(isLowStock({ stockG: null, status: "open" } as unknown as SpoolView, 350)).toBe(false);
  });
});
