import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { FIELDS } from "@/lib/fields";
import { listProfileSuggestions, SUGGESTION_LIMIT } from "@/server/profile-suggestions";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The values the filament form offers: what the user's own profiles hold, per flagged text field. Each test starts with an
// empty profile table, so the expected orders are exact.

let seq = 0;

/** One profile with the given brand (and optional demo flag); the other values come from the test profile. */
function withBrand(brand: string | undefined, isDemo = false): void {
  seq += 1;
  createProfile(profile({ brand, sku: `sug-${seq}` }), {}, { isDemo });
}

beforeEach(() => {
  getDb().delete(schema.materialProfiles).run();
});

describe("listProfileSuggestions: the values of the user's own profiles", () => {
  it("answers one list for each flagged field and only for those", () => {
    const out = listProfileSuggestions();
    const flagged = FIELDS.filter((f) => f.suggest).map((f) => f.key);
    expect(flagged).toHaveLength(14);
    expect(Object.keys(out).sort()).toEqual([...flagged].sort());
    expect(out.productName).toBeUndefined();
    expect(out.sku).toBeUndefined();
  });

  it("a field nobody uses has an empty list, not a missing one", () => {
    expect(listProfileSuggestions().adhesive).toEqual([]);
  });

  it("values that differ only in case or at the ends are one suggestion, in the spelling used most", () => {
    withBrand("Prusa");
    withBrand("Prusa");
    withBrand("prusa ");
    withBrand("PRUSA");
    expect(listProfileSuggestions().brand).toEqual(["Prusa"]);
  });

  it("a tie between spellings goes to the alphabetically first one", () => {
    withBrand("beta");
    withBrand("Beta");
    expect(listProfileSuggestions().brand).toEqual(["Beta"]);
  });

  it("the most used value comes first, then the others alphabetically", () => {
    for (const b of ["Zeta", "Zeta", "Zeta"]) withBrand(b);
    for (const b of ["Beta", "Beta", "Alpha", "Alpha"]) withBrand(b);
    withBrand("Gamma");
    expect(listProfileSuggestions().brand).toEqual(["Zeta", "Alpha", "Beta", "Gamma"]);
  });

  it("the demo profiles are left out", () => {
    withBrand("Real Brand");
    withBrand("Demo Only", true);
    expect(listProfileSuggestions().brand).toEqual(["Real Brand"]);
  });

  it("an empty, a blank or a missing value is left out", () => {
    withBrand("Kept");
    withBrand("");
    withBrand("   ");
    withBrand(undefined);
    expect(listProfileSuggestions().brand).toEqual(["Kept"]);
  });

  it("at most 100 values per field: the 100 most used", () => {
    // five values used twice, then 105 values used once: the five come first, then the first 95 of the singles
    for (let i = 1; i <= 5; i++) {
      withBrand(`double-${i}`);
      withBrand(`double-${i}`);
    }
    for (let i = 1; i <= 105; i++) withBrand(`single-${String(i).padStart(3, "0")}`);
    const got = listProfileSuggestions().brand;
    expect(SUGGESTION_LIMIT).toBe(100);
    expect(got).toHaveLength(100);
    expect(got.slice(0, 5)).toEqual(["double-1", "double-2", "double-3", "double-4", "double-5"]);
    expect(got).toContain("single-095");
    expect(got).not.toContain("single-096");
  });

  it("a value with quotes, angle brackets and an ampersand comes back unchanged", () => {
    const odd = 'Say "hi" <b>&amp;</b>';
    withBrand(odd);
    expect(listProfileSuggestions().brand).toEqual([odd]);
  });
});
