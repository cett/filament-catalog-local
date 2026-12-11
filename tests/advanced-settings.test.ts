import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { ADVANCED_FIELDS, parseAdvancedValue, parseWholeInRange, advancedField } from "@/lib/app-settings";
import { DEFAULT_FIT_TUNING } from "@/lib/fit";
import { getAdvancedValues, getCacheTtlMs, getFitTuning, getUploadMaxBytes, saveAdvancedValues } from "@/server/app-settings";
import { MESSAGES } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { UPLOAD_MAX_BYTES, saveUpload } from "@/server/uploads";

// The advanced block (four whole-number settings). A stored value that is not a whole number in its range falls back to the
// default of that field; the writer refuses the whole save when any one value is out of range, and stores nothing then.

const KEYS = ADVANCED_FIELDS.map((f) => f.key);

beforeEach(() => {
  const sqlite = getSqlite();
  for (const k of KEYS) sqlite.prepare("delete from settings where key = ?").run(k);
});

const valid = (over: Partial<Record<(typeof KEYS)[number], string>> = {}) => ({
  cache_ttl_hours: "24",
  fit_reserve_c: "10",
  fit_hard_ease: "2",
  upload_max_mib: "10",
  ...over,
});

const errorKeyOf = (fn: () => void): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};

describe("the defaults", () => {
  it("are the values the app had before the block existed", () => {
    expect(advancedField("cache_ttl_hours").def).toBe(24);
    expect(advancedField("fit_reserve_c").def).toBe(10);
    expect(advancedField("fit_hard_ease").def).toBe(2);
    expect(advancedField("upload_max_mib").def).toBe(10);
    expect(DEFAULT_FIT_TUNING).toEqual({ reserveC: 10, hardEase: 2 });
    expect(UPLOAD_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it("are the values in effect while nothing is stored", () => {
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 24, fit_reserve_c: 10, fit_hard_ease: 2, upload_max_mib: 10 });
    expect(getCacheTtlMs()).toBe(24 * 60 * 60 * 1000);
    expect(getFitTuning()).toEqual(DEFAULT_FIT_TUNING);
    expect(getUploadMaxBytes()).toBe(UPLOAD_MAX_BYTES);
  });
});

describe("parseWholeInRange", () => {
  it.each([
    ["1", 1, 168, 1],
    [" 168 ", 1, 168, 168],
    ["0", 0, 50, 0],
    ["11", 1, 11, 11],
  ])("accepts %j in %i..%i as %i", (text, min, max, n) => {
    expect(parseWholeInRange(text, min, max)).toBe(n);
  });

  it.each([
    ["0", 1, 168],
    ["169", 1, 168],
    ["51", 0, 50],
    ["12", 1, 11],
    ["-1", 0, 50],
    ["+5", 0, 50],
    ["2.5", 0, 50],
    ["1e2", 0, 500],
    ["", 0, 50],
    [" ", 0, 50],
    ["abc", 0, 50],
    ["10 MB", 1, 11],
  ])("refuses %j in %i..%i", (text, min, max) => {
    expect(parseWholeInRange(text, min, max)).toBeNull();
  });
});

describe("parseAdvancedValue", () => {
  const ttl = advancedField("cache_ttl_hours");

  it("gives the default for a missing or invalid stored value, and the stored value when it is valid", () => {
    expect(parseAdvancedValue(ttl, null)).toBe(24);
    expect(parseAdvancedValue(ttl, undefined)).toBe(24);
    expect(parseAdvancedValue(ttl, "0")).toBe(24);
    expect(parseAdvancedValue(ttl, "169")).toBe(24);
    expect(parseAdvancedValue(ttl, "bad")).toBe(24);
    expect(parseAdvancedValue(ttl, "48")).toBe(48);
  });
});

describe("saveAdvancedValues", () => {
  it("stores the four values and the getters read them on the next call", () => {
    saveAdvancedValues(valid({ cache_ttl_hours: "72", fit_reserve_c: "5", fit_hard_ease: "0", upload_max_mib: "11" }));
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 72, fit_reserve_c: 5, fit_hard_ease: 0, upload_max_mib: 11 });
    expect(getCacheTtlMs()).toBe(72 * 60 * 60 * 1000);
    expect(getFitTuning()).toEqual({ reserveC: 5, hardEase: 0 });
    expect(getUploadMaxBytes()).toBe(11 * 1024 * 1024);
    saveAdvancedValues(valid({ cache_ttl_hours: "1" }));
    expect(getCacheTtlMs()).toBe(60 * 60 * 1000);
  });

  it("accepts the range edges", () => {
    saveAdvancedValues(valid({ cache_ttl_hours: "168", fit_reserve_c: "0", fit_hard_ease: "5", upload_max_mib: "1" }));
    expect(getAdvancedValues()).toMatchObject({ cache_ttl_hours: 168, fit_reserve_c: 0, fit_hard_ease: 5, upload_max_mib: 1 });
  });

  it("refuses one bad value with that field's error, and stores nothing (not even the valid ones)", () => {
    saveAdvancedValues(valid({ cache_ttl_hours: "48" }));
    expect(errorKeyOf(() => saveAdvancedValues(valid({ cache_ttl_hours: "48", upload_max_mib: "12" })))).toBe(
      "settings.advanced.uploadMax.invalid",
    );
    expect(errorKeyOf(() => saveAdvancedValues(valid({ cache_ttl_hours: "0", fit_reserve_c: "7" })))).toBe(
      "settings.advanced.cacheTtl.invalid",
    );
    expect(errorKeyOf(() => saveAdvancedValues(valid({ fit_reserve_c: "51" })))).toBe("settings.advanced.fitReserve.invalid");
    expect(errorKeyOf(() => saveAdvancedValues(valid({ fit_hard_ease: "6" })))).toBe("settings.advanced.fitHardEase.invalid");
    // the failed saves changed nothing: the stored 48 is still there and the others are still the defaults
    expect(getAdvancedValues()).toEqual({ cache_ttl_hours: 48, fit_reserve_c: 10, fit_hard_ease: 2, upload_max_mib: 10 });
  });

  it("refuses a value that is not a whole number, with the field's error", () => {
    expect(errorKeyOf(() => saveAdvancedValues(valid({ upload_max_mib: "10.5" })))).toBe("settings.advanced.uploadMax.invalid");
    expect(errorKeyOf(() => saveAdvancedValues(valid({ fit_reserve_c: "" })))).toBe("settings.advanced.fitReserve.invalid");
    expect(getAdvancedValues().upload_max_mib).toBe(10);
  });

  it("the error carries the range as parameters", () => {
    try {
      saveAdvancedValues(valid({ cache_ttl_hours: "500" }));
      throw new Error("expected a refusal");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).params).toEqual({ min: 1, max: 168 });
    }
  });

  it("an invalid stored value (changed by hand in the database) reads as the default", () => {
    const sqlite = getSqlite();
    sqlite.prepare("insert into settings (key, value, updated_at) values (?, ?, ?)").run("upload_max_mib", "99", new Date().toISOString());
    expect(getUploadMaxBytes()).toBe(10 * 1024 * 1024);
  });
});

describe("the advanced texts", () => {
  it("every field has its label, hint and refusal in both languages, and the refusal and the hint name the range", () => {
    for (const f of ADVANCED_FIELDS) {
      const stem = f.errorKey.replace(/\.invalid$/, "");
      for (const lang of ["hu", "en"] as const) {
        expect(MESSAGES[lang][`${stem}.invalid`], `${lang} ${stem}.invalid`).toBeTypeOf("string");
        expect(MESSAGES[lang][f.errorKey], f.errorKey).toMatch(/\{min\}/);
        expect(MESSAGES[lang][f.errorKey], f.errorKey).toMatch(/\{max\}/);
        expect(MESSAGES[lang][`${stem}.hint`], `${lang} ${stem}.hint`).toMatch(/\{min\}/);
      }
    }
  });
});

describe("the upload limit in effect", () => {
  const MIB = 1024 * 1024;

  it("refuses a file over the stored limit and names that limit; a file at the limit is not refused for its size", async () => {
    saveAdvancedValues(valid({ upload_max_mib: "1" }));
    const over = await saveUpload(1, new File([new Uint8Array(MIB + 1)], "big.pdf"), "tds");
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error.key).toBe("upload.error.tooLarge");
      expect(over.error.params).toEqual({ max: 1 });
    }
    // exactly 1 MiB passes the size check; zero bytes are not a PDF, so it is refused for its type, not its size
    const atLimit = await saveUpload(1, new File([new Uint8Array(MIB)], "edge.pdf"), "tds");
    expect(!atLimit.ok && atLimit.error.key).toBe("upload.error.badType");
  });
});

describe("the fit labels the advanced hints quote", () => {
  it("name the labels the fit shows (English): the headroom hint the Ideal label, the difficulty hint the Prints well label", () => {
    expect(MESSAGES.en["settings.advanced.fitReserve.hint"]).toContain(MESSAGES.en["fit.label.ideal"]);
    expect(MESSAGES.en["settings.advanced.fitHardEase.hint"]).toContain(MESSAGES.en["fit.label.ok"]);
  });
});
