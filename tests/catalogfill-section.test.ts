// The server side of the "Fill from the catalogue" section: what the query means, when the catalogue is asked (never on opening),
// what each state returns, the "already there" decision of every result row, and the pre-fill of a picked entry.
// The network is a stand-in `fetch` that counts its calls; the cache folder is emptied before each test.
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { getCatalog, resetCatalog } from "@/server/catalogdb";
import { catalogCacheDir } from "@/server/catalogdb/cache";
import { identityOf } from "@/server/catalogdb/identity";
import { mapEntry } from "@/server/catalogdb/map";
import {
  catalogOn,
  decideRows,
  loadCatalogSection,
  parseCatalogQuery,
  prefillForForm,
  type CatalogQuery,
} from "@/server/catalogdb/section";
import type { CatalogEntry } from "@/server/catalogdb/validate";
import { createProfile } from "@/server/profiles";
import { jsonResponse } from "./catalogdb-helpers";

const URL_ON = "https://catalogue.example.test/filaments.json";

const entry = (over: Record<string, unknown>) => ({
  id: "x",
  manufacturer: "Acme",
  name: "Basic Red",
  material: "PLA",
  density: 1.24,
  weight: 1000,
  spool_weight: 200,
  spool_type: "plastic",
  diameter: 1.75,
  color_hex: "FF0000",
  color_hexes: null,
  transmission_distance: null,
  extruder_temp: null,
  extruder_temp_range: [190, 220],
  bed_temp: null,
  bed_temp_range: [50, 60],
  finish: null,
  multi_color_direction: null,
  pattern: null,
  translucent: true,
  glow: false,
  country_of_origin: null,
  ...over,
});

/** 30 PLA entries of one maker (so a search has two pages), plus a few others. */
const LIST = [
  ...Array.from({ length: 30 }, (_, i) =>
    entry({ id: `acme-pla-${String(i).padStart(2, "0")}`, name: `Basic ${String(i).padStart(2, "0")}` }),
  ),
  entry({ id: "acme-petg-1", name: "Tough Blue", material: "PETG", color_hex: "0000FF" }),
  entry({ id: "other-pla-1", manufacturer: "Otherco", name: "Plain", material: "PLA" }),
];

let calls: string[];
const stubFetch = (answer: () => Response | Promise<Response> = () => jsonResponse(JSON.stringify(LIST))) => {
  calls = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(String(url));
    return answer();
  });
};

const q = (over: Partial<CatalogQuery> = {}): CatalogQuery => ({
  q: "",
  manufacturer: "",
  family: "",
  page: 1,
  catalog: "",
  refresh: false,
  ...over,
});

beforeEach(() => {
  vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", URL_ON);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const dir = catalogCacheDir();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  resetCatalog();
  stubFetch();
  getDb().delete(schema.materialProfiles).run();
});
afterEach(() => {
  resetCatalog();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseCatalogQuery", () => {
  it("reads the plain values and trims them", () => {
    expect(
      parseCatalogQuery({ q: "  prusa petg ", manufacturer: " Acme ", family: "PLA", page: "3", catalog: " id-1 ", refresh: "1" }),
    ).toEqual({
      q: "prusa petg",
      manufacturer: "Acme",
      family: "PLA",
      page: 3,
      catalog: "id-1",
      refresh: true,
    });
  });

  it("takes the first of a repeated parameter and defaults everything that is missing", () => {
    expect(parseCatalogQuery({ q: ["one", "two"] }).q).toBe("one");
    expect(parseCatalogQuery({})).toEqual(q());
  });

  it("a page that is not a positive whole number is page 1; refresh is only the exact 1", () => {
    for (const bad of ["0", "-2", "abc", "", "NaN"]) expect(parseCatalogQuery({ page: bad }).page).toBe(1);
    expect(parseCatalogQuery({ page: "2.9" }).page).toBe(2);
    for (const other of ["0", "true", "yes", "11", ""]) expect(parseCatalogQuery({ refresh: other }).refresh).toBe(false);
  });

  it("cuts a very long value instead of carrying it on", () => {
    expect(parseCatalogQuery({ q: "a".repeat(5000) }).q).toHaveLength(200);
    expect(parseCatalogQuery({ catalog: "b".repeat(5000) }).catalog).toHaveLength(200);
  });
});

describe("opening the page asks nothing", () => {
  it("no query: no download, and the section is on", async () => {
    const s = await loadCatalogSection(q());
    expect(calls).toEqual([]);
    expect(s).toMatchObject({ kind: "on", status: null, fetchedAt: null, tooShort: false, results: null, pick: null, manufacturers: [] });
  });

  it("only filters (a manufacturer, a family, a page) without a query: still no download", async () => {
    await loadCatalogSection(q({ manufacturer: "Acme", family: "PLA", page: 2 }));
    expect(calls).toEqual([]);
  });

  it.each(["a", "ab", "  ab  ", "é "])("a query of fewer than 3 characters (%j) is a hint and no download", async (short) => {
    const s = await loadCatalogSection(q({ q: short.trim() }));
    expect(calls).toEqual([]);
    expect(s).toMatchObject({ kind: "on", status: null, tooShort: true, results: null });
  });

  it("the global fetch is forbidden here: opening the page does not even try (a fetch that throws is never reached)", async () => {
    vi.stubGlobal("fetch", () => {
      throw new Error("must not be called");
    });
    await expect(loadCatalogSection(q())).resolves.toMatchObject({ kind: "on" });
    await expect(loadCatalogSection(q({ q: "ab" }))).resolves.toMatchObject({ tooShort: true });
  });

  it("a switched-off catalogue (empty address) is off, known from the setting alone, with no download", async () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "");
    expect(catalogOn()).toBe(false);
    expect(await loadCatalogSection(q({ q: "basic" }))).toEqual({ kind: "off" });
    expect(await loadCatalogSection(q({ catalog: "x", refresh: true }))).toEqual({ kind: "off" });
    expect(calls).toEqual([]);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "   ");
    expect(catalogOn()).toBe(false);
  });

  it.each(["off", "OFF", "  Off  "])("the word off (%j) switches it off in the same way: no section, no download", async (value) => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", value);
    expect(catalogOn()).toBe(false);
    expect(await loadCatalogSection(q({ q: "basic" }))).toEqual({ kind: "off" });
    expect(await loadCatalogSection(q({ catalog: "x", refresh: true }))).toEqual({ kind: "off" });
    expect(calls).toEqual([]);
  });

  it("an address that only contains the letters off is an address, not the switch", () => {
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://off.example.test/f.json");
    expect(catalogOn()).toBe(true);
  });
});

describe("a search", () => {
  it("a query of 3 characters downloads once and lists the first page of 20", async () => {
    const s = await loadCatalogSection(q({ q: "acme" }));
    expect(calls).toEqual([URL_ON]);
    if (s.kind !== "on" || !s.results) throw new Error("expected results");
    expect(s.status).toBe("ok");
    expect(s.results.total).toBe(31);
    expect(s.results.pages).toBe(2);
    expect(s.results.page).toBe(1);
    expect(s.results.rows).toHaveLength(20);
    expect(s.manufacturers).toEqual(["Acme", "Otherco"]);
    expect(s.fetchedAt).toBeTypeOf("number");
  });

  it("the second page has the rest, and a page beyond the end is the last page", async () => {
    const s2 = await loadCatalogSection(q({ q: "acme", page: 2 }));
    const s9 = await loadCatalogSection(q({ q: "acme", page: 9 }));
    if (s2.kind !== "on" || s2.results === null || s9.kind !== "on" || s9.results === null) throw new Error("expected results");
    expect(s2.results.rows).toHaveLength(11);
    expect(s9.results.page).toBe(2);
    expect(calls).toHaveLength(1); // the list is held: no second download
  });

  it("the manufacturer and the family narrow the result", async () => {
    const mfr = await loadCatalogSection(q({ q: "pla", manufacturer: "otherco" }));
    const fam = await loadCatalogSection(q({ q: "acme", family: "PETG" }));
    if (mfr.kind !== "on" || fam.kind !== "on") throw new Error("expected sections");
    expect(mfr.results?.rows.map((r) => r.entry.id)).toEqual(["other-pla-1"]);
    expect(fam.results?.rows.map((r) => r.entry.id)).toEqual(["acme-petg-1"]);
  });

  it("no hit is an empty result (not an error)", async () => {
    const s = await loadCatalogSection(q({ q: "zzzzzz" }));
    expect(s).toMatchObject({ kind: "on", status: "ok", results: { total: 0, pages: 0, rows: [] } });
  });

  it("refresh downloads again even though the copy is fresh; without it the copy is used", async () => {
    await loadCatalogSection(q({ q: "acme" }));
    await loadCatalogSection(q({ q: "acme" }));
    expect(calls).toHaveLength(1);
    await loadCatalogSection(q({ q: "acme", refresh: true }));
    expect(calls).toHaveLength(2);
  });

  it("refresh alone (no query) is a deliberate download and shows the state", async () => {
    const s = await loadCatalogSection(q({ refresh: true }));
    expect(calls).toHaveLength(1);
    expect(s).toMatchObject({ kind: "on", status: "ok", results: null });
  });
});

describe("the states", () => {
  it("unavailable: nothing to search, the state says so, and the query does not throw", async () => {
    stubFetch(() => {
      throw new Error("offline");
    });
    const s = await loadCatalogSection(q({ q: "acme" }));
    expect(s).toMatchObject({ kind: "on", status: "unavailable", fetchedAt: null, results: { total: 0, rows: [] }, manufacturers: [] });
  });

  it("unavailable with a picked entry: the pick is not found, no throw", async () => {
    stubFetch(() => jsonResponse("not json at all"));
    const s = await loadCatalogSection(q({ catalog: "acme-pla-00" }));
    expect(s).toMatchObject({ kind: "on", pick: { found: false } });
  });

  it("invalid: the file is not a catalogue", async () => {
    stubFetch(() => jsonResponse(JSON.stringify({ not: "a list" })));
    const s = await loadCatalogSection(q({ q: "acme" }));
    expect(s).toMatchObject({ kind: "on", status: "invalid", results: { total: 0 } });
  });

  it("stale: an old list that cannot be refreshed is still searched, with its date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    await loadCatalogSection(q({ q: "acme" }));
    vi.setSystemTime(new Date("2026-01-03T10:00:00Z"));
    stubFetch(() => {
      throw new Error("offline");
    });
    const s = await loadCatalogSection(q({ q: "acme" }));
    if (s.kind !== "on") throw new Error("expected on");
    expect(s.status).toBe("stale");
    expect(s.fetchedAt).toBe(new Date("2026-01-01T10:00:00Z").getTime());
    expect(s.results?.total).toBe(31);
  });
});

describe("a picked entry", () => {
  it("a found entry gives its pre-fill and no list", async () => {
    const s = await loadCatalogSection(q({ q: "acme", catalog: "acme-petg-1" }));
    if (s.kind !== "on" || !s.pick || !s.pick.found) throw new Error("expected a found pick");
    expect(s.results).toBeNull();
    expect(s.pick.prefill.catalogId).toBe("acme-petg-1");
    expect(s.pick.prefill.values).toMatchObject({ manufacturer: "Acme", productName: "Tough Blue", materialFamily: "PETG" });
    expect(s.pick.prefill.source.retrievedAt).not.toBeNull();
  });

  it("a pick without a query still loads (the address of a picked entry is enough)", async () => {
    const s = await loadCatalogSection(q({ catalog: "other-pla-1" }));
    expect(calls).toHaveLength(1);
    expect(s).toMatchObject({ pick: { found: true } });
  });

  it("an id that is not in the list is reported, the list of the query stays, and nothing throws", async () => {
    const s = await loadCatalogSection(q({ q: "acme", catalog: "gone-id" }));
    if (s.kind !== "on") throw new Error("expected on");
    expect(s.pick).toEqual({ found: false });
    expect(s.results?.total).toBe(31);
    expect(s.status).toBe("ok");
  });

  it("an id that looks like markup or a path is just an id that is not found", async () => {
    for (const id of ["<script>alert(1)</script>", "../../etc/passwd", "a b", "%00"]) {
      const s = await loadCatalogSection(q({ catalog: id }));
      expect(s).toMatchObject({ kind: "on", pick: { found: false } });
    }
  });
});

describe("the form pre-fill of a picked entry", () => {
  const find = async (id: string) => {
    const state = await getCatalog().load();
    const e = state.index.entries.find((x) => x.id === id) as CatalogEntry;
    return mapEntry(e, state.fetchedAt);
  };

  it("every value is text, every origin is secondary, the colour name stays empty", async () => {
    const { initial, origins } = prefillForForm(await find("acme-petg-1"));
    expect(initial).toMatchObject({
      manufacturer: "Acme",
      productName: "Tough Blue",
      materialFamily: "PETG",
      netWeightG: "1000",
      diameterMm: "1.75",
      colorHex: "#0000FF",
      nozzleTempMinC: "190",
      nozzleTempMaxC: "220",
      bedTempMinC: "50",
      bedTempMaxC: "60",
      spoolMaterial: "Műanyag",
    });
    expect(initial.colorName).toBeUndefined();
    expect(Object.keys(origins).sort()).toEqual(Object.keys(initial).sort());
    expect(new Set(Object.values(origins))).toEqual(new Set(["secondary"]));
    for (const v of Object.values(initial)) expect(typeof v).toBe("string");
  });

  it("translucent is yes (the form's value) and glow, which the catalogue says no to, is not filled", async () => {
    const { initial } = prefillForForm(await find("acme-petg-1"));
    expect(initial.translucent).toBe("yes");
    expect("glow" in initial).toBe(false);
    expect(Object.values(initial)).not.toContain("no");
    expect(Object.values(initial)).not.toContain("false");
  });

  it("the density goes to a spec row, secondary, as text", async () => {
    const { specs } = prefillForForm(await find("acme-petg-1"));
    expect(specs).toEqual([
      { key: "density", label: expect.any(String), value: "1.24", unit: "g/cm³", testMethod: "", origin: "secondary" },
    ]);
  });
});

describe("identityOf", () => {
  it("builds the snake case identity from profile field values", () => {
    expect(
      identityOf({
        manufacturer: "Acme",
        productName: "Basic",
        materialNameRaw: "PLA+",
        materialFamily: "PLA",
        diameterMm: "1,75",
        netWeightG: 1000,
      }),
    ).toEqual({
      brand: "Acme",
      manufacturer: "Acme",
      product_name: "Basic",
      sku: null,
      material: "PLA+",
      material_family: "PLA",
      color: null,
      diameter_mm: 1.75,
      net_weight_g: 1000,
    });
  });

  it("an explicit brand wins; blank text and non-numbers are null", () => {
    const id = identityOf({
      manufacturer: "Acme",
      brand: "Acme Lite",
      productName: "P",
      sku: "  ",
      colorName: "",
      diameterMm: "abc",
      netWeightG: Infinity,
    });
    expect(id).toMatchObject({ brand: "Acme Lite", sku: null, color: null, diameter_mm: null, net_weight_g: null });
  });

  it("empty input is an identity of empty strings, never a throw", () => {
    expect(identityOf({})).toMatchObject({ brand: "", manufacturer: "", product_name: "", material_family: null });
  });
});

describe("the already-there decision of the result rows", () => {
  const rowsFor = async (query: string) => {
    const s = await loadCatalogSection(q({ q: query }));
    if (s.kind !== "on" || !s.results) throw new Error("expected results");
    return s.results.rows;
  };
  const existing = (over: Record<string, unknown> = {}) =>
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic 03",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
      ...over,
    });

  it("with no profiles every row is new", async () => {
    expect((await rowsFor("acme")).every((r) => r.decision.kind === "new")).toBe(true);
  });

  it("a profile with the same manufacturer, name, material, diameter and weight makes that row a match, and only that row", async () => {
    const id = existing();
    const rows = await rowsFor("acme");
    const hit = rows.filter((r) => r.decision.kind === "match");
    expect(hit.map((r) => r.entry.id)).toEqual(["acme-pla-03"]);
    expect(hit[0].decision).toEqual({ kind: "match", profile: { id, label: expect.stringContaining("Basic 03") } });
    expect(rows.filter((r) => r.decision.kind !== "match")).toHaveLength(19);
  });

  it("another weight is another product: the row stays new", async () => {
    existing({ netWeightG: 750 });
    expect((await rowsFor("basic 03"))[0].decision.kind).toBe("new");
  });

  it("another diameter is another product", async () => {
    existing({ diameterMm: 2.85 });
    expect((await rowsFor("basic 03"))[0].decision.kind).toBe("new");
  });

  it("a similar profile (it names a colour the catalogue entry does not) is a review: selectable, with the candidate", async () => {
    const id = existing({ colorName: "Signal Red" });
    const row = (await rowsFor("basic 03"))[0];
    expect(row.decision).toEqual({
      kind: "review",
      candidates: [{ profile_id: id, label: expect.any(String) }].map((c) => ({ id: c.profile_id, label: c.label })),
    });
  });

  it("a profile of another manufacturer does not touch the row", async () => {
    existing({ manufacturer: "Otherco", brand: "Otherco" });
    expect((await rowsFor("basic 03"))[0].decision.kind).toBe("new");
  });

  it("the whole page reads the profile table once, however many rows it has", async () => {
    existing();
    const s = await loadCatalogSection(q({ q: "acme" }));
    if (s.kind !== "on" || !s.results) throw new Error("expected results");
    const db = getDb();
    const spy = vi.spyOn(db, "select");
    decideRows(
      s.results.rows.slice(0, 1).map((r) => r.entry),
      db,
    );
    const one = spy.mock.calls.length;
    spy.mockClear();
    decideRows(
      s.results.rows.map((r) => r.entry),
      db,
    );
    expect(spy.mock.calls.length).toBe(one);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2); // the profile table and the language setting
  });

  it("an empty page is no read at all", () => {
    const spy = vi.spyOn(getDb(), "select");
    expect(decideRows([], getDb())).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
