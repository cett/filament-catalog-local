import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { matchProfile, type Identity } from "@/server/match";
import { storedT } from "@/server/settings";
import { profile } from "./helpers";

// the attribute name as the matcher writes it in the stored language of the database
const attrMaterial = () => storedT(getDb())("match.attr.material");

// The material attribute of the matcher, cell by cell, each cell named by its DIRECTION: what the stored profile has and what the
// incoming row has. No SKU anywhere (the SKU branch ignores the unknowns), the same name, colour, diameter and weight, so the
// material is the only attribute under test. Every cell has its own brand, so the profiles of the other cells do not take part.
let n = 0;
const brand = () => `MatDirBrand${++n}`;

const stored = (b: string, over: Parameters<typeof profile>[0]) =>
  createProfile(
    profile({ brand: b, manufacturer: b, productName: "Basic", sku: null, colorName: "Red", diameterMm: 1.75, netWeightG: 1000, ...over }),
  );

const incoming = (b: string, over: Partial<Identity> = {}): Identity => ({
  brand: b,
  manufacturer: b,
  product_name: "Basic",
  sku: null,
  color: "Red",
  diameter_mm: 1.75,
  net_weight_g: 1000,
  ...over,
});

describe("matchProfile, the material: stored without a raw name, incoming without a raw name", () => {
  it("the same family is a match (both empty is equal)", () => {
    const b = brand();
    const id = stored(b, { materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: null, material_family: "PLA" }), getDb())).toEqual({ kind: "match", profileId: id });
  });

  it("another family is a separate product, not a match and not a review", () => {
    const b = brand();
    stored(b, { materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: null, material_family: "PETG" }), getDb())).toEqual({ kind: "new" });
  });
});

describe("matchProfile, the material: stored without a raw name, incoming without a raw name, families that contain each other", () => {
  it("PLA+ stored and PLA incoming (and the other way round) are separate products: the family is compared whole", () => {
    const b = brand();
    stored(b, { materialNameRaw: null, materialFamily: "PLA+" });
    expect(matchProfile(incoming(b, { material: null, material_family: "PLA" }), getDb())).toEqual({ kind: "new" });
    const c = brand();
    stored(c, { materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(c, { material: null, material_family: "PLA+" }), getDb())).toEqual({ kind: "new" });
  });
});

describe("matchProfile, the material: stored with a raw name, incoming without a raw name", () => {
  it("the same family stays a review (the one genuinely unknown case), with the material named", () => {
    const b = brand();
    stored(b, { materialNameRaw: "PLA", materialFamily: "PLA" });
    const d = matchProfile(incoming(b, { material: null, material_family: "PLA" }), getDb());
    expect(d.kind).toBe("review");
    if (d.kind === "review") {
      expect(d.reason).toContain(attrMaterial());
      expect(d.candidates).toHaveLength(1);
    }
  });

  it("another family is a separate product", () => {
    const b = brand();
    stored(b, { materialNameRaw: "PLA", materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: null, material_family: "PETG" }), getDb())).toEqual({ kind: "new" });
  });
});

describe("matchProfile, the material: stored without a raw name, incoming with a raw name (unchanged)", () => {
  it("the family of the raw name equals the stored family: a match", () => {
    const b = brand();
    const id = stored(b, { materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: "PLA", material_family: "PLA" }), getDb())).toEqual({ kind: "match", profileId: id });
  });

  it("the family of the raw name differs from the stored family: a separate product", () => {
    const b = brand();
    stored(b, { materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: "PETG", material_family: "PETG" }), getDb())).toEqual({ kind: "new" });
  });
});

describe("matchProfile, the material: stored with a raw name, incoming with a raw name (unchanged)", () => {
  it("equal raw names match, different raw names are a separate product", () => {
    const b = brand();
    const id = stored(b, { materialNameRaw: "PLA Basic", materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: "PLA Basic", material_family: "PLA" }), getDb())).toEqual({ kind: "match", profileId: id });
    expect(matchProfile(incoming(b, { material: "PLA Silk", material_family: "PLA" }), getDb())).toEqual({ kind: "new" });
  });
});

describe("matchProfile, the material: a caller that gives no family gets the decision it got before", () => {
  it("stored without a raw name, incoming without a raw name and no family: still a review (unknown)", () => {
    const b = brand();
    stored(b, { materialNameRaw: null, materialFamily: "PLA" });
    const d = matchProfile(incoming(b, { material: null }), getDb());
    expect(d.kind).toBe("review");
  });

  it("stored with a raw name, incoming without a raw name and no family: still a review", () => {
    const b = brand();
    stored(b, { materialNameRaw: "PLA", materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { material: null }), getDb()).kind).toBe("review");
  });
});

describe("matchProfile, the material and a SKU: the same SKU, another family is a difference, not a match", () => {
  it("stored and incoming without a raw name, the same SKU, families PLA and PETG: a review that names the material", () => {
    const b = brand();
    stored(b, { sku: "MD-1", materialNameRaw: null, materialFamily: "PLA" });
    const d = matchProfile(incoming(b, { sku: "MD-1", material: null, material_family: "PETG" }), getDb());
    expect(d.kind).toBe("review");
    if (d.kind === "review") expect(d.reason).toContain(attrMaterial());
  });

  it("the same SKU, the same family, no raw name on either side: a match", () => {
    const b = brand();
    const id = stored(b, { sku: "MD-2", materialNameRaw: null, materialFamily: "PLA" });
    expect(matchProfile(incoming(b, { sku: "MD-2", material: null, material_family: "PLA" }), getDb())).toEqual({
      kind: "match",
      profileId: id,
    });
  });
});
