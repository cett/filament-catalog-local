import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { EXPORT_VERSION, exportJson, exportProfilesCsv, importJsonExport, importProfilesCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The twelve structured fields (appearance, codes, tags) must travel through both export formats: JSON and CSV. The tests pin
// the three directions that matter for a migration: the new export read by the new app (every value survives), an OLD export
// without the new keys read by the new app (the fields stay empty, nothing breaks) and a newer export with keys this version
// does not know (skipped silently, the file is still read). The EXPORT_VERSION stays 1: the format only grew optional keys.

const SNAKE_KEYS = [
  "color_hexes",
  "multi_color_direction",
  "finish_kind",
  "pattern",
  "translucent",
  "glow",
  "transmission_distance_mm",
  "country_of_origin",
  "eans",
  "eans_refill",
  "is_refill",
  "tags",
] as const;

// The values as the app stores them: hex upper-case, country upper-case, tags lower-cased, sorted and de-duplicated.
const CANONICAL: Record<(typeof SNAKE_KEYS)[number], string | number | boolean> = {
  color_hexes: "#FF0000,#00FF00",
  multi_color_direction: "coaxial",
  finish_kind: "matte",
  pattern: "marble",
  translucent: true,
  glow: false,
  transmission_distance_mm: 1.5,
  country_of_origin: "HU",
  eans: "4006381333931",
  eans_refill: "5901234123457",
  is_refill: true,
  tags: "fast,silk",
};

let n = 0;
const brand = () => `StructBrand${++n}`;
const rowsOf = (b: string) =>
  getDb()
    .select()
    .from(schema.materialProfiles)
    .all()
    .filter((p) => p.brand === b);

/** A profile carrying all twelve fields, typed the way a person would type them (un-normalised on purpose). */
const rich = (b: string, name: string, sku: string) =>
  createProfile(
    profile({
      brand: b,
      manufacturer: b,
      productName: name,
      sku,
      materialNameRaw: null,
      colorHexes: "#ff0000, #00ff00",
      multiColorDirection: "coaxial",
      finishKind: "matte",
      pattern: "marble",
      translucent: true,
      glow: false,
      transmissionDistanceMm: 1.5,
      countryOfOrigin: "hu",
      eans: "4006381333931",
      eansRefill: "5901234123457",
      isRefill: true,
      tags: "Silk, silk, fast",
    }),
  );

type ExportedProfile = { fields: Record<string, unknown> };
const exportedOf = (b: string) => {
  const doc = JSON.parse(JSON.stringify(exportJson())) as { version: number; profiles: ExportedProfile[] };
  return { doc, mine: doc.profiles.filter((p) => p.fields.brand === b) };
};
/** Reads only the profiles of this cell back, as new products: a new SKU and name so nothing matches an existing profile. */
const asCopy = (b: string, suffix: string) => {
  const { doc, mine } = exportedOf(b);
  doc.profiles = mine;
  for (const p of mine)
    Object.assign(p.fields, { sku: `${String(p.fields.sku)}-${suffix}`, product_name: `${String(p.fields.product_name)} ${suffix}` });
  return doc;
};
const stored = (row: object) => row as Record<string, unknown>;

describe("JSON export: the twelve structured fields in the file", () => {
  it("carries every field under its snake_case key with the stored value, and the format version is unchanged", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const { doc, mine } = exportedOf(b);
    expect(EXPORT_VERSION).toBe(1);
    expect(doc.version).toBe(1);
    expect(mine).toHaveLength(1);
    for (const k of SNAKE_KEYS) expect(mine[0].fields[k], k).toEqual(CANONICAL[k]);
  });

  it("an empty profile still lists every new key, as null (a stable column set for the reader)", () => {
    const b = brand();
    createProfile(profile({ brand: b, manufacturer: b, productName: "Bare", sku: "BARE-1", materialNameRaw: null }));
    const { mine } = exportedOf(b);
    for (const k of SNAKE_KEYS) {
      expect(Object.keys(mine[0].fields), k).toContain(k);
      expect(mine[0].fields[k], k).toBeNull();
    }
  });
});

describe("JSON round trip: the new export read by the new app", () => {
  it("a copy of the profile comes back with all twelve values, tri-state false kept apart from empty", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const report = importJsonExport(asCopy(b, "copy"));
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const copy = rowsOf(b).find((p) => p.productName === "Rich one copy");
    expect(copy).toBeDefined();
    const c = stored(copy as object);
    expect(c.colorHexes).toBe("#FF0000,#00FF00");
    expect(c.multiColorDirection).toBe("coaxial");
    expect(c.finishKind).toBe("matte");
    expect(c.pattern).toBe("marble");
    expect(c.translucent).toBe(true);
    expect(c.glow).toBe(false); // false is a value, not "unknown"
    expect(c.transmissionDistanceMm).toBe(1.5);
    expect(c.countryOfOrigin).toBe("HU");
    expect(c.eans).toBe("4006381333931");
    expect(c.eansRefill).toBe("5901234123457");
    expect(c.isRefill).toBe(true);
    expect(c.tags).toBe("fast,silk");
  });

  it("reading the own export straight back adds nothing (the structured values do not break the duplicate match)", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const before = rowsOf(b).length;
    const report = importJsonExport(JSON.parse(JSON.stringify(exportJson())));
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(0);
    expect(rowsOf(b)).toHaveLength(before);
  });

  it("values typed loosely in the file are normalised on import: hex and country upper-case, tags lower-cased, sorted and de-duplicated", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const doc = asCopy(b, "loose");
    Object.assign(doc.profiles[0].fields, { color_hexes: "#aabbcc, #ddeeff", country_of_origin: "de", tags: " Zeta, alpha ,Zeta" });
    expect(importJsonExport(doc).errors).toEqual([]);
    const c = stored(rowsOf(b).find((p) => p.productName === "Rich one loose") as object);
    expect(c.colorHexes).toBe("#AABBCC,#DDEEFF");
    expect(c.countryOfOrigin).toBe("DE");
    expect(c.tags).toBe("alpha,zeta"); // lower-cased, sorted, the duplicate dropped
  });
});

describe("JSON import of an OLD export (written before the new fields existed)", () => {
  it("the file has none of the twelve keys: the profile is created and every new field stays empty", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const doc = asCopy(b, "old");
    for (const k of SNAKE_KEYS) delete doc.profiles[0].fields[k];
    const report = importJsonExport(doc);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const c = stored(rowsOf(b).find((p) => p.productName === "Rich one old") as object);
    for (const k of [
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
    ])
      expect(c[k], k).toBeNull();
  });
});

describe("JSON import of a NEWER export (keys this version does not know)", () => {
  it("an unknown key is skipped silently; the known new fields of the same profile are still read", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const doc = asCopy(b, "future");
    Object.assign(doc.profiles[0].fields, { shiny_future_field: "x", another_one: 3 });
    const report = importJsonExport(doc);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const c = stored(rowsOf(b).find((p) => p.productName === "Rich one future") as object);
    expect(c.tags).toBe("fast,silk");
    expect(c.countryOfOrigin).toBe("HU");
    expect("shinyFutureField" in c).toBe(false);
  });
});

describe("JSON import: a bad value in a new field is a report line, not a crash", () => {
  it.each([
    ["country_of_origin", "ZZ"],
    ["country_of_origin", "Hungary"],
    ["color_hexes", "blue,red"],
    ["color_hexes", "#112233"],
    ["finish_kind", "shiny"],
    ["pattern", "stripes"],
    ["multi_color_direction", "diagonal"],
    ["transmission_distance_mm", 0],
    ["transmission_distance_mm", 500],
    ["eans", "12345"],
    ["tags", "x".repeat(41)],
  ])("%s = %j: the profile is rejected with one error line and a good profile in the same file is still created", (key, bad) => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    rich(b, "Rich two", "RICH-2");
    const doc = asCopy(b, "bad");
    Object.assign(doc.profiles.find((p) => p.fields.product_name === "Rich one bad")!.fields, { [key]: bad });
    const report = importJsonExport(doc);
    expect(report.errors).toHaveLength(1);
    expect(report.created).toBe(1);
    const names = rowsOf(b).map((p) => p.productName);
    expect(names).toContain("Rich two bad");
    expect(names).not.toContain("Rich one bad");
  });
});

/** The CSV of this cell only: the header line plus the rows of this brand, with the names and SKUs made new. */
const csvCopy = (b: string, suffix: string) => {
  const lines = exportProfilesCsv().replace(/^﻿/, "").split("\n");
  const keep = lines.filter((l, i) => i === 0 || l.includes(`,${b},`));
  return keep
    .map((l, i) => (i === 0 ? l : l.replace(/,(RICH-\d),/, `,$1-${suffix},`).replace(/,(Rich \w+),/, `,$1 ${suffix},`)))
    .join("\n");
};

describe("CSV round trip", () => {
  it("the export carries the twelve columns after sds_url, and a copy read back keeps every value", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const csv = csvCopy(b, "csv");
    const header = csv.split("\n")[0].split(",");
    // the new columns follow sds_url in FIELDS order, so the columns of the older fields did not move
    expect(header.slice(header.indexOf("sds_url") + 1, header.indexOf("sds_url") + 13).map((h) => h.replace(/\s*\[.*\]\s*$/, ""))).toEqual([
      ...SNAKE_KEYS,
    ]);
    const report = importProfilesCsv(csv);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const c = stored(rowsOf(b).find((p) => p.productName === "Rich one csv") as object);
    expect(c.colorHexes).toBe("#FF0000,#00FF00");
    expect(c.multiColorDirection).toBe("coaxial");
    expect(c.finishKind).toBe("matte");
    expect(c.pattern).toBe("marble");
    expect(c.translucent).toBe(true);
    expect(c.glow).toBe(false);
    expect(c.transmissionDistanceMm).toBe(1.5);
    expect(c.countryOfOrigin).toBe("HU");
    expect(c.eans).toBe("4006381333931");
    expect(c.eansRefill).toBe("5901234123457");
    expect(c.isRefill).toBe(true);
    expect(c.tags).toBe("fast,silk");
  });

  it("reading the own CSV straight back adds nothing", () => {
    const b = brand();
    rich(b, "Rich one", "RICH-1");
    const before = rowsOf(b).length;
    const report = importProfilesCsv(exportProfilesCsv());
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(0);
    expect(rowsOf(b)).toHaveLength(before);
  });
});

describe("CSV import: old files, unknown columns and bad cells", () => {
  const head = "manufacturer,brand,product_name,color_name,diameter_mm,net_weight_g,material_family";

  it("an old CSV without the new columns creates the profile with every new field empty", () => {
    const b = brand();
    const report = importProfilesCsv(`${head}\n${b},${b},Old csv,Red,1.75,1000,PLA\n`);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const c = stored(rowsOf(b)[0]);
    expect(c.tags).toBeNull();
    expect(c.countryOfOrigin).toBeNull();
    expect(c.glow).toBeNull();
    expect(c.colorHexes).toBeNull();
  });

  it("an unknown column is ignored while the known new column of the same file is read", () => {
    const b = brand();
    const report = importProfilesCsv(`${head},tags,future_column\n${b},${b},Future csv,Red,1.75,1000,PLA,"b, a",zzz\n`);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    expect(stored(rowsOf(b)[0]).tags).toBe("a,b");
  });

  it("an empty cell is empty (null), not an empty string, for every new column type", () => {
    const b = brand();
    const cols = SNAKE_KEYS.join(",");
    const report = importProfilesCsv(`${head},${cols}\n${b},${b},Empty csv,Red,1.75,1000,PLA,${",".repeat(SNAKE_KEYS.length - 1)}\n`);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    const c = stored(rowsOf(b)[0]);
    expect(c.colorHexes).toBeNull();
    expect(c.tags).toBeNull();
    expect(c.eans).toBeNull();
    expect(c.translucent).toBeNull();
    expect(c.transmissionDistanceMm).toBeNull();
  });

  it("a bad cell is one error line naming the row; the good rows around it are still created", () => {
    const b = brand();
    const report = importProfilesCsv(
      `${head},country_of_origin\n${b},${b},Good a,Red,1.75,1000,PLA,HU\n${b},${b},Bad b,Red,1.75,1000,PLA,ZZ\n${b},${b},Good c,Red,1.75,1000,PLA,de\n`,
    );
    expect(report.created).toBe(2);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toContain("3"); // the sheet row of the bad line (header is row 1)
    const names = rowsOf(b).map((p) => p.productName);
    expect(names).toEqual(expect.arrayContaining(["Good a", "Good c"]));
    expect(names).not.toContain("Bad b");
    expect(stored(rowsOf(b).find((p) => p.productName === "Good c") as object).countryOfOrigin).toBe("DE");
  });

  it("a formula-looking cell is not executed or kept: the leading apostrophe an export adds is removed, the value is judged as text", () => {
    const b = brand();
    const report = importProfilesCsv(`${head},tags\n${b},${b},Formula csv,Red,1.75,1000,PLA,'=cmd\n`);
    expect(report.errors).toEqual([]);
    expect(stored(rowsOf(b)[0]).tags).toBe("=cmd");
  });
});
