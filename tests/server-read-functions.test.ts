import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORIGINS } from "@/lib/fields";
import { audit } from "@/server/audit";
import { loadCompareDetails } from "@/server/compare";
import { dataLocations, recentAuditEvents } from "@/server/data-overview";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// The read functions the compare page and the Data page use instead of talking to the database layer themselves.

afterEach(() => vi.unstubAllEnvs());

describe("loadCompareDetails: the specs and the provenance of the chosen profiles only", () => {
  const spec = (key: string) => ({ key, label: key, value: 1, unit: null });

  it("an empty selection reads nothing and answers two empty lists", () => {
    expect(loadCompareDetails([])).toEqual({ specs: [], prov: [] });
  });

  it("returns the rows of the chosen profiles and none of the others", () => {
    const origin = ORIGINS[0];
    const a = createProfile(profile({ sku: "A", colorName: "Red" }), { colorName: { origin } }, { specs: [spec("a-spec")] });
    const b = createProfile(profile({ sku: "B", colorName: "Blue" }), { colorName: { origin } }, { specs: [spec("b-spec")] });
    const c = createProfile(profile({ sku: "C", colorName: "Green" }), { colorName: { origin } }, { specs: [spec("c-spec")] });

    const both = loadCompareDetails([a, b]);
    expect(both.specs.map((s) => s.key).sort()).toEqual(["a-spec", "b-spec"]);
    expect([...new Set(both.prov.map((p) => p.profileId))].sort()).toEqual([a, b].sort());
    expect(both.prov.every((p) => p.field && p.origin)).toBe(true);

    const only = loadCompareDetails([c]);
    expect(only.specs.map((s) => s.key)).toEqual(["c-spec"]);
    expect(only.prov.every((p) => p.profileId === c)).toBe(true);
    expect(only.prov.length).toBeGreaterThan(0);
  });

  it("filters the provenance by the profile column, not by the id of the provenance row", () => {
    const origin = ORIGINS[0];
    // the first profile gets two provenance rows, so from here on the provenance ids and the profile ids run apart
    const first = createProfile(profile({ sku: "P-1", colorName: "Red" }), { colorName: { origin }, productName: { origin } });
    const second = createProfile(profile({ sku: "P-2", colorName: "Blue" }), { colorName: { origin } });

    const secondRows = loadCompareDetails([second]).prov;
    expect(secondRows.length).toBeGreaterThan(0);
    // precondition: the fixture really separates the two columns (a row id that equals its profile id proves nothing)
    expect(secondRows.every((p) => p.id !== second)).toBe(true);
    expect(secondRows.every((p) => p.profileId === second)).toBe(true);

    const firstRows = loadCompareDetails([first]).prov;
    expect(firstRows.length).toBeGreaterThanOrEqual(2);
    expect(firstRows.every((p) => p.profileId === first)).toBe(true);

    const both = loadCompareDetails([first, second]).prov;
    expect(both).toHaveLength(firstRows.length + secondRows.length);
  });

  it("an id without a profile gives empty lists", () => {
    expect(loadCompareDetails([987654])).toEqual({ specs: [], prov: [] });
  });
});

describe("dataLocations equals the expression the Data page had inline", () => {
  // the page's own lines before this function existed, copied verbatim; `resolve` stands for the database layer
  const legacy = (dbFile: string, uploadDir: string) => {
    const dataDir = path.dirname(dbFile);
    const uploadsOutside = path.relative(dataDir, uploadDir).startsWith("..") || path.isAbsolute(path.relative(dataDir, uploadDir));
    return { dataDir, uploadDir, uploadsOutside };
  };
  const cases: [string, string, string][] = [
    ["file:/srv/app/data/catalog.db", "/srv/app/data/uploads", "inside, one level down"],
    ["file:/srv/app/data/catalog.db", "/srv/app/data", "the same folder"],
    ["file:/srv/app/data/catalog.db", "/srv/app/data/a/b/uploads", "inside, deeper"],
    ["file:/srv/app/data/catalog.db", "/srv/app/uploads", "next to the data folder (outside)"],
    ["file:/srv/app/data/catalog.db", "/other/uploads", "somewhere else (outside)"],
    ["file:/srv/app/data/catalog.db", "/srv/app", "exactly the parent of the data folder (the relative path is just '..')"],
    ["file:/srv/app/data/catalog.db", "/srv/app/data-extra", "a sibling that only starts with the same letters (outside)"],
    ["/srv/app/data/catalog.db", "/srv/app/data/uploads", "a plain path instead of file:"],
    ["file:./data/catalog.db", "./data/uploads", "relative paths"],
    ["file:./catalog.db", "./uploads", "relative, both next to the working directory"],
  ];
  it.each(cases)("%s with uploads at %s (%s)", (url, uploads) => {
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("UPLOAD_DIR", uploads);
    const got = dataLocations();
    const resolvedDb = path.resolve(process.cwd(), url.startsWith("file:") ? url.slice(5) : url);
    expect(got).toEqual(legacy(resolvedDb, path.resolve(process.cwd(), uploads)));
  });

  it("answers both outcomes of the outside test (so neither branch is vacuous)", () => {
    vi.stubEnv("DATABASE_URL", "file:/srv/app/data/catalog.db");
    vi.stubEnv("UPLOAD_DIR", "/srv/app/data/uploads");
    expect(dataLocations().uploadsOutside).toBe(false);
    vi.stubEnv("UPLOAD_DIR", "/srv/app/uploads");
    expect(dataLocations().uploadsOutside).toBe(true);
  });

  it("the parent of the data folder is outside (the relative path is exactly '..', with no slash after it)", () => {
    vi.stubEnv("DATABASE_URL", "file:/srv/app/data/catalog.db");
    vi.stubEnv("UPLOAD_DIR", "/srv/app");
    expect(path.relative("/srv/app/data", "/srv/app")).toBe("..");
    expect(dataLocations().uploadsOutside).toBe(true);
  });

  it("an in-memory database has no folder of its own: the folder is the current one, as before", () => {
    vi.stubEnv("DATABASE_URL", ":memory:");
    vi.stubEnv("UPLOAD_DIR", "./uploads");
    expect(dataLocations()).toEqual(legacy(":memory:", path.resolve(process.cwd(), "./uploads")));
    expect(dataLocations().dataDir).toBe(".");
  });
});

describe("recentAuditEvents: the newest first, capped", () => {
  it("answers the newest events first and, by default, no more than 60 of them", () => {
    for (let i = 1; i <= 65; i++) audit("profile", i, "create", `event ${i}`);
    const got = recentAuditEvents();
    expect(got).toHaveLength(60);
    expect(got[0].summary).toBe("event 65");
    expect(got[59].summary).toBe("event 6");
    expect(got.map((e) => e.id)).toEqual([...got.map((e) => e.id)].sort((x, y) => y - x));
  });

  it("takes the cap as an argument", () => {
    audit("profile", 1, "create", "one more");
    expect(recentAuditEvents(2)).toHaveLength(2);
    expect(recentAuditEvents(1)[0].summary).toBe("one more");
    expect(recentAuditEvents(0)).toEqual([]);
  });
});
