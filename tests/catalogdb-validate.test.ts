// Validation of the downloaded SpoolmanDB catalogue (src/server/catalogdb/validate.ts). No network, no database: the
// input is the parsed JSON, the fixtures are a real sample (235 entries) and a synthetic edge set (28 entries).
// The real sample is data from the MIT-licensed SpoolmanDB (see the commit that added the fixtures).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLOR_HEXES_MAX,
  COLOR_HEXES_MIN,
  LIMITS,
  MAX_ENTRIES,
  validateCatalog,
  type CatalogEntry,
  type ValidationResult,
} from "@/server/catalogdb/validate";

const fixture = (name: string): unknown[] => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8"));
const REAL = fixture("spoolmandb-filaments.sample.json");
const EDGE = fixture("spoolmandb-filaments.edge-synthetic.json") as { id: string }[];

/** A minimal valid entry; `over` replaces or adds raw keys (so a test can also put a wrong type there). */
const entry = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "maker_pla_red_1000_175_p",
  manufacturer: "Maker",
  name: "Red",
  material: "PLA",
  ...over,
});

/** Validates a list that is mostly valid, so the file-level 50% rule does not hide the entry-level verdict. */
function verdict(candidate: unknown): { kept: boolean; entry: CatalogEntry | undefined } {
  const good = [1, 2, 3].map((i) => entry({ id: `good-${i}` }));
  const result = validateCatalog([...good, candidate]);
  if (!result.ok) throw new Error(`the file was rejected as a whole: ${result.reason}`);
  const found = result.entries.find((e) => !e.id.startsWith("good-"));
  return { kept: result.entries.length === good.length + 1, entry: found };
}

const okResult = (r: ValidationResult) => {
  if (!r.ok) throw new Error(`expected an accepted file, got ${r.reason}`);
  return r;
};

describe("validateCatalog: the real sample", () => {
  const r = okResult(validateCatalog(REAL));

  it("keeps all 235 entries, drops none, finds no duplicate id", () => {
    expect(REAL).toHaveLength(235);
    expect(r.total).toBe(235);
    expect(r.entries).toHaveLength(235);
    expect(r.dropped).toBe(0);
    expect(r.duplicates).toBe(0);
  });

  it("returns every entry with all 22 keys present (a missing value is null, never undefined)", () => {
    for (const e of r.entries) {
      expect(Object.keys(e)).toHaveLength(22);
      expect(Object.values(e).every((v) => v !== undefined)).toBe(true);
    }
  });

  it("keeps the values of the source unchanged (here: the first entry)", () => {
    expect(r.entries[0]).toEqual(REAL[0]);
  });

  it("covers what the fixture is meant to cover: multi-colour, 8-digit hex, a range and a single temperature only", () => {
    expect(r.entries.some((e) => e.color_hexes !== null)).toBe(true);
    expect(r.entries.some((e) => e.color_hex?.length === 8)).toBe(true);
    expect(r.entries.some((e) => e.extruder_temp_range !== null)).toBe(true);
    expect(r.entries.some((e) => e.extruder_temp !== null && e.extruder_temp_range === null)).toBe(true);
  });
});

describe("validateCatalog: the synthetic edge set", () => {
  const r = okResult(validateCatalog(EDGE));
  const kept = new Set(r.entries.map((e) => e.id));

  // Entries that stay: a bad VALUE of a field the mapper range-checks, or a null / missing / unknown thing.
  const STAY = [
    "synthetic_pla_diameter9_1000_900_p",
    "synthetic_pla_diameter0_1000_0_p",
    "synthetic_pla_weight0_0_175_p",
    "synthetic_pla_weighthuge_99999_175_p",
    "synthetic_pla_spoolneg_1000_175_p",
    "synthetic_pla_spoolhuge_1000_175_p",
    "synthetic_pla_nozzle900_1000_175_p",
    "synthetic_pla_bed300_1000_175_p",
    "synthetic_pla_rangeswapped_1000_175_p",
    "synthetic_pla_namenull_1000_175_p",
    "synthetic_pla_nameempty_1000_175_p",
    "synthetic_pla_nameangle_1000_175_p",
    "synthetic_pla_nameedge_1000_175_p",
    "synthetic_pla_materialnull_1000_175_p",
    "synthetic_unknownmat_1000_175_p",
    "synthetic_pla_nohex_1000_175_p",
    "synthetic_pla_missingkeys_1000_175_p",
    "synthetic_pla_extrakey_1000_175_p",
  ];
  // Entries that go: a WRONG TYPE or SHAPE (range of three, text numbers, bad hex, text over the limit, control characters).
  const GO = [
    "synthetic_pla_rangelen3_1000_175_p",
    "synthetic_pla_rangestrings_1000_175_p",
    "synthetic_pla_hexbad_1000_175_p",
    "synthetic_pla_hexhash_1000_175_p",
    "synthetic_pla_hex3_1000_175_p",
    "synthetic_pla_weightstring_1000_175_p",
    "synthetic_pla_namehuge_1000_175_p",
    "synthetic_pla_namectrl_1000_175_p",
    "synthetic_pla_multi8_1000_175_p",
    "synthetic_pla_multiempty_1000_175_p",
  ];

  it("accounts for every one of the 28 entries", () => {
    expect(new Set([...STAY, ...GO]).size).toBe(28);
    expect(new Set(EDGE.map((e) => e.id))).toEqual(new Set([...STAY, ...GO]));
    expect(r.total).toBe(28);
    expect(r.entries).toHaveLength(STAY.length);
    expect(r.dropped).toBe(GO.length);
  });

  it.each(STAY)("keeps %s", (id) => expect(kept.has(id)).toBe(true));
  it.each(GO)("drops %s", (id) => expect(kept.has(id)).toBe(false));

  it("reads a missing key as null and strips an unknown key", () => {
    const missing = r.entries.find((e) => e.id === "synthetic_pla_missingkeys_1000_175_p");
    // the fixture entry lacks density and diameter (and the other keys of the full shape); translucent and glow it does carry
    expect(missing).toMatchObject({ density: null, diameter: null, color_hexes: null, country_of_origin: null });
    const extra = r.entries.find((e) => e.id === "synthetic_pla_extrakey_1000_175_p");
    expect(extra).toBeDefined();
    expect(extra).not.toHaveProperty("surprise");
    expect(Object.keys(extra!)).toHaveLength(22);
  });

  it("keeps an angle-bracket name as plain data (escaping is the renderer's job, the validator does not rewrite text)", () => {
    const e = r.entries.find((x) => x.id === "synthetic_pla_nameangle_1000_175_p");
    expect(e?.name).toBe("<script>alert(1)</script>");
  });
});

describe("validateCatalog: null is accepted in every field except the id", () => {
  it("an entry with only an id is kept, every other field null", () => {
    const { kept, entry: e } = verdict({ id: "only-id" });
    expect(kept).toBe(true);
    expect(e).toBeDefined();
    const others = Object.entries(e!).filter(([k]) => k !== "id");
    expect(others).toHaveLength(21);
    expect(others.every(([, v]) => v === null)).toBe(true);
  });

  it("an entry with every field explicitly null is kept", () => {
    const names = [
      "manufacturer",
      "name",
      "material",
      "density",
      "weight",
      "spool_weight",
      "spool_type",
      "diameter",
      "color_hex",
      "color_hexes",
      "transmission_distance",
      "extruder_temp",
      "extruder_temp_range",
      "bed_temp",
      "bed_temp_range",
      "finish",
      "multi_color_direction",
      "pattern",
      "translucent",
      "glow",
      "country_of_origin",
    ];
    expect(names).toHaveLength(21);
    const raw = { id: "all-null", ...Object.fromEntries(names.map((k) => [k, null])) };
    expect(verdict(raw).kept).toBe(true);
  });

  it("a null id drops the entry", () => {
    expect(verdict(entry({ id: null })).kept).toBe(false);
  });
});

describe("validateCatalog: the id", () => {
  it.each([
    ["empty", ""],
    ["a number", 7],
    ["a space", "a b"],
    ["a tab", "a\tb"],
    ["a newline", "a\nb"],
    ["a NUL", "a\u0000b"],
    ["a DEL", "a\u007fb"],
    ["a non-ASCII letter", "árvíz"],
    ["201 characters", "a".repeat(201)],
  ])("drops an id that is %s", (_name, id) => {
    expect(verdict(entry({ id })).kept).toBe(false);
  });

  it("drops an entry without an id key", () => {
    const { id: _id, ...noId } = entry();
    void _id;
    expect(verdict(noId).kept).toBe(false);
  });

  it("keeps an id of exactly 200 characters", () => {
    expect(verdict(entry({ id: "a".repeat(200) })).kept).toBe(true);
  });

  // ids of the real catalogue: 16 of the 235 sample entries have punctuation in them
  it.each([
    "3dprintingcanada_pla_budget-latte_1000_175_n",
    "bambulab_pa_supportforpa/pet_500_175_n",
    "eryone_pla_dustyblue&mustardyellow_1000_175_n",
    "polymaker_pla_panchromadualglacierblue(ice-blue)_1000_175_c",
    "protopasta_pla_gloop!translucentpurple_500_175_c",
    "protopasta_pla_whatkarat?smoothgoldmetallic_500_175_c",
    "tectonic3d_tpc_anasa95a(45d)black_1000_175_n",
  ])("keeps the measured id %s", (id) => {
    expect(verdict(entry({ id })).entry?.id).toBe(id);
  });

  it("keeps an id with an angle bracket or a quote as plain data (it is only ever encoded or escaped where it is used)", () => {
    expect(verdict(entry({ id: 'a<b>"c' })).entry?.id).toBe('a<b>"c');
  });

  it("keeps the first entry of a repeated id, drops and counts the later ones", () => {
    const r = okResult(
      validateCatalog([
        entry({ id: "dup", name: "First" }),
        entry({ id: "dup", name: "Second" }),
        entry({ id: "x", name: "Other" }),
        entry({ id: "y", name: "Another" }),
        entry({ id: "dup", name: "Third" }),
      ]),
    );
    expect(r.entries.map((e) => e.name)).toEqual(["First", "Other", "Another"]);
    expect(r.duplicates).toBe(2);
    expect(r.dropped).toBe(2);
  });
});

describe("validateCatalog: text limits", () => {
  it("the exported limits are the documented ones (the cells below use the literal numbers)", () => {
    expect(LIMITS).toEqual({ id: 200, manufacturer: 100, name: 200, material: 50 });
  });

  it.each([
    ["manufacturer", 100],
    ["name", 200],
    ["material", 50],
  ])("%s: exactly the limit is kept, one more is dropped", (key, limit) => {
    expect(verdict(entry({ [key]: "x".repeat(limit) })).kept).toBe(true);
    expect(verdict(entry({ [key]: "x".repeat(limit + 1) })).kept).toBe(false);
  });

  it.each([
    ["manufacturer", "Maker\u0000"],
    ["name", "bell\u0007"],
    ["material", "PL\u001bA"],
    ["name", "del\u007f"],
    ["name", "c1\u0085"],
  ])("%s with a control character is dropped", (key, value) => {
    expect(verdict(entry({ [key]: value })).kept).toBe(false);
  });

  it("keeps letters outside ASCII, a tab-free normal text and leading or trailing spaces unchanged", () => {
    const { entry: e } = verdict(entry({ manufacturer: "Prusa Řezák", name: "  Šedá  " }));
    expect(e?.manufacturer).toBe("Prusa Řezák");
    expect(e?.name).toBe("  Šedá  ");
  });

  it.each(["manufacturer", "name", "material"])("a non-string %s drops the entry", (key) => {
    expect(verdict(entry({ [key]: 5 })).kept).toBe(false);
    expect(verdict(entry({ [key]: ["a"] })).kept).toBe(false);
  });
});

describe("validateCatalog: numbers, ranges and booleans", () => {
  it.each(["density", "weight", "spool_weight", "diameter", "transmission_distance", "extruder_temp", "bed_temp"])(
    "%s: a text number drops the entry, a number (also out of our field range) stays",
    (key) => {
      expect(verdict(entry({ [key]: "1" })).kept).toBe(false);
      expect(verdict(entry({ [key]: true })).kept).toBe(false);
      expect(verdict(entry({ [key]: 1.5 })).entry?.[key as keyof CatalogEntry]).toBe(1.5);
      expect(verdict(entry({ [key]: -3 })).kept).toBe(true);
      expect(verdict(entry({ [key]: 1e9 })).kept).toBe(true);
    },
  );

  it.each(["extruder_temp_range", "bed_temp_range"])("%s: exactly two numbers", (key) => {
    expect(verdict(entry({ [key]: [190, 220] })).entry?.[key as keyof CatalogEntry]).toEqual([190, 220]);
    expect(verdict(entry({ [key]: [250, 200] })).kept).toBe(true);
    expect(verdict(entry({ [key]: [190] })).kept).toBe(false);
    expect(verdict(entry({ [key]: [190, 200, 210] })).kept).toBe(false);
    expect(verdict(entry({ [key]: ["190", "220"] })).kept).toBe(false);
    expect(verdict(entry({ [key]: [190, null] })).kept).toBe(false);
    expect(verdict(entry({ [key]: 190 })).kept).toBe(false);
  });

  it.each(["translucent", "glow"])("%s: a boolean or null, nothing else", (key) => {
    expect(verdict(entry({ [key]: true })).entry?.[key as keyof CatalogEntry]).toBe(true);
    expect(verdict(entry({ [key]: false })).entry?.[key as keyof CatalogEntry]).toBe(false);
    expect(verdict(entry({ [key]: "yes" })).kept).toBe(false);
    expect(verdict(entry({ [key]: 1 })).kept).toBe(false);
  });
});

describe("validateCatalog: colours", () => {
  it.each([["112233"], ["AABBCC"], ["aAbBcC"], ["11223344"], ["AABBCCDD"]])("accepts the hex %s as it is", (hex) => {
    expect(verdict(entry({ color_hex: hex })).entry?.color_hex).toBe(hex);
  });

  it.each([["#112233"], ["123"], ["1122334"], ["112233445"], ["zzzzzz"], ["11 223"], [""], [112233]])(
    "drops the entry for the hex %j",
    (hex) => {
      expect(verdict(entry({ color_hex: hex })).kept).toBe(false);
    },
  );

  it("color_hexes: from 2 to 7 colours, each a valid hex (8 digits allowed)", () => {
    // six decimal digits are valid hex digits too
    const list = (n: number) => Array.from({ length: n }, (_, i) => String(100000 + i));
    expect(COLOR_HEXES_MIN).toBe(2);
    expect(COLOR_HEXES_MAX).toBe(7);
    expect(verdict(entry({ color_hexes: list(1) })).kept).toBe(false);
    expect(verdict(entry({ color_hexes: list(2) })).kept).toBe(true);
    expect(verdict(entry({ color_hexes: list(7) })).kept).toBe(true);
    expect(verdict(entry({ color_hexes: list(8) })).kept).toBe(false);
    expect(verdict(entry({ color_hexes: [] })).kept).toBe(false);
    expect(verdict(entry({ color_hexes: ["112233", "44556677"] })).entry?.color_hexes).toEqual(["112233", "44556677"]);
    expect(verdict(entry({ color_hexes: ["112233", "#445566"] })).kept).toBe(false);
    expect(verdict(entry({ color_hexes: ["112233", 5] })).kept).toBe(false);
    expect(verdict(entry({ color_hexes: "112233,445566" })).kept).toBe(false);
  });
});

describe("validateCatalog: enum-like fields", () => {
  it.each([
    ["spool_type", "plastic"],
    ["spool_type", "cardboard"],
    ["finish", "matte"],
    ["finish", "glossy"],
    ["multi_color_direction", "coaxial"],
    ["multi_color_direction", "longitudinal"],
    ["pattern", "marble"],
    ["pattern", "sparkle"],
  ])("%s keeps the known value %s", (key, value) => {
    expect(verdict(entry({ [key]: value })).entry?.[key as keyof CatalogEntry]).toBe(value);
  });

  it.each(["spool_type", "finish", "multi_color_direction", "pattern"])(
    "%s: an unknown text becomes null (a new upstream value must not drop the entry), a wrong type drops it",
    (key) => {
      const unknown = verdict(entry({ [key]: "satin-new-value" }));
      expect(unknown.kept).toBe(true);
      expect(unknown.entry?.[key as keyof CatalogEntry]).toBeNull();
      expect(verdict(entry({ [key]: 3 })).kept).toBe(false);
      expect(verdict(entry({ [key]: ["matte"] })).kept).toBe(false);
    },
  );

  it("an enum value is matched exactly: upper case is not the known value", () => {
    expect(verdict(entry({ finish: "MATTE" })).entry?.finish).toBeNull();
  });
});

describe("validateCatalog: the country", () => {
  it("keeps a short text and drops a long one or a non-string (the ISO check is the mapper's)", () => {
    expect(verdict(entry({ country_of_origin: "HU" })).entry?.country_of_origin).toBe("HU");
    expect(verdict(entry({ country_of_origin: "x".repeat(9) })).kept).toBe(false);
    expect(verdict(entry({ country_of_origin: 36 })).kept).toBe(false);
  });
});

describe("validateCatalog: entries that are not objects", () => {
  it.each([[null], [5], ["text"], [[]], [true], [undefined]])("drops %j", (item) => {
    expect(verdict(item).kept).toBe(false);
  });

  it("does not let a __proto__ key of the source reach the result", () => {
    const polluted = JSON.parse('{"id":"proto","__proto__":{"polluted":1},"name":"X"}');
    const e = verdict(polluted).entry;
    expect(e?.id).toBe("proto");
    expect(Object.getPrototypeOf(e)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(e).not.toHaveProperty("polluted");
  });
});

describe("validateCatalog: the whole file", () => {
  it.each([
    ["an object", { a: 1 }],
    ["a string", "[]"],
    ["null", null],
    ["a number", 5],
    ["undefined", undefined],
  ])("rejects %s as not-array", (_n, raw) => {
    expect(validateCatalog(raw)).toEqual({ ok: false, reason: "not-array", total: 0, dropped: 0 });
  });

  it("rejects an empty list: an empty catalogue is a broken upstream, not data", () => {
    expect(validateCatalog([])).toEqual({ ok: false, reason: "empty", total: 0, dropped: 0 });
  });

  it("accepts exactly 50 000 entries and rejects 50 001 without looking at them", () => {
    expect(MAX_ENTRIES).toBe(50_000);
    const make = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}` }));
    const okAtLimit = okResult(validateCatalog(make(MAX_ENTRIES)));
    expect(okAtLimit.entries).toHaveLength(MAX_ENTRIES);
    // 50 001 `null`s: if the size check came after the entry checks this would be "too-many-invalid" instead
    expect(validateCatalog(new Array(MAX_ENTRIES + 1).fill(null))).toEqual({
      ok: false,
      reason: "too-many-entries",
      total: MAX_ENTRIES + 1,
      dropped: 0,
    });
  });

  it("the invalid-share rule: 1 bad of 3 is accepted, half or more is rejected", () => {
    const bad = { id: "" };
    const good = (i: number) => entry({ id: `g${i}` });
    const oneOfThree = okResult(validateCatalog([good(1), good(2), bad]));
    expect(oneOfThree.dropped).toBe(1);
    expect(oneOfThree.entries).toHaveLength(2);
    expect(validateCatalog([good(1), bad])).toEqual({ ok: false, reason: "too-many-invalid", total: 2, dropped: 1 });
    expect(validateCatalog([good(1), good(2), bad, bad])).toEqual({ ok: false, reason: "too-many-invalid", total: 4, dropped: 2 });
    expect(validateCatalog([bad, bad, bad, good(1)])).toEqual({ ok: false, reason: "too-many-invalid", total: 4, dropped: 3 });
    // just under half: 49 good, 51 would be over; here 4 good and 3 bad of 7 is accepted (3 < 3.5)
    expect(okResult(validateCatalog([good(1), good(2), good(3), good(4), bad, bad, bad])).dropped).toBe(3);
  });

  it("a file full of repeated ids counts the repeats as dropped", () => {
    expect(validateCatalog([entry({ id: "a" }), entry({ id: "a" }), entry({ id: "a" })])).toMatchObject({
      ok: false,
      reason: "too-many-invalid",
    });
  });

  it("a rejected file carries counts only: no entry content comes back", () => {
    const secret = "very-recognisable-name";
    const r = validateCatalog([entry({ name: secret, id: "" }), entry({ name: secret, id: "" })]);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(secret);
  });
});
