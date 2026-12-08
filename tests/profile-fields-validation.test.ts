import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { MESSAGES } from "@/i18n/core";
import { translateError } from "@/i18n/errors";
import { FIELDS, FIELD_BY_KEY, FINISH_KINDS, MULTI_COLOR_DIRECTIONS, PATTERNS } from "@/lib/fields";
import { createProfile, getProfile, profileInputSchema, updateProfile, type ProfileValues } from "@/server/profiles";
import { profile } from "./helpers";

const t = (key: string, params?: Record<string, unknown>) => {
  const raw = MESSAGES.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => {
    const p = params?.[k];
    return typeof p === "object" && p !== null && "$t" in p ? (MESSAGES.en[(p as { $t: string }).$t] ?? "") : String(p ?? "");
  });
};

/** The translated messages of a rejected profile, or [] when it parses. */
function errorsOf(over: ProfileValues): string[] {
  try {
    profileInputSchema.parse(profile(over));
    return [];
  } catch (e) {
    return translateError(e, t);
  }
}
const parsed = (over: ProfileValues) => profileInputSchema.parse(profile(over)) as ProfileValues;

const NEW_KEYS = [
  "colorHexes",
  "multiColorDirection",
  "finishKind",
  "pattern",
  "translucent",
  "glow",
  "transmissionDistanceMm",
  "countryOfOrigin",
  "eans",
  "eansRefill",
  "isRefill",
  "tags",
];

describe("the new structured fields in FIELDS", () => {
  it("are all there, optional, and every one has an English and a Hungarian label and hint", () => {
    for (const k of NEW_KEYS) {
      const f = FIELD_BY_KEY[k];
      expect(f, k).toBeDefined();
      expect(f.required, k).toBeFalsy();
      expect(f.hint, k).toBe(true);
      for (const lang of ["en", "hu"] as const) {
        expect(MESSAGES[lang][`field.${k}`], `${lang} label ${k}`).toBeTruthy();
        expect(MESSAGES[lang][`field.${k}.hint`], `${lang} hint ${k}`).toBeTruthy();
      }
    }
  });

  it("keep the older fields in front of them in FIELDS (the CSV column order of the older fields does not move)", () => {
    const keys = FIELDS.map((f) => f.key);
    const firstNew = Math.min(...NEW_KEYS.map((k) => keys.indexOf(k as never)));
    expect(keys.slice(0, firstNew)).not.toContain("colorHexes");
    expect(keys.slice(firstNew - 3, firstNew)).toEqual(["datasheetUrl", "tdsUrl", "sdsUrl"]);
  });

  it("take the SpoolmanDB value sets for the selects, and every choice has a label in both languages", () => {
    expect(FINISH_KINDS).toEqual(["matte", "glossy"]);
    expect(PATTERNS).toEqual(["marble", "sparkle"]);
    expect(MULTI_COLOR_DIRECTIONS).toEqual(["coaxial", "longitudinal"]);
    for (const k of ["finishKind", "pattern", "multiColorDirection"])
      for (const o of FIELD_BY_KEY[k].options!)
        for (const lang of ["en", "hu"] as const) expect(MESSAGES[lang][`fieldopt.${k}.${o}`], `${lang} ${k}.${o}`).toBeTruthy();
  });

  it("declare the transmission distance in millimetres, exclusive of 0 and up to 100 (the unit shows in the form and the exports)", () => {
    expect(FIELD_BY_KEY.transmissionDistanceMm).toMatchObject({ type: "number", unit: "mm", min: 0, exclusiveMin: true, max: 100 });
  });

  it("leave a profile without any of them valid, with every new key null", () => {
    const p = parsed({});
    for (const k of NEW_KEYS) expect(p[k as keyof ProfileValues], k).toBeNull();
  });
});

describe("colorHexes validation through the profile schema", () => {
  it("stores a normalised list", () => {
    expect(parsed({ colorHexes: "#aabbcc, #ddeeff" }).colorHexes).toBe("#AABBCC,#DDEEFF");
  });
  it("rejects 1 and 9 colours with a message in the user's language that names the field and the limits", () => {
    expect(errorsOf({ colorHexes: "#112233" })).toEqual(["Colour swatches (hex list): 2 to 8 colours in #RRGGBB format, comma separated"]);
    expect(errorsOf({ colorHexes: Array(9).fill("#112233").join(",") })).toHaveLength(1);
  });
  it("rejects a malformed colour", () => {
    expect(errorsOf({ colorHexes: "#112233,blue" })).toHaveLength(1);
  });
  it("treats the empty string as no value", () => {
    expect(parsed({ colorHexes: "" }).colorHexes).toBeNull();
  });
});

describe("the select markers", () => {
  it("accept exactly their SpoolmanDB keys", () => {
    expect(parsed({ finishKind: "matte" }).finishKind).toBe("matte");
    expect(parsed({ pattern: "sparkle" }).pattern).toBe("sparkle");
    expect(parsed({ multiColorDirection: "longitudinal" }).multiColorDirection).toBe("longitudinal");
  });
  it("reject a translated or capitalised value and a value of another select", () => {
    expect(errorsOf({ finishKind: "Matt" })).toEqual(["Finish (marker): invalid value"]);
    expect(errorsOf({ finishKind: "MATTE" })).toHaveLength(1);
    expect(errorsOf({ pattern: "matte" })).toHaveLength(1);
    expect(errorsOf({ multiColorDirection: "radial" })).toHaveLength(1);
  });
  it("treat the empty choice as unknown (null)", () => {
    expect(parsed({ finishKind: "" }).finishKind).toBeNull();
  });
});

describe("the three-state markers translucent, glow and isRefill", () => {
  it.each(["translucent", "glow", "isRefill"] as const)("%s: yes/no strings and booleans, empty is unknown", (k) => {
    expect(parsed({ [k]: "yes" })[k]).toBe(true);
    expect(parsed({ [k]: "no" })[k]).toBe(false);
    expect(parsed({ [k]: true })[k]).toBe(true);
    expect(parsed({ [k]: false })[k]).toBe(false);
    expect(parsed({ [k]: "" })[k]).toBeNull();
    expect(errorsOf({ [k]: "maybe" })).toHaveLength(1);
  });
});

describe("transmissionDistanceMm: above 0, at most 100", () => {
  it("accepts a small positive value, 100 and a decimal comma", () => {
    expect(parsed({ transmissionDistanceMm: 0.01 }).transmissionDistanceMm).toBe(0.01);
    expect(parsed({ transmissionDistanceMm: 100 }).transmissionDistanceMm).toBe(100);
    expect(parsed({ transmissionDistanceMm: "1,5" }).transmissionDistanceMm).toBe(1.5);
  });
  it("rejects 0 and a negative value with the 'greater than' message, not 'at least'", () => {
    expect(errorsOf({ transmissionDistanceMm: 0 })).toEqual(["Transmission distance (TD): must be greater than 0"]);
    expect(errorsOf({ transmissionDistanceMm: -1 })).toEqual(["Transmission distance (TD): must be greater than 0"]);
  });
  it("rejects 100.01 and text", () => {
    expect(errorsOf({ transmissionDistanceMm: 100.01 })).toEqual(["Transmission distance (TD): at most 100"]);
    expect(errorsOf({ transmissionDistanceMm: "thick" })).toHaveLength(1);
  });
  it("a small positive value below the step is still above 0 (the bound is exclusive, not 0.01)", () => {
    expect(parsed({ transmissionDistanceMm: 0.001 }).transmissionDistanceMm).toBe(0.001);
  });
});

describe("countryOfOrigin", () => {
  it("stores the upper-case code, also from lower-case input", () => {
    expect(parsed({ countryOfOrigin: "hu" }).countryOfOrigin).toBe("HU");
  });
  it("rejects a name and an unknown code", () => {
    expect(errorsOf({ countryOfOrigin: "Hungary" })).toEqual([
      "Country of origin: use a valid two-letter ISO 3166-1 country code (e.g. HU)",
    ]);
    expect(errorsOf({ countryOfOrigin: "XX" })).toHaveLength(1);
  });
});

describe("eans and eansRefill", () => {
  it("store the normalised list and keep a wrong check digit (warning only)", () => {
    expect(parsed({ eans: "4006381333932 5012345678900" }).eans).toBe("4006381333932,5012345678900");
    expect(parsed({ eansRefill: "96385074" }).eansRefill).toBe("96385074");
  });
  it("reject a bad shape, naming the right field", () => {
    expect(errorsOf({ eans: "12345" })).toEqual(["EAN codes: use codes of 8, 12, 13 or 14 digits, separated by commas or spaces"]);
    expect(errorsOf({ eansRefill: "12345" })).toEqual([
      "EAN codes (refill): use codes of 8, 12, 13 or 14 digits, separated by commas or spaces",
    ]);
  });
});

describe("tags", () => {
  it("store the normalised list", () => {
    expect(parsed({ tags: " Wall Shelf, boxed ,wall shelf" }).tags).toBe("boxed,wall shelf");
  });
  it("reject 21 tags and a 41 character tag with the limit in the message", () => {
    expect(errorsOf({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(",") })).toEqual(["Tags: at most 20 tags"]);
    expect(errorsOf({ tags: "x".repeat(41) })).toEqual(["Tags: a tag can be at most 40 characters"]);
  });
  it("accept the free-text size limit: 20 tags of 40 characters fit the 2000 character input guard", () => {
    const longest = Array.from({ length: 20 }, (_, i) => String(i).padStart(2, "0") + "y".repeat(38)).join(",");
    expect(longest.length).toBeLessThan(2000);
    expect(parsed({ tags: longest }).tags).toBe(longest);
  });
  it("reject an absurdly long raw input before parsing it", () => {
    expect(errorsOf({ tags: "a,".repeat(1500) })).toHaveLength(1);
  });
});

describe("the structured fields in the database round trip", () => {
  const FULL: ProfileValues = {
    colorHexes: "#ff0000,#00ff00",
    multiColorDirection: "coaxial",
    finishKind: "glossy",
    pattern: "marble",
    translucent: true,
    glow: false,
    transmissionDistanceMm: 2.5,
    countryOfOrigin: "de",
    eans: "4006381333931",
    eansRefill: "96385074",
    isRefill: true,
    tags: "B, a",
    finish: "silk-like",
    transparency: "opaque",
    effect: "shimmer",
  };

  it("createProfile stores the canonical values and leaves the free-text fields as typed", () => {
    const id = createProfile(profile(FULL));
    const row = getProfile(id)!;
    expect(row).toMatchObject({
      colorHexes: "#FF0000,#00FF00",
      multiColorDirection: "coaxial",
      finishKind: "glossy",
      pattern: "marble",
      translucent: true,
      glow: false,
      transmissionDistanceMm: 2.5,
      countryOfOrigin: "DE",
      eans: "4006381333931",
      eansRefill: "96385074",
      isRefill: true,
      tags: "a,b",
      finish: "silk-like",
      transparency: "opaque",
      effect: "shimmer",
    });
  });

  it("false and null stay different: glow=false is stored as 0, an unset marker as NULL", () => {
    const id = createProfile(profile({ glow: false }));
    const raw = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.id, id)).get()!;
    expect(raw.glow).toBe(false);
    expect(raw.translucent).toBeNull();
  });

  it("updateProfile changes a marker, clears another and names the changed fields in the audit trail", () => {
    const id = createProfile(profile(FULL));
    updateProfile(id, profile({ ...FULL, finishKind: "matte", tags: "", glow: null }));
    const row = getProfile(id)!;
    expect(row.finishKind).toBe("matte");
    expect(row.tags).toBeNull();
    expect(row.glow).toBeNull();
    const audit = getDb()
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, id))
      .all()
      .map((a) => a.summary ?? "");
    // the audit text is written in the stored language (Hungarian by default)
    const update = audit.find((s) => s.includes(MESSAGES.hu["field.finishKind"]));
    expect(update).toBeDefined();
    expect(update).toContain(MESSAGES.hu["field.tags"]);
    expect(update).toContain(MESSAGES.hu["field.glow"]);
    expect(update).not.toContain(MESSAGES.hu["field.pattern"]); // unchanged fields are not listed
  });

  it("a rejected value writes nothing: the profile keeps its previous values", () => {
    const id = createProfile(profile(FULL));
    expect(() => updateProfile(id, profile({ ...FULL, tags: "x".repeat(41) }))).toThrow();
    expect(getProfile(id)!.tags).toBe("a,b");
  });
});
