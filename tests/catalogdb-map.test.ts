// The mapper (src/server/catalogdb/map.ts): a catalogue entry as the pre-fill of a profile. Pure, no network. Cells: one per row of
// the mapping table, the borders of every limit, the real 235-entry sample and the synthetic edge set, and the compatibility with
// the profile validation and with matchProfile.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { FIELD_BY_KEY, MATERIAL_FAMILIES, type ProfileFieldKey } from "@/lib/fields";
import { DENSITY_MAX, SOURCE_TYPE, SOURCE_URL, SPOOL_MATERIAL, mapEntry } from "@/server/catalogdb/map";
import { validateCatalog, type CatalogEntry } from "@/server/catalogdb/validate";
import { matchProfile, type Identity } from "@/server/match";
import { createProfile, profileInputSchema, specInputSchema } from "@/server/profiles";

const fixture = (name: string): Record<string, unknown>[] =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8"));
const REAL_RAW = fixture("spoolmandb-filaments.sample.json");
const EDGE_RAW = fixture("spoolmandb-filaments.edge-synthetic.json");

function valid(rows: unknown[]): CatalogEntry[] {
  const r = validateCatalog(rows);
  if (!r.ok) throw new Error(`fixture refused: ${r.reason}`);
  return r.entries;
}
const REAL = valid(REAL_RAW);
const EDGE = valid(EDGE_RAW);

/** One validated entry from a few raw keys, through the real validator so the entry has the real shape (padded so the file is valid). */
function entry(over: Record<string, unknown> = {}): CatalogEntry {
  const base = { id: "maker_pla_red_1000_175_p", manufacturer: "Maker", name: "Red", material: "PLA" };
  const row = { ...base, ...over };
  const got = valid([row, { id: "pad-1" }, { id: "pad-2" }]);
  // an entry the validator refused would leave a padding entry in its place and the cell would test the wrong thing
  if (got[0].id !== row.id) throw new Error(`the test entry ${String(row.id)} was refused by the validator`);
  return got[0];
}
const map = (over: Record<string, unknown> = {}, fetchedAt: number | null = null) => mapEntry(entry(over), fetchedAt);
const vals = (over: Record<string, unknown> = {}) => map(over).values;

describe("identity: manufacturer, product name, material", () => {
  it("manufacturer and name are taken, trimmed", () => {
    expect(vals({ manufacturer: "  Prusa  ", name: "  padded  " })).toMatchObject({ manufacturer: "Prusa", productName: "padded" });
  });
  it.each([null, "", "   ", "   "])("a manufacturer or name of %j is left empty, not an empty string", (v) => {
    const r = map({ manufacturer: v, name: v });
    expect(r.values).not.toHaveProperty("manufacturer");
    expect(r.values).not.toHaveProperty("productName");
    expect(r.omitted).toEqual([]);
  });
  it("the colour name stays empty even when the product name ends in a colour", () => {
    const v = vals({ name: "PolyLite Black" });
    expect(v.productName).toBe("PolyLite Black");
    expect(v).not.toHaveProperty("colorName");
  });
  it("a name that looks like markup is carried as the plain text it is (the form escapes it)", () => {
    expect(vals({ name: "<script>alert(1)</script>" }).productName).toBe("<script>alert(1)</script>");
  });
  it.each([
    ["PLA", "PLA"],
    ["PLA+", "PLA+"],
    ["PETG", "PETG"],
    ["  ABS  ", "ABS"],
    ["PA-CF", "Kompozit"],
    ["Unobtainium-X", "Egyéb"],
  ])("the material %j is kept as written (trimmed) and sorted into the family %j", (material, family) => {
    const v = vals({ material });
    expect(v.materialNameRaw).toBe(material.trim());
    expect(v.materialFamily).toBe(family);
  });
  it.each([null, "", "  "])("no material (%j): the family is Egyéb (required on a profile) and the raw name is left empty", (material) => {
    const v = vals({ material });
    expect(v.materialFamily).toBe("Egyéb");
    expect(v).not.toHaveProperty("materialNameRaw");
  });
  it("the family is always one of the app's families", () => {
    for (const e of [...REAL, ...EDGE]) expect(MATERIAL_FAMILIES as readonly string[]).toContain(mapEntry(e).values.materialFamily);
  });
});

describe("colour", () => {
  it.each([
    ["aabbcc", "#AABBCC"],
    ["AABBCC", "#AABBCC"],
    ["01aBcD", "#01ABCD"],
  ])("the 6 digit hex %j becomes %j", (hex, want) => {
    expect(vals({ color_hex: hex }).colorHex).toBe(want);
  });
  it("an 8 digit hex is left out and counted as left out (two byte orders occur, they cannot be told apart)", () => {
    const r = map({ color_hex: "00ffffff" });
    expect(r.values).not.toHaveProperty("colorHex");
    expect(r.omitted).toEqual(["color_hex"]);
    expect(map({ color_hex: "DFDFD3DD" }).omitted).toEqual(["color_hex"]);
  });
  it("no hex: nothing is filled in and nothing is counted as left out", () => {
    const r = map({ color_hex: null });
    expect(r.values).not.toHaveProperty("colorHex");
    expect(r.values).not.toHaveProperty("colorHexes");
    expect(r.omitted).toEqual([]);
  });
  it("a colour list becomes the canonical list, and the first colour is the single colour", () => {
    const v = vals({ color_hex: null, color_hexes: ["ff0000", "00ff00", "0000FF"] });
    expect(v.colorHexes).toBe("#FF0000,#00FF00,#0000FF");
    expect(v.colorHex).toBe("#FF0000");
  });
  it("the list holds from 2 to 7 colours (the catalogue maximum)", () => {
    const two = vals({ color_hex: null, color_hexes: ["111111", "222222"] });
    expect(two.colorHexes).toBe("#111111,#222222");
    const seven = vals({ color_hex: null, color_hexes: ["111111", "222222", "333333", "444444", "555555", "666666", "777777"] });
    expect(String(seven.colorHexes).split(",")).toHaveLength(7);
  });
  it("a list wins over a single hex (the first of the list is the single one)", () => {
    const v = vals({ color_hex: "abcdef", color_hexes: ["112233", "445566"] });
    expect(v.colorHex).toBe("#112233");
  });
  it("a list with an 8 digit colour is left out whole, and counted once; the first colour still counts when it has 6 digits", () => {
    const r = map({ color_hex: null, color_hexes: ["112233", "44556677"] });
    expect(r.values).not.toHaveProperty("colorHexes");
    expect(r.values.colorHex).toBe("#112233");
    expect(r.omitted).toEqual(["color_hexes"]);
    const first = map({ color_hex: null, color_hexes: ["11223344", "445566"] });
    expect(first.values).not.toHaveProperty("colorHexes");
    expect(first.values).not.toHaveProperty("colorHex");
    expect(first.omitted).toEqual(["color_hexes"]);
  });
  it.each([
    ["coaxial", "coaxial"],
    ["longitudinal", "longitudinal"],
    [null, undefined],
    ["diagonal", undefined],
  ])("multi_color_direction %j is %j", (raw, want) => {
    expect(vals({ multi_color_direction: raw }).multiColorDirection).toBe(want);
  });
  it.each([
    ["finish", "matte", "finishKind"],
    ["finish", "glossy", "finishKind"],
    ["pattern", "marble", "pattern"],
    ["pattern", "sparkle", "pattern"],
  ] as const)("%s %j is carried to %s", (key, raw, field) => {
    expect(vals({ [key]: raw })[field]).toBe(raw);
  });
  it.each([
    ["finish", "satin"],
    ["finish", null],
    ["pattern", "stripes"],
    ["pattern", null],
  ])("%s %j is not carried", (key, raw) => {
    const v = vals({ [key]: raw });
    expect(v).not.toHaveProperty("finishKind");
    expect(v).not.toHaveProperty("pattern");
  });
  it("the free text finish field is never touched", () => {
    expect(vals({ finish: "matte" })).not.toHaveProperty("finish");
  });
});

describe("translucent and glow: only ever yes", () => {
  it("true is yes", () => {
    expect(vals({ translucent: true, glow: true })).toMatchObject({ translucent: true, glow: true });
  });
  it("false is NOT carried as no: the file says false for every entry that says nothing", () => {
    const v = vals({ translucent: false, glow: false });
    expect(v).not.toHaveProperty("translucent");
    expect(v).not.toHaveProperty("glow");
  });
  it("null is not carried", () => {
    const v = vals({ translucent: null, glow: null });
    expect(v).not.toHaveProperty("translucent");
    expect(v).not.toHaveProperty("glow");
  });
  it("no mapped value anywhere (real and synthetic entries) is `false`", () => {
    for (const e of [...REAL, ...EDGE]) expect(Object.values(mapEntry(e).values)).not.toContain(false);
  });
});

describe("numbers: every border of the limit comes from the field definition", () => {
  const cases: [string, ProfileFieldKey, string, number][] = [
    ["diameter", "diameterMm", "diameter", 1.75],
    ["weight", "netWeightG", "weight", 1000],
    ["spool_weight", "spoolEmptyWeightG", "spool_weight", 230],
    ["transmission_distance", "transmissionDistanceMm", "transmission_distance", 5],
  ];
  it.each(cases)("%s: the typical value is carried", (key, field, _k, typical) => {
    const r = map({ [key]: typical });
    expect(r.values[field]).toBe(typical);
    expect(r.omitted).toEqual([]);
  });

  it.each([
    ["diameter", "diameterMm", [1, 1.75, 2.85, 3.5], [0, 0.99, 3.51, 9, -1.75]],
    ["weight", "netWeightG", [1, 1000, 20000], [0, 0.5, 20001, 99999, -1]],
    ["spool_weight", "spoolEmptyWeightG", [0, 200, 5000], [-5, -0.1, 5001, 99999]],
    ["transmission_distance", "transmissionDistanceMm", [0.01, 5, 100], [0, -1, 100.01]],
  ] as const)("%s: the borders and what is just outside", (key, field, inside, outside) => {
    for (const n of inside) expect(map({ [key]: n }).values[field], `${key}=${n}`).toBe(n);
    for (const n of outside) {
      const r = map({ [key]: n });
      expect(r.values, `${key}=${n}`).not.toHaveProperty(field);
      expect(r.omitted).toEqual([key]);
    }
  });

  it("the limits used are the ones of FIELDS (so a change there moves the mapper with it)", () => {
    expect(FIELD_BY_KEY.diameterMm).toMatchObject({ min: 1, max: 3.5 });
    expect(FIELD_BY_KEY.netWeightG).toMatchObject({ min: 1, max: 20000 });
    expect(FIELD_BY_KEY.spoolEmptyWeightG).toMatchObject({ min: 0, max: 5000 });
    expect(FIELD_BY_KEY.transmissionDistanceMm).toMatchObject({ min: 0, exclusiveMin: true, max: 100 });
  });

  it("a spool weight of 0 (a refill without a spool) is carried", () => {
    expect(vals({ spool_weight: 0 }).spoolEmptyWeightG).toBe(0);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("a non-finite number (%s) is left out, not carried", (n) => {
    const r = mapEntry({ ...entry(), diameter: n });
    expect(r.values).not.toHaveProperty("diameterMm");
    expect(r.omitted).toEqual(["diameter"]);
  });

  it("a missing number is not 'left out' (nothing was there)", () => {
    expect(map({ diameter: null, weight: null, spool_weight: null }).omitted).toEqual([]);
  });
});

describe("the spool", () => {
  it("plastic and cardboard become the words the app uses", () => {
    expect(vals({ spool_type: "plastic" }).spoolMaterial).toBe("Műanyag");
    expect(vals({ spool_type: "cardboard" }).spoolMaterial).toBe("Karton");
    expect(SPOOL_MATERIAL).toEqual({ plastic: "Műanyag", cardboard: "Karton" });
  });
  it("no type, or a type the catalogue does not know, leaves it empty", () => {
    expect(vals({ spool_type: null })).not.toHaveProperty("spoolMaterial");
    expect(vals({ spool_type: "metal" })).not.toHaveProperty("spoolMaterial");
  });
});

describe("temperatures: from a range only, as a pair", () => {
  it("a range fills both ends, nozzle and bed", () => {
    expect(vals({ extruder_temp_range: [190, 220], bed_temp_range: [50, 60] })).toMatchObject({
      nozzleTempMinC: 190,
      nozzleTempMaxC: 220,
      bedTempMinC: 50,
      bedTempMaxC: 60,
    });
  });
  it("a single value is NOT taken", () => {
    const r = map({ extruder_temp: 210, bed_temp: 60 });
    for (const k of ["nozzleTempMinC", "nozzleTempMaxC", "bedTempMinC", "bedTempMaxC"]) expect(r.values).not.toHaveProperty(k);
    expect(r.omitted).toEqual([]);
  });
  it("when both a single value and a range are given, only the range counts", () => {
    const v = vals({ extruder_temp: 999, extruder_temp_range: [200, 230], bed_temp: 1, bed_temp_range: [55, 65] });
    expect(v).toMatchObject({ nozzleTempMinC: 200, nozzleTempMaxC: 230, bedTempMinC: 55, bedTempMaxC: 65 });
  });
  it("min equal to max is a range (the catalogue has bed ranges of one value)", () => {
    expect(vals({ bed_temp_range: [60, 60] })).toMatchObject({ bedTempMinC: 60, bedTempMaxC: 60 });
    expect(vals({ bed_temp_range: [0, 0] })).toMatchObject({ bedTempMinC: 0, bedTempMaxC: 0 });
  });
  it.each([
    ["nozzle", "extruder_temp_range", "nozzleTempMinC", "nozzleTempMaxC", [0, 500], [-1, 200], [200, 501], [100, 900]],
    ["bed", "bed_temp_range", "bedTempMinC", "bedTempMaxC", [0, 200], [-1, 60], [60, 201], [0, 300]],
  ] as const)(
    "%s: the limits (inclusive) and a range that has an end outside them is left out WHOLE",
    (_n, key, lo, hi, inside, below, above, wide) => {
      const ok = map({ [key]: inside });
      expect(ok.values).toMatchObject({ [lo]: inside[0], [hi]: inside[1] });
      for (const bad of [below, above, wide]) {
        const r = map({ [key]: bad });
        expect(r.values, JSON.stringify(bad)).not.toHaveProperty(lo);
        expect(r.values, JSON.stringify(bad)).not.toHaveProperty(hi);
        expect(r.omitted).toEqual([key]);
      }
    },
  );
  it("a reversed range is left out whole", () => {
    const r = map({ extruder_temp_range: [250, 200] });
    expect(r.values).not.toHaveProperty("nozzleTempMinC");
    expect(r.values).not.toHaveProperty("nozzleTempMaxC");
    expect(r.omitted).toEqual(["extruder_temp_range"]);
  });
  it("a bad nozzle range does not take the good bed range with it (and the other way round)", () => {
    expect(vals({ extruder_temp_range: [100, 900], bed_temp_range: [50, 60] })).toMatchObject({ bedTempMinC: 50, bedTempMaxC: 60 });
    expect(vals({ extruder_temp_range: [190, 220], bed_temp_range: [0, 300] })).toMatchObject({ nozzleTempMinC: 190, nozzleTempMaxC: 220 });
  });
});

describe("country and density", () => {
  it("a country code is upper-cased and checked against the ISO list", () => {
    expect(vals({ country_of_origin: "de" }).countryOfOrigin).toBe("DE");
    expect(vals({ country_of_origin: " HU " }).countryOfOrigin).toBe("HU");
  });
  it.each(["XX", "UK", "EU", "D", "DEU"])("the code %j is not assigned: left out and counted", (code) => {
    const r = map({ country_of_origin: code });
    expect(r.values).not.toHaveProperty("countryOfOrigin");
    expect(r.omitted).toEqual(["country_of_origin"]);
  });
  it.each([null, "", "  "])("no country (%j) is nothing, not a left-out value", (code) => {
    const r = map({ country_of_origin: code });
    expect(r.values).not.toHaveProperty("countryOfOrigin");
    expect(r.omitted).toEqual([]);
  });

  it("the density becomes a technical specification row in the app's own words and unit", () => {
    const r = map({ density: 1.24 });
    expect(r.specs).toEqual([{ key: "density", label: "Sűrűség", value: 1.24, unit: "g/cm³", origin: "secondary" }]);
    expect(specInputSchema.safeParse(r.specs[0]).success).toBe(true);
    expect(r.values).not.toHaveProperty("density");
  });
  it.each([0.01, 1.27, DENSITY_MAX])("a density of %s is carried", (d) => {
    expect(map({ density: d }).specs).toHaveLength(1);
  });
  it.each([0, -1.2, DENSITY_MAX + 0.01, 1000])("a density of %s is left out and counted", (d) => {
    const r = map({ density: d });
    expect(r.specs).toEqual([]);
    expect(r.omitted).toEqual(["density"]);
  });
  it("no density: no row, nothing counted", () => {
    const r = map({ density: null });
    expect(r.specs).toEqual([]);
    expect(r.omitted).toEqual([]);
  });
});

describe("id and source", () => {
  it("the catalogue id is the entry's own id", () => {
    expect(map({ id: "some_id/with(odd)chars!" }).catalogId).toBe("some_id/with(odd)chars!");
  });
  it("the source row: secondary, the project address (no per-entry link), 'SpoolmanDB: manufacturer, name'", () => {
    const r = map({ manufacturer: "Prusa", name: "Galaxy Black" }, Date.UTC(2026, 11, 8, 12, 30));
    expect(r.source).toMatchObject({
      sourceType: "secondary",
      url: "https://donkie.github.io/SpoolmanDB/",
      title: "SpoolmanDB: Prusa, Galaxy Black",
      retrievedAt: "2026-12-08T12:30:00.000Z",
    });
    expect(SOURCE_TYPE).toBe("secondary");
    expect(SOURCE_URL).toBe("https://donkie.github.io/SpoolmanDB/");
  });
  it("the title with a missing name or manufacturer", () => {
    expect(map({ manufacturer: "Prusa", name: null }).source.title).toBe("SpoolmanDB: Prusa");
    expect(map({ manufacturer: null, name: "Black" }).source.title).toBe("SpoolmanDB: Black");
    expect(map({ manufacturer: null, name: null }).source.title).toBe("SpoolmanDB");
  });
  it.each([null, Number.NaN, Number.POSITIVE_INFINITY, 8.64e15 + 1])("a fetch time of %s gives no date (never a throw)", (t) => {
    expect(map({}, t).source.retrievedAt).toBeNull();
  });
  it("the source lists the fields it stands behind, and the density when it gave one", () => {
    const r = map({ manufacturer: "A", name: "B", diameter: 1.75, density: 1.2 });
    expect(r.source.fields).toEqual([...Object.keys(r.values), "density"]);
    const none = map({ density: null });
    expect(none.source.fields).toEqual(Object.keys(none.values));
    expect(none.source.fields).not.toContain("density");
  });
});

describe("the function is pure", () => {
  it("does not change its input (a frozen entry is fine) and gives equal answers for equal input", () => {
    const e = entry({ color_hex: null, color_hexes: ["112233", "445566"], extruder_temp_range: [190, 220], density: 1.2 });
    const frozen = Object.freeze({
      ...e,
      color_hexes: Object.freeze([...(e.color_hexes as string[])]),
      extruder_temp_range: Object.freeze([...(e.extruder_temp_range as number[])]),
    }) as unknown as CatalogEntry;
    const before = JSON.stringify(frozen);
    const a = mapEntry(frozen, 5);
    const b = mapEntry(frozen, 5);
    expect(a).toEqual(b);
    expect(JSON.stringify(frozen)).toBe(before);
  });
  it("the result shares nothing with the input or with a second result", () => {
    const e = entry({ density: 1.2 });
    const a = mapEntry(e);
    const b = mapEntry(e);
    expect(a.values).not.toBe(b.values);
    expect(a.specs).not.toBe(b.specs);
    a.values.manufacturer = "changed";
    a.specs.length = 0;
    expect(mapEntry(e).values.manufacturer).toBe("Maker");
    expect(mapEntry(e).specs).toHaveLength(1);
  });
});

/** The only profile fields the mapper may ever fill in. */
const ALLOWED = new Set<string>([
  "manufacturer",
  "productName",
  "materialNameRaw",
  "materialFamily",
  "colorHex",
  "colorHexes",
  "multiColorDirection",
  "diameterMm",
  "netWeightG",
  "spoolEmptyWeightG",
  "spoolMaterial",
  "nozzleTempMinC",
  "nozzleTempMaxC",
  "bedTempMinC",
  "bedTempMaxC",
  "finishKind",
  "pattern",
  "translucent",
  "glow",
  "transmissionDistanceMm",
  "countryOfOrigin",
]);

describe("the real sample (235 entries)", () => {
  const mapped = REAL.map((e) => mapEntry(e, 1_800_000_000_000));

  it("is the whole sample, none dropped by the validator", () => {
    expect(REAL).toHaveLength(235);
    expect(REAL_RAW).toHaveLength(235);
  });

  it("every entry passes the profile validation (nothing in it is refused by the form's own schema)", () => {
    for (const m of mapped) {
      const r = profileInputSchema.safeParse(m.values);
      expect(r.success, `${m.catalogId}: ${r.success ? "" : JSON.stringify(r.error.issues.map((i) => i.path.join(".")))}`).toBe(true);
    }
  });

  it("only the allowed profile fields are ever filled in, and only with a string, a number or true", () => {
    for (const m of mapped) {
      for (const [k, v] of Object.entries(m.values)) {
        expect(ALLOWED.has(k), k).toBe(true);
        expect(["string", "number"].includes(typeof v) || v === true, `${k}=${String(v)}`).toBe(true);
      }
    }
  });

  it("the bookkeeping is right entry by entry: what the file holds is carried, or counted as left out, nothing else happens", () => {
    for (let i = 0; i < REAL.length; i++) {
      const raw = REAL_RAW[i] as Record<string, unknown>;
      const m = mapped[i];
      const id = String(raw.id);
      expect(m.catalogId).toBe(id);
      const hex = raw.color_hex as string | null;
      const list = raw.color_hexes as string[] | null;
      if (list) {
        // a list: its first colour is the single colour; the list itself is carried when every colour has 6 digits
        const six = (h: string) => h.length === 6;
        if (six(list[0])) expect(m.values.colorHex, id).toBe(`#${list[0].toUpperCase()}`);
        else expect(m.values, id).not.toHaveProperty("colorHex");
        if (list.every(six)) expect(m.values.colorHexes, id).toBe(list.map((h) => `#${h.toUpperCase()}`).join(","));
        else expect(m.omitted, id).toContain("color_hexes");
      } else if (hex === null) expect(m.values, id).not.toHaveProperty("colorHex");
      else if (hex.length === 6) expect(m.values.colorHex, id).toBe(`#${hex.toUpperCase()}`);
      else expect(m.omitted, id).toContain("color_hex");
      if (!list) expect(m.values, id).not.toHaveProperty("colorHexes");
      const range = raw.extruder_temp_range as [number, number] | null;
      if (range) expect([m.values.nozzleTempMinC, m.values.nozzleTempMaxC], id).toEqual(range);
      else expect(m.values, id).not.toHaveProperty("nozzleTempMinC");
      const bed = raw.bed_temp_range as [number, number] | null;
      if (bed) expect([m.values.bedTempMinC, m.values.bedTempMaxC], id).toEqual(bed);
      else expect(m.values, id).not.toHaveProperty("bedTempMinC");
      expect(m.values.netWeightG, id).toBe(raw.weight);
      expect(m.values.diameterMm, id).toBe(raw.diameter);
      expect(m.specs[0]?.value, id).toBe(raw.density);
      expect(m.values.translucent === true, id).toBe(raw.translucent === true);
      expect(m.values.glow === true, id).toBe(raw.glow === true);
      // no value of the file was lost without being counted: an omitted list names only colour hexes here (0 out of range values in the sample)
      expect(
        m.omitted.filter((o) => o !== "color_hex" && o !== "color_hexes"),
        id,
      ).toEqual([]);
    }
  });

  it("the sample exercises the cases the table names (ranges, multi colour, a spool type, translucent, glow)", () => {
    expect(mapped.some((m) => m.values.nozzleTempMinC !== undefined)).toBe(true);
    expect(mapped.some((m) => m.values.nozzleTempMinC === undefined)).toBe(true);
    expect(mapped.some((m) => m.values.colorHexes !== undefined)).toBe(true);
    expect(mapped.some((m) => m.values.spoolMaterial === "Műanyag")).toBe(true);
    expect(mapped.some((m) => m.values.translucent === true)).toBe(true);
  });

  it("every mapped entry goes through matchProfile without a throw (the shape the existing import hands it)", () => {
    const db = getDb();
    for (const m of mapped) {
      const v = m.values;
      const identity: Identity = {
        brand: String(v.manufacturer ?? ""),
        manufacturer: String(v.manufacturer ?? ""),
        product_name: String(v.productName ?? ""),
        material: (v.materialNameRaw as string | undefined) ?? null,
        material_family: v.materialFamily as string,
        diameter_mm: (v.diameterMm as number | undefined) ?? null,
        net_weight_g: (v.netWeightG as number | undefined) ?? null,
      };
      expect(["new", "match", "review"]).toContain(matchProfile(identity, db).kind);
    }
  });

  it("a profile created from a mapped entry (with its spec) is found again by matchProfile, and a different weight is a different product", () => {
    const m = mapped.find((x) => x.values.manufacturer && x.values.productName && x.values.netWeightG && x.specs.length)!;
    const db = getDb();
    const id = createProfile(m.values, {}, { specs: m.specs }, db);
    const v = m.values;
    const same: Identity = {
      brand: String(v.manufacturer),
      manufacturer: String(v.manufacturer),
      product_name: String(v.productName),
      material: (v.materialNameRaw as string | undefined) ?? null,
      material_family: v.materialFamily as string,
      diameter_mm: (v.diameterMm as number | undefined) ?? null,
      net_weight_g: v.netWeightG as number,
    };
    expect(matchProfile(same, db)).toEqual({ kind: "match", profileId: id });
    expect(matchProfile({ ...same, net_weight_g: (v.netWeightG as number) + 500 }, db)).toEqual({ kind: "new" });
  });
});

describe("the synthetic edge set", () => {
  const byId = (suffix: string) => {
    const e = EDGE.find((x) => x.id === `synthetic_${suffix}_1000_175_p` || x.id.startsWith(`synthetic_${suffix}_`));
    if (!e) throw new Error(`no edge entry ${suffix}`);
    return mapEntry(e);
  };

  it("all 18 entries that survive the validator map without a throw, and each answer is a state of the form, not an error", () => {
    expect(EDGE).toHaveLength(18);
    for (const e of EDGE) {
      const m = mapEntry(e);
      for (const k of Object.keys(m.values)) expect(ALLOWED.has(k), k).toBe(true);
      expect(m.values.materialFamily).toBeDefined();
    }
  });

  it.each([
    ["pla_diameter9", "diameterMm", "diameter"],
    ["pla_diameter0", "diameterMm", "diameter"],
    ["pla_weight0", "netWeightG", "weight"],
    ["pla_weighthuge", "netWeightG", "weight"],
    ["pla_spoolneg", "spoolEmptyWeightG", "spool_weight"],
    ["pla_spoolhuge", "spoolEmptyWeightG", "spool_weight"],
    ["pla_nozzle900", "nozzleTempMaxC", "extruder_temp_range"],
    ["pla_bed300", "bedTempMaxC", "bed_temp_range"],
    ["pla_rangeswapped", "nozzleTempMinC", "extruder_temp_range"],
  ] as const)("%s: the value outside the limits is left out and counted, not an error", (suffix, field, counted) => {
    const m = byId(suffix);
    expect(m.values).not.toHaveProperty(field);
    expect(m.omitted).toEqual([counted]);
    // the rest of the entry is still there
    expect(m.values.manufacturer).toBe("Synthetic Maker");
    expect(m.values.materialFamily).toBe("PLA");
  });

  it("a bad value does not take the other values of the entry with it", () => {
    const m = byId("pla_nozzle900");
    expect(m.values).toMatchObject({ bedTempMinC: 50, bedTempMaxC: 60, diameterMm: 1.75, netWeightG: 1000 });
    expect(m.values).not.toHaveProperty("nozzleTempMinC");
  });

  it("namenull and nameempty: no product name (the form will ask for it), the rest is filled in", () => {
    for (const s of ["pla_namenull", "pla_nameempty"]) {
      const m = byId(s);
      expect(m.values).not.toHaveProperty("productName");
      expect(m.values.colorHex).toBe("#112233");
    }
  });
  it("nameedge is trimmed, nameangle is plain text", () => {
    expect(byId("pla_nameedge").values.productName).toBe("padded");
    expect(byId("pla_nameangle").values.productName).toBe("<script>alert(1)</script>");
  });
  it("materialnull and unknownmat: the family is Egyéb", () => {
    expect(byId("pla_materialnull").values).toMatchObject({ materialFamily: "Egyéb" });
    expect(byId("pla_materialnull").values).not.toHaveProperty("materialNameRaw");
    expect(byId("unknownmat")).toMatchObject({ values: { materialFamily: "Egyéb", materialNameRaw: "Unobtainium-X" } });
  });
  it("nohex: no colour, nothing counted as left out; missingkeys: no diameter, nothing counted; extrakey: the unknown key is ignored", () => {
    expect(byId("pla_nohex").values).not.toHaveProperty("colorHex");
    expect(byId("pla_nohex").omitted).toEqual([]);
    expect(byId("pla_missingkeys").values).not.toHaveProperty("diameterMm");
    expect(byId("pla_missingkeys").omitted).toEqual([]);
    expect(byId("pla_extrakey").omitted).toEqual([]);
    expect(JSON.stringify(byId("pla_extrakey"))).not.toContain("surprise");
  });
  it("the counts: of the 18 entries 9 have a value left out (one each), the other 9 have none", () => {
    const counted = EDGE.map((e) => mapEntry(e).omitted.length);
    expect(counted.filter((n) => n === 1)).toHaveLength(9);
    expect(counted.filter((n) => n === 0)).toHaveLength(9);
  });
});
