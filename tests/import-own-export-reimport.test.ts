import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { exportJson, exportProfilesCsv, importJsonExport, importProfilesCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The own full export read back in must add nothing: the profile count is unchanged and `skipped` equals the number of profiles.
// The profiles are shaped like the ones that doubled: no SKU and no raw material name. Every cell has its own brand and counts only
// the profiles of that brand, so the other cells of the file do not disturb it, but the whole export is read back each time.
let n = 0;
const brand = () => `ReimportBrand${++n}`;
const count = (b: string) =>
  getDb()
    .select()
    .from(schema.materialProfiles)
    .all()
    .filter((p) => p.brand === b).length;
const total = () => getDb().select().from(schema.materialProfiles).all().length;
const own = (b: string, k: number, over: Parameters<typeof profile>[0] = {}) =>
  createProfile(
    profile({
      brand: b,
      manufacturer: b,
      productName: `Own ${k}`,
      sku: null,
      materialNameRaw: null,
      materialFamily: "PLA",
      colorName: "Red",
      ...over,
    }),
  );
const readBackJson = () => importJsonExport(JSON.parse(JSON.stringify(exportJson())));

describe("the own full JSON export read back in", () => {
  it("eight profiles with no SKU and no raw material name: nothing is added, every profile is skipped", () => {
    const b = brand();
    for (let k = 1; k <= 8; k++) own(b, k);
    const before = total();
    const r = readBackJson();
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(before);
    expect(total()).toBe(before);
    expect(count(b)).toBe(8);
  });

  it("the four shapes of SKU and raw name side by side: nothing is added", () => {
    const b = brand();
    own(b, 1, { sku: "RB-1", materialNameRaw: "PLA" });
    own(b, 2, { sku: "RB-2", materialNameRaw: null });
    own(b, 3, { sku: null, materialNameRaw: "PLA" });
    own(b, 4, { sku: null, materialNameRaw: null });
    const before = total();
    const r = readBackJson();
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(before);
    expect(total()).toBe(before);
  });

  it("a PLA and a PETG profile of the same name, colour, diameter and weight, both without SKU and raw name: each skips only itself", () => {
    const b = brand();
    own(b, 1, { productName: "Twin", materialFamily: "PLA" });
    own(b, 2, { productName: "Twin", materialFamily: "PETG" });
    const before = total();
    const r = readBackJson();
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(before);
    expect(total()).toBe(before);
  });

  it("a PETG row of the same name as a stored PLA profile (neither has a SKU or a raw name) is a separate product: it is created", () => {
    const b = brand();
    own(b, 1, { productName: "Twin", materialFamily: "PLA" });
    const doc = JSON.parse(JSON.stringify(exportJson()));
    // only the profile of this cell is read back, so the profiles other cells left behind take no part
    doc.profiles = doc.profiles.filter((p: { fields: { brand: string } }) => p.fields.brand === b);
    for (const p of doc.profiles) p.fields.material_family = "PETG";
    const before = count(b);
    const r = importJsonExport(doc);
    expect(r.created).toBe(1);
    expect(count(b)).toBe(before + 1);
  });
});

describe("the own profile CSV read back in", () => {
  it("eight profiles with no SKU and no raw material name: nothing is added, every profile is skipped", () => {
    const b = brand();
    for (let k = 1; k <= 8; k++) own(b, k);
    const before = total();
    const r = importProfilesCsv(exportProfilesCsv());
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(before);
    expect(total()).toBe(before);
  });

  it("a PETG row of the same name as a stored PLA profile (neither has a SKU or a raw name) is a separate product: it is created", () => {
    const b = brand();
    own(b, 1, { productName: "CsvTwin", materialFamily: "PLA" });
    const csv = `manufacturer,brand,product_name,color_name,diameter_mm,net_weight_g,material_family\n${b},${b},CsvTwin,Red,1.75,1000,PETG\n`;
    const before = count(b);
    const r = importProfilesCsv(csv);
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(1);
    expect(r.skipped).toBe(0);
    expect(count(b)).toBe(before + 1);
  });
});
