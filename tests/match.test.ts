import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { matchProfile, type Identity } from "@/server/match";
import { profile } from "./helpers";

// Every test uses its own brand, so the profiles of other tests do not take part in the match.
let n = 0;
const brand = () => `Brand${++n}`;

function item(over: Partial<Identity>): Identity {
  return { brand: "", manufacturer: "", product_name: "", ...over };
}

describe("matchProfile: the same product, by SKU or by name and attributes", () => {
  it("says new when no profile of that manufacturer exists", () => {
    expect(matchProfile(item({ brand: "NoSuchMaker", manufacturer: "NoSuchMaker", product_name: "PLA" }), getDb())).toEqual({
      kind: "new",
    });
  });

  it("matches a profile with the same SKU and equal attributes", () => {
    const b = brand();
    const id = createProfile(
      profile({ brand: b, manufacturer: b, productName: "Basic", sku: "SKU-1", colorName: "Red", diameterMm: 1.75 }),
    );
    expect(
      matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic", sku: "SKU-1", color: "red", diameter_mm: 1.75 }), getDb()),
    ).toEqual({
      kind: "match",
      profileId: id,
    });
  });

  it("sends a same-SKU profile whose colour differs to review, with the attribute named", () => {
    const b = brand();
    const id = createProfile(
      profile({
        brand: b,
        manufacturer: b,
        productName: "Basic",
        sku: "SKU-2",
        colorName: "Red",
        netWeightG: null,
        materialNameRaw: null,
        materialFamily: "PLA",
        diameterMm: null,
      }),
    );
    const d = matchProfile(
      item({ brand: b, manufacturer: b, product_name: "Basic", sku: "SKU-2", color: "Blue", material: "PLA", net_weight_g: null }),
      getDb(),
    );
    expect(d.kind).toBe("review");
    if (d.kind === "review") expect(d.candidates.map((c) => c.profile_id)).toEqual([id]);
  });

  it("treats a same name with a different colour as another product (no SKU)", () => {
    const b = brand();
    createProfile(profile({ brand: b, manufacturer: b, productName: "Basic", colorName: "Red" }));
    expect(matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic", color: "Blue" }), getDb())).toEqual({ kind: "new" });
  });

  it("sends a same name whose colour is known on one side only to review, as not comparable", () => {
    const b = brand();
    createProfile(profile({ brand: b, manufacturer: b, productName: "Basic", colorName: "Red" }));
    const d = matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic" }), getDb());
    expect(d.kind).toBe("review");
  });

  it("matches a same name without an attribute on either side (both empty is not a difference)", () => {
    const b = brand();
    const id = createProfile(
      profile({
        brand: b,
        manufacturer: b,
        productName: "Basic",
        colorName: null,
        diameterMm: null,
        netWeightG: null,
        materialNameRaw: null,
        materialFamily: "PLA",
      }),
    );
    expect(matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic", material: "PLA", net_weight_g: null }), getDb())).toEqual({
      kind: "match",
      profileId: id,
    });
  });

  it("compares the material by family when the profile has no raw material name", () => {
    const b = brand();
    const id = createProfile(
      profile({
        brand: b,
        manufacturer: b,
        productName: "Basic",
        materialFamily: "PLA",
        materialNameRaw: null,
        colorName: null,
        diameterMm: null,
        netWeightG: null,
      }),
    );
    expect(matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic", material: "PLA", net_weight_g: null }), getDb())).toEqual({
      kind: "match",
      profileId: id,
    });
    expect(matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic", material: "PETG", net_weight_g: null }), getDb())).toEqual(
      { kind: "new" },
    );
  });

  it("reads a diameter within a hundredth as the same, and more than that as a different product", () => {
    const b = brand();
    const id = createProfile(
      profile({
        brand: b,
        manufacturer: b,
        productName: "Basic",
        colorName: null,
        diameterMm: 1.75,
        netWeightG: null,
        materialNameRaw: null,
        materialFamily: "PLA",
      }),
    );
    const same = { brand: b, manufacturer: b, product_name: "Basic", material: "PLA", net_weight_g: null };
    expect(matchProfile(item({ ...same, diameter_mm: 1.755 }), getDb())).toEqual({ kind: "match", profileId: id });
    expect(matchProfile(item({ ...same, diameter_mm: 2.85 }), getDb())).toEqual({ kind: "new" });
  });

  it("asks for a review when two profiles match the same product", () => {
    const b = brand();
    createProfile(profile({ brand: b, manufacturer: b, productName: "Basic", colorName: null, sku: null }));
    createProfile(profile({ brand: b, manufacturer: b, productName: "Basic", colorName: null, sku: null }));
    const d = matchProfile(item({ brand: b, manufacturer: b, product_name: "Basic" }), getDb());
    expect(d.kind).toBe("review");
    if (d.kind === "review") expect(d.candidates).toHaveLength(2);
  });
});
