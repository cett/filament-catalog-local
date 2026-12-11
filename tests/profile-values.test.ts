import { describe, expect, it } from "vitest";
import {
  EANS_MAX,
  TAGS_MAX,
  TAG_MAX_LENGTH,
  eanCheckDigitOk,
  eanWarnings,
  isCountryCode,
  parseCountry,
  parseEans,
  parseHexList,
  parseTags,
  splitList,
} from "@/lib/profile-values";

const value = (r: ReturnType<typeof parseHexList>) => (r.ok ? r.value : `ERR:${r.key}`);

describe("parseHexList: 2 to 8 colours as #RRGGBB, canonical upper case", () => {
  it("rejects 1 colour and 9 colours, accepts the boundaries 2 and 8", () => {
    const hex = (n: number) => Array.from({ length: n }, (_, i) => `#0000${(i + 10).toString(16).toUpperCase().padStart(2, "0")}`);
    expect(value(parseHexList(hex(1).join(",")))).toBe("ERR:validation.hexList");
    expect(value(parseHexList(hex(2).join(",")))).toBe(hex(2).join(","));
    expect(value(parseHexList(hex(8).join(",")))).toBe(hex(8).join(","));
    expect(value(parseHexList(hex(9).join(",")))).toBe("ERR:validation.hexList");
  });

  it("carries the limits as parameters of the error", () => {
    expect(parseHexList("#112233")).toEqual({ ok: false, key: "validation.hexList", params: { min: 2, max: 8 } });
  });

  it("rejects a bad item anywhere in the list: no #, 3-digit shorthand, 5 or 7 digits, non-hex letter, a name", () => {
    for (const bad of ["112233", "#123", "#12345", "#1234567", "#12345G", "red"])
      expect(value(parseHexList(`#112233, ${bad}`)), bad).toBe("ERR:validation.hexList");
    expect(value(parseHexList(`${"#112233"},${"#12345G"}`))).toBe("ERR:validation.hexList");
  });

  it("normalises case and separators (commas, spaces, semicolons, newlines) to upper case joined by a bare comma", () => {
    expect(value(parseHexList("#aabbcc  #DDEEFF"))).toBe("#AABBCC,#DDEEFF");
    expect(value(parseHexList("#aabbcc;#ddeeff,\n#001122"))).toBe("#AABBCC,#DDEEFF,#001122");
  });

  it("keeps a repeated colour (a gradient can return to its first colour) and the input order", () => {
    expect(value(parseHexList("#FF0000,#00FF00,#FF0000"))).toBe("#FF0000,#00FF00,#FF0000");
  });

  it("an input with no item at all is no value (null), not an error", () => {
    expect(value(parseHexList(""))).toBeNull();
    expect(value(parseHexList(" , ; "))).toBeNull();
  });
});

describe("parseTags: lower case, trimmed, unique, sorted, at most 20 of 40 characters", () => {
  it("normalises case, whitespace, duplicates and order", () => {
    expect(value(parseTags("  Wall Shelf , boxed,BOXED,  gift  "))).toBe("boxed,gift,wall shelf");
  });

  it("collapses inner whitespace runs and treats a newline like a comma", () => {
    expect(value(parseTags("a   b\nc"))).toBe("a b,c");
  });

  it("drops empty items and returns null when nothing is left", () => {
    expect(value(parseTags("a,, ,b,"))).toBe("a,b");
    expect(value(parseTags(" , , "))).toBeNull();
    expect(value(parseTags(""))).toBeNull();
  });

  it("accepts a 40 character tag and rejects a 41 character one", () => {
    expect(value(parseTags("x".repeat(TAG_MAX_LENGTH)))).toBe("x".repeat(TAG_MAX_LENGTH));
    expect(parseTags("x".repeat(TAG_MAX_LENGTH + 1))).toEqual({ ok: false, key: "validation.tagTooLong", params: { max: 40 } });
  });

  it("counts characters, not UTF-16 units: 40 accented letters and 40 emoji pass, 41 do not", () => {
    expect(parseTags("é".repeat(40)).ok).toBe(true);
    expect(parseTags("🙂".repeat(40)).ok).toBe(true);
    expect(parseTags("🙂".repeat(41)).ok).toBe(false);
  });

  it("accepts 20 distinct tags and rejects 21", () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => `t${String(i).padStart(2, "0")}`);
    expect(value(parseTags(tags(TAGS_MAX).join(",")))).toBe(tags(TAGS_MAX).join(","));
    expect(parseTags(tags(TAGS_MAX + 1).join(","))).toEqual({ ok: false, key: "validation.tagsTooMany", params: { max: 20 } });
  });

  it("counts the limit after de-duplication: 25 items with 5 repeats are 20 tags and pass", () => {
    const base = Array.from({ length: 20 }, (_, i) => `t${String(i).padStart(2, "0")}`);
    expect(parseTags([...base, ...base.slice(0, 5)].join(",")).ok).toBe(true);
  });

  it("sorts by code point, so the order does not depend on the machine locale", () => {
    expect(value(parseTags("b,a,B,Z,ä"))).toBe("a,b,z,ä");
  });

  it("is idempotent: the stored form parses to itself", () => {
    const once = value(parseTags(" Zeta, alpha ,Beta"));
    expect(value(parseTags(once as string))).toBe(once);
  });
});

describe("EAN codes: shape and the GS1 check digit", () => {
  it("accepts the lengths 8, 12, 13 and 14 and rejects 7, 9, 10, 11, 15", () => {
    for (const n of [8, 12, 13, 14]) expect(parseEans("1".repeat(n)).ok, `${n}`).toBe(true);
    for (const n of [7, 9, 10, 11, 15])
      expect(parseEans("1".repeat(n)), `${n}`).toEqual({ ok: false, key: "validation.eans", params: undefined });
  });

  it("rejects letters, a dash and a space inside a code", () => {
    for (const bad of ["40063813339A1", "4006381-333931", "40063 81333931x"]) expect(parseEans(bad).ok, bad).toBe(false);
  });

  it("splits on commas, spaces and semicolons, drops duplicates and keeps the input order", () => {
    expect(value(parseEans("4006381333931 5012345678900,4006381333931;96385074"))).toBe("4006381333931,5012345678900,96385074");
  });

  it("a wrong check digit is NOT a validation error (it is a warning), the code is stored", () => {
    expect(value(parseEans("4006381333932"))).toBe("4006381333932");
    expect(eanWarnings("4006381333932,4006381333931")).toEqual(["4006381333932"]);
  });

  it("knows the check digit of real codes of each length", () => {
    expect(eanCheckDigitOk("4006381333931")).toBe(true); // EAN-13
    expect(eanCheckDigitOk("96385074")).toBe(true); // EAN-8
    expect(eanCheckDigitOk("036000291452")).toBe(true); // UPC-A (12)
    expect(eanCheckDigitOk("10012345678902")).toBe(true); // GTIN-14
    expect(eanCheckDigitOk("96385075")).toBe(false);
    expect(eanCheckDigitOk("036000291453")).toBe(false);
    expect(eanCheckDigitOk("10012345678903")).toBe(false);
  });

  it("a check digit of 0 is handled (the (10 - sum % 10) % 10 edge)", () => {
    expect(eanCheckDigitOk("5012345678900")).toBe(true);
    expect(eanCheckDigitOk("5012345678901")).toBe(false);
  });

  it("returns false, not a throw, for a value of the wrong shape", () => {
    expect(eanCheckDigitOk("")).toBe(false);
    expect(eanCheckDigitOk("12345")).toBe(false);
    expect(eanWarnings(null)).toEqual([]);
    expect(eanWarnings("")).toEqual([]);
  });

  it("accepts 20 distinct codes and rejects 21", () => {
    const codes = (n: number) => Array.from({ length: n }, (_, i) => String(10000000 + i));
    expect(parseEans(codes(EANS_MAX).join(",")).ok).toBe(true);
    expect(parseEans(codes(EANS_MAX + 1).join(","))).toEqual({ ok: false, key: "validation.eansTooMany", params: { max: 20 } });
  });

  it("no item at all is null", () => {
    expect(value(parseEans(" ,; "))).toBeNull();
  });
});

describe("country code: ISO 3166-1 alpha-2", () => {
  it("accepts real codes and upper-cases a lower-case input (lenient input, canonical storage)", () => {
    expect(value(parseCountry("HU"))).toBe("HU");
    expect(value(parseCountry(" de "))).toBe("DE");
    expect(value(parseCountry("cn"))).toBe("CN");
  });

  it("rejects a name, one or three letters, digits, and an unassigned pair of letters", () => {
    for (const bad of ["Hungary", "H", "HUN", "12", "H1", "XX", "QQ"])
      expect(parseCountry(bad), bad).toEqual({ ok: false, key: "validation.country", params: undefined });
  });

  it("rejects ZZ (the 'unknown region' placeholder is not a country)", () => {
    expect(isCountryCode("ZZ")).toBe(false);
  });

  it("empty is null", () => {
    expect(value(parseCountry("  "))).toBeNull();
  });

  it("isCountryCode wants the canonical upper-case form", () => {
    expect(isCountryCode("hu")).toBe(false);
    expect(isCountryCode("HU")).toBe(true);
  });
});

describe("splitList", () => {
  it("splits a stored list and tolerates null and the empty string", () => {
    expect(splitList("a,b")).toEqual(["a", "b"]);
    expect(splitList(null)).toEqual([]);
    expect(splitList(undefined)).toEqual([]);
    expect(splitList("")).toEqual([]);
  });
});
