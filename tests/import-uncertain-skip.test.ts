import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { exportJson, importJsonExport, importProfilesCsv, importSummary } from "@/server/export";
import { matchProfile } from "@/server/match";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";

// One rule for both import branches: a row the matcher is unsure about (`review`) is skipped, counted in `skipped` AND in its own
// counter (`uncertain`: the count and the first three profile names). The uncertain input of every cell below is a stored profile
// WITH a raw material name and an incoming row WITHOUT one (same family): the one genuinely unknown case of the matcher.
let n = 0;
const brand = () => `UncertainBrand${++n}`;
const count = (b: string) =>
  getDb()
    .select()
    .from(schema.materialProfiles)
    .all()
    .filter((p) => p.brand === b).length;
const stored = (b: string, k: number | string, over: Parameters<typeof profile>[0] = {}) =>
  createProfile(
    profile({
      brand: b,
      manufacturer: b,
      productName: `Unc ${k}`,
      sku: null,
      materialNameRaw: "PLA",
      materialFamily: "PLA",
      colorName: "Red",
      ...over,
    }),
  );
type Row = { fields: Record<string, unknown> };
/** The own export of this cell's brand only; `edit` turns the rows into the input of the cell. */
const docOf = (b: string, edit: (p: Row, i: number) => void = () => {}) => {
  const doc = JSON.parse(JSON.stringify(exportJson()));
  doc.profiles = doc.profiles.filter((p: { fields: { brand: string } }) => p.fields.brand === b);
  doc.profiles.forEach(edit);
  return doc;
};
const noRaw = (p: Row) => {
  delete p.fields.material_name_raw;
};
const csvOf = (b: string, names: string[]) =>
  `manufacturer,brand,product_name,color_name,diameter_mm,net_weight_g,material_family\n${names.map((x) => `${b},${b},${x},Red,1.75,1000,PLA`).join("\n")}\n`;

describe("the review rule of the JSON import", () => {
  it("five uncertain rows: none is created, the count is five, the names are the first three in file order", () => {
    const b = brand();
    for (let k = 1; k <= 5; k++) stored(b, k);
    const r = importJsonExport(docOf(b, noRaw));
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(5);
    expect(r.uncertain).toEqual({ count: 5, names: ["Unc 1", "Unc 2", "Unc 3"] });
    expect(count(b)).toBe(5);
  });

  it("an exact match and an uncertain row side by side: skipped counts both, uncertain only the second", () => {
    const b = brand();
    stored(b, 1);
    stored(b, 2);
    const r = importJsonExport(docOf(b, (p, i) => i === 1 && noRaw(p)));
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(2);
    expect(r.uncertain).toEqual({ count: 1, names: ["Unc 2"] });
    expect(count(b)).toBe(2);
  });

  it("two identical stored profiles (the `multiple` case): the import of that identity creates nothing, every time", () => {
    const b = brand();
    stored(b, "Twin");
    stored(b, "Twin");
    const row = docOf(b).profiles[0];
    // the cell really is the `multiple` case: two candidates for the same identity
    const d = matchProfile(
      {
        brand: b,
        manufacturer: b,
        product_name: "Unc Twin",
        sku: null,
        material: "PLA",
        material_family: "PLA",
        color: "Red",
        diameter_mm: 1.75,
        net_weight_g: 1000,
      },
      getDb(),
    );
    expect(d.kind === "review" && d.candidates.length).toBe(2);
    // the identity twice in one file, and the same file twice: the order in the file and earlier runs change nothing
    const doc = { ...docOf(b), profiles: [row, { ...row, ref: row.ref + 1000 }] };
    for (let run = 0; run < 2; run++) {
      const r = importJsonExport(doc);
      expect(r.created).toBe(0);
      expect(r.uncertain?.count).toBe(2);
      expect(count(b)).toBe(2);
    }
  });

  it("without an uncertain row the report has no `uncertain` key at all", () => {
    const b = brand();
    stored(b, 1);
    const r = importJsonExport(docOf(b));
    expect(r.skipped).toBe(1);
    expect(Object.keys(r)).not.toContain("uncertain");
  });

  it("the spools and purchases of a skipped uncertain profile are not imported", () => {
    const b = brand();
    const id = stored(b, 1);
    addSpool(id, { status: "sealed", initialWeightG: 1000 } as Parameters<typeof addSpool>[1]);
    const doc = docOf(b, noRaw);
    expect(doc.spools.length).toBeGreaterThan(0);
    const before = getDb().select().from(schema.spools).all().length;
    const r = importJsonExport(doc);
    expect(r.uncertain?.count).toBe(1);
    expect(r.spools).toBe(0);
    expect(r.purchases).toBe(0);
    expect(getDb().select().from(schema.spools).all().length).toBe(before);
  });
});

describe("the review rule of the CSV import (the same rule as the JSON import)", () => {
  it("five uncertain rows: none is created, the count is five, the names are the first three in file order", () => {
    const b = brand();
    for (let k = 1; k <= 5; k++) stored(b, k);
    const r = importProfilesCsv(csvOf(b, ["Unc 1", "Unc 2", "Unc 3", "Unc 4", "Unc 5"]));
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.skipped).toBe(5);
    expect(r.uncertain).toEqual({ count: 5, names: ["Unc 1", "Unc 2", "Unc 3"] });
    expect(count(b)).toBe(5);
  });

  it("the same uncertain input gives the same report in the JSON and in the CSV branch", () => {
    const b = brand();
    stored(b, 1);
    stored(b, 2);
    const viaJson = importJsonExport(docOf(b, noRaw));
    const viaCsv = importProfilesCsv(csvOf(b, ["Unc 1", "Unc 2"]));
    expect({ created: viaCsv.created, skipped: viaCsv.skipped, uncertain: viaCsv.uncertain }).toEqual({
      created: viaJson.created,
      skipped: viaJson.skipped,
      uncertain: viaJson.uncertain,
    });
    expect(viaJson.uncertain?.count).toBe(2);
  });

  it("an exact match is skipped but not uncertain, and the report has no `uncertain` key", () => {
    const b = brand();
    stored(b, 1);
    // the stored profile has a raw name, the row carries it too: an exact match
    const csv = `manufacturer,brand,product_name,color_name,diameter_mm,net_weight_g,material_family,material_name_raw\n${b},${b},Unc 1,Red,1.75,1000,PLA,PLA\n`;
    const r = importProfilesCsv(csv);
    expect(r.skipped).toBe(1);
    expect(Object.keys(r)).not.toContain("uncertain");
  });
});

describe("the status line of an import: importSummary", () => {
  const en = tFor("en");
  const hu = tFor("hu");
  const base = { created: 1, purchases: 2, spools: 3, errors: [] as string[] };

  it("the uncertain ones are never called matching: matching is skipped minus uncertain (EN)", () => {
    const msg = importSummary({ ...base, skipped: 4, uncertain: { count: 3, names: ["A", "B", "C"] } }, en);
    expect(msg).toBe(
      "1 new profiles, 2 purchases, 3 spools; 1 matching skipped. 3 uncertain skipped (not sure whether a stored profile is the same): A | B | C",
    );
  });

  it("the same line in Hungarian", () => {
    const msg = importSummary({ ...base, skipped: 4, uncertain: { count: 3, names: ["A", "B", "C"] } }, hu);
    expect(msg).toBe(
      "1 új profil, 2 vásárlás, 3 tekercs; 1 egyező kihagyva. 3 bizonytalan kihagyva (nem biztos, hogy egy tárolt profillal azonos): A | B | C",
    );
  });

  it("only uncertain rows: zero matching, the count and the names", () => {
    const msg = importSummary(
      { ...base, created: 0, purchases: 0, spools: 0, skipped: 8, uncertain: { count: 8, names: ["X", "Y", "Z"] } },
      en,
    );
    expect(msg).toContain("0 matching skipped. 8 uncertain skipped");
    expect(msg.endsWith(": X | Y | Z")).toBe(true);
  });

  it("without uncertain rows the line is the old one and has no uncertain sentence", () => {
    expect(importSummary({ ...base, skipped: 2 }, en)).toBe("1 new profiles, 2 purchases, 3 spools; 2 matching skipped");
    expect(importSummary({ ...base, skipped: 2 }, hu)).not.toContain("bizonytalan");
  });

  it("errors and uncertain rows together: the error part first, the uncertain sentence after it", () => {
    const msg = importSummary({ ...base, skipped: 1, errors: ["e1"], uncertain: { count: 1, names: ["A"] } }, en);
    expect(msg.startsWith("1 new profiles, 2 purchases, 3 spools; 0 matching skipped")).toBe(true);
    expect(msg).toContain("1 errors: e1. 1 uncertain skipped (not sure whether a stored profile is the same): A");
  });
});
