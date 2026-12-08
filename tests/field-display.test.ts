import { describe, expect, it } from "vitest";
import { tFor } from "@/i18n/core";
import { countryName, countryOptions, structuredText } from "@/lib/field-display";
import { FIELD_BY_KEY } from "@/lib/fields";
import { ISO_COUNTRY_CODES, isCountryCode, parseCountry } from "@/lib/profile-values";

const en = tFor("en");
const hu = tFor("hu");
const show = (key: string, v: string | number | boolean | null, locale: "en" | "hu" = "en") =>
  structuredText(FIELD_BY_KEY[key], v, locale === "en" ? en : hu, locale);

describe("structuredText: the display text of the structured values", () => {
  it("a marker select shows its translated label in the UI language", () => {
    expect(show("finishKind", "matte")).toBe("Matte");
    expect(show("finishKind", "matte", "hu")).toBe("Matt");
    expect(show("pattern", "sparkle", "hu")).toBe("Csillogó");
    expect(show("multiColorDirection", "longitudinal", "hu")).toBe("Hosszanti");
  });

  it("the material family keeps its raw value (it has its own display rule)", () => {
    expect(show("materialFamily", "Kompozit")).toBeNull();
  });

  it("the country shows the name and the code, in the UI language", () => {
    expect(show("countryOfOrigin", "HU")).toBe("Hungary (HU)");
    expect(show("countryOfOrigin", "HU", "hu")).toBe("Magyarország (HU)");
    expect(show("countryOfOrigin", "DE", "hu")).toBe("Németország (DE)");
  });

  it("the lists show their items separated by a comma and a space", () => {
    expect(show("colorHexes", "#AABBCC,#DDEEFF")).toBe("#AABBCC, #DDEEFF");
    expect(show("tags", "a,b,c")).toBe("a, b, c");
    expect(show("eans", "4006381333931,96385074")).toBe("4006381333931, 96385074");
  });

  it("an empty value has no text, and a field of an older type is left to its own rendering", () => {
    expect(show("tags", null)).toBeNull();
    expect(show("tags", "")).toBeNull();
    expect(show("finish", "silk")).toBeNull();
    expect(show("transmissionDistanceMm", 2)).toBeNull();
    expect(show("glow", true)).toBeNull();
  });
});

describe("country names and options", () => {
  it("names a code in the UI language, and falls back to the code for an unknown one", () => {
    expect(countryName("CN", "en")).toBe("China");
    expect(countryName("CN", "hu")).toBe("Kína");
    expect(countryName("XX", "en")).toBe("XX");
  });

  it("lists exactly the ISO countries, each with a real name (not its own code), in both languages", () => {
    for (const locale of ["en", "hu"] as const) {
      const options = countryOptions(locale);
      expect(options.map((o) => o.value).sort()).toEqual([...ISO_COUNTRY_CODES].sort());
      for (const o of options) expect(o.label, `${locale} ${o.value}`).not.toBe(o.value);
    }
  });

  it("sorts by the name in the UI language, so Hungarian names are in Hungarian order", () => {
    const labels = countryOptions("hu").map((o) => o.label);
    const collator = new Intl.Collator("hu-HU");
    expect(labels).toEqual([...labels].sort(collator.compare));
    expect(labels.indexOf("Csád")).toBeLessThan(labels.indexOf("Dánia"));
  });
});

describe("the ISO country list used by the validation", () => {
  it("has the 249 assigned codes, unique, sorted, two upper-case letters", () => {
    expect(ISO_COUNTRY_CODES).toHaveLength(249);
    expect(new Set(ISO_COUNTRY_CODES).size).toBe(249);
    expect([...ISO_COUNTRY_CODES]).toEqual([...ISO_COUNTRY_CODES].sort());
    for (const c of ISO_COUNTRY_CODES) expect(c).toMatch(/^[A-Z]{2}$/);
  });

  it("rejects retired and reserved codes the runtime still names (SU, YU, UK, EU, XK, AN, ZZ)", () => {
    for (const c of ["SU", "YU", "UK", "EU", "XK", "AN", "ZZ", "UN", "AC"]) {
      expect(isCountryCode(c), c).toBe(false);
      expect(parseCountry(c).ok, c).toBe(false);
    }
  });

  it("accepts the codes that are easy to forget: the newest, the smallest and the unusual ones", () => {
    for (const c of ["SS", "CW", "SX", "BQ", "AX", "TL", "VA", "GB", "AQ", "TW"])
      expect(parseCountry(c), c).toEqual({ ok: true, value: c });
  });
});
