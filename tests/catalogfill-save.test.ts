// The save of a profile filled from the catalogue: the "already there" rule once more at save time (two tabs, a race), the source
// row, the origin of the fields it stands behind, and a manual save that stays exactly as it was.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveProfileAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { tFor } from "@/i18n/core";
import { createProfileFromCatalog, readCatalogHidden } from "@/server/catalogdb/save";
import { createProfile, getProfileFull } from "@/server/profiles";
import { storedT } from "@/server/settings";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const hu = tFor("hu");

const HIDDEN = { catalogId: "acme-pla-red-1000-175", title: "SpoolmanDB: Acme, Basic Red", retrievedAt: "2026-12-01T10:00:00.000Z" };
const VALUES = {
  manufacturer: "Acme",
  productName: "Basic Red",
  materialFamily: "PLA",
  materialNameRaw: "PLA",
  diameterMm: "1.75",
  netWeightG: "1000",
  colorHex: "#FF0000",
  nozzleTempMinC: "190",
  nozzleTempMaxC: "220",
};
const secondary = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, { origin: "secondary" as const }]));
const DENSITY = { key: "density", label: "Sűrűség", value: 1.24, unit: "g/cm³", origin: "secondary" as const };

const counts = () => ({
  profiles: getDb().select().from(schema.materialProfiles).all().length,
  sources: getDb().select().from(schema.sources).all().length,
});

beforeEach(() => {
  getDb().delete(schema.materialProfiles).run(); // sources, provenance and specs follow by cascade
  getDb().delete(schema.sources).run();
});

describe("readCatalogHidden", () => {
  const from = (o: Record<string, string>) => (name: string) => o[name] ?? "";

  it("reads the id and the two words of the source row", () => {
    expect(readCatalogHidden(from({ catalogId: " id-1 ", catalogTitle: " T ", catalogRetrievedAt: " 2026-01-01 " }))).toEqual({
      catalogId: "id-1",
      title: "T",
      retrievedAt: "2026-01-01",
    });
  });

  it("no id (a manual save) is null", () => {
    expect(readCatalogHidden(from({}))).toBeNull();
    expect(readCatalogHidden(from({ catalogId: "   " }))).toBeNull();
  });

  it.each(["has space", "tab\tin", "new\nline", "áccent", "x".repeat(201), "\u0000", "emoji😀"])(
    "an id of a shape no entry has (%j) is null",
    (id) => {
      expect(readCatalogHidden(from({ catalogId: id }))).toBeNull();
    },
  );

  it("an id of exactly 200 printable characters passes", () => {
    expect(readCatalogHidden(from({ catalogId: "x".repeat(200) }))?.catalogId).toHaveLength(200);
  });

  it("the title and the time are cut to the sizes the source row allows", () => {
    const h = readCatalogHidden(from({ catalogId: "a", catalogTitle: "t".repeat(1000), catalogRetrievedAt: "d".repeat(500) }))!;
    expect(h.title).toHaveLength(300);
    expect(h.retrievedAt).toHaveLength(40);
  });
});

describe("createProfileFromCatalog", () => {
  it("creates the profile and one secondary source row that describes the catalogue", () => {
    const id = createProfileFromCatalog(VALUES, secondary(Object.keys(VALUES)), [DENSITY], HIDDEN);
    const full = getProfileFull(id)!;
    expect(full.sources).toHaveLength(1);
    expect(full.sources[0]).toMatchObject({
      sourceType: "secondary",
      url: "https://donkie.github.io/SpoolmanDB/",
      title: "SpoolmanDB: Acme, Basic Red",
      retrievedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(full.sources[0].fields).toEqual([...Object.keys(VALUES), "density"]);
  });

  it("every field that still says secondary points at the source row, the density row too", () => {
    const id = createProfileFromCatalog(VALUES, secondary(Object.keys(VALUES)), [DENSITY], HIDDEN);
    const full = getProfileFull(id)!;
    const sourceId = full.sources[0].id;
    for (const key of Object.keys(VALUES)) expect(full.provenance[key]).toEqual({ origin: "secondary", sourceId });
    expect(full.specs).toHaveLength(1);
    expect(full.specs[0]).toMatchObject({ key: "density", origin: "secondary", sourceId });
  });

  it("a field the person set to another origin is not claimed by the source and keeps that origin", () => {
    const prov = {
      ...secondary(Object.keys(VALUES)),
      nozzleTempMaxC: { origin: "own" as const },
      netWeightG: { origin: "manufacturer" as const },
    };
    const full = getProfileFull(createProfileFromCatalog(VALUES, prov, [DENSITY], HIDDEN))!;
    const sourceId = full.sources[0].id;
    expect(full.provenance.nozzleTempMaxC).toEqual({ origin: "own", sourceId: null });
    expect(full.provenance.netWeightG).toEqual({ origin: "manufacturer", sourceId: null });
    expect(full.provenance.nozzleTempMinC.sourceId).toBe(sourceId);
    expect(full.sources[0].fields).not.toContain("nozzleTempMaxC");
    expect(full.sources[0].fields).not.toContain("netWeightG");
  });

  it("a field that was cleared (no value) is not claimed even if its origin is still secondary", () => {
    const full = getProfileFull(
      createProfileFromCatalog({ ...VALUES, nozzleTempMinC: "", nozzleTempMaxC: "" }, secondary(Object.keys(VALUES)), [], HIDDEN),
    )!;
    expect(full.sources[0].fields).not.toContain("nozzleTempMinC");
    expect(full.sources[0].fields).not.toContain("nozzleTempMaxC");
    expect(full.sources[0].fields).not.toContain("density");
    expect(full.provenance.nozzleTempMinC).toBeUndefined();
  });

  it("a density row the person changed to another origin is not claimed", () => {
    const full = getProfileFull(createProfileFromCatalog(VALUES, secondary(["manufacturer"]), [{ ...DENSITY, origin: "own" }], HIDDEN))!;
    expect(full.sources[0].fields).toEqual(["manufacturer"]);
    expect(full.specs[0].sourceId).toBeNull();
  });

  it("the source row is always the catalogue's: the address and the type cannot come from the form", () => {
    const full = getProfileFull(createProfileFromCatalog(VALUES, {}, [], { ...HIDDEN, title: "https://evil.example.test/" }))!;
    expect(full.sources[0].url).toBe("https://donkie.github.io/SpoolmanDB/");
    expect(full.sources[0].sourceType).toBe("secondary");
  });

  it("an empty title falls back to the plain name, an empty time is stored as none", () => {
    const full = getProfileFull(createProfileFromCatalog(VALUES, {}, [], { catalogId: "a", title: "", retrievedAt: "" }))!;
    expect(full.sources[0]).toMatchObject({ title: "SpoolmanDB", retrievedAt: null });
  });

  it("the catalogue id is not stored on the profile (nor anywhere in its rows)", () => {
    const id = createProfileFromCatalog(VALUES, secondary(["manufacturer"]), [DENSITY], HIDDEN);
    const full = getProfileFull(id)!;
    expect(JSON.stringify(full)).not.toContain(HIDDEN.catalogId);
    expect(Object.keys(full.profile)).not.toContain("catalogId");
  });

  it("the audit trail says the profile was filled from the catalogue", () => {
    const id = createProfileFromCatalog(VALUES, {}, [], HIDDEN);
    const trail = getDb()
      .select()
      .from(schema.auditEvents)
      .where(and(eq(schema.auditEvents.entity, "profile"), eq(schema.auditEvents.entityId, id)))
      .all();
    expect(trail.some((r) => r.summary.includes(storedT()("audit.via.catalog")))).toBe(true);
  });
});

describe("the save checks the rule again", () => {
  it("a profile that matches one the app already has is NOT saved, and the existing one is named", () => {
    const first = createProfileFromCatalog(VALUES, secondary(["manufacturer"]), [DENSITY], HIDDEN);
    const before = counts();
    let err: unknown;
    try {
      createProfileFromCatalog(VALUES, secondary(["manufacturer"]), [DENSITY], HIDDEN);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).key).toBe("catalogFill.error.alreadyExists");
    expect((err as AppError).params).toEqual({ name: "Acme Basic Red" });
    expect(counts()).toEqual(before);
    expect(getProfileFull(first)).not.toBeNull();
  });

  it("two tabs: the first save wins, the second is refused, and a third with another weight is a new product", () => {
    createProfileFromCatalog(VALUES, {}, [], HIDDEN);
    expect(() => createProfileFromCatalog(VALUES, {}, [], HIDDEN)).toThrow(AppError);
    expect(() => createProfileFromCatalog({ ...VALUES, netWeightG: "750" }, {}, [], HIDDEN)).not.toThrow();
    expect(counts().profiles).toBe(2);
  });

  it("the refusal is on the SUBMITTED values: the person's own change of a field makes it another product", () => {
    createProfileFromCatalog(VALUES, {}, [], HIDDEN);
    expect(() => createProfileFromCatalog({ ...VALUES, diameterMm: "2.85" }, {}, [], HIDDEN)).not.toThrow();
  });

  it("the colour is compared too: the same colour name is the same product, another colour name is another one", () => {
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic Red",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
      colorName: "Signal Red",
    });
    expect(() => createProfileFromCatalog({ ...VALUES, colorName: "Blue" }, {}, [], HIDDEN)).not.toThrow();
    expect(() => createProfileFromCatalog({ ...VALUES, colorName: "signal red" }, {}, [], HIDDEN)).toThrow(AppError);
    expect(counts().profiles).toBe(2);
  });

  it("a similar profile (a review) does not stop the save", () => {
    createProfile({
      manufacturer: "Acme",
      brand: "Acme",
      productName: "Basic Red",
      materialFamily: "PLA",
      materialNameRaw: "PLA",
      diameterMm: 1.75,
      netWeightG: 1000,
      colorName: "Signal Red",
    });
    expect(() => createProfileFromCatalog(VALUES, {}, [], HIDDEN)).not.toThrow();
    expect(counts().profiles).toBe(2);
  });

  it("an invalid value is the normal validation error, and nothing is left behind", () => {
    const before = counts();
    expect(() => createProfileFromCatalog({ ...VALUES, netWeightG: "-5" }, {}, [], HIDDEN)).toThrow();
    expect(() => createProfileFromCatalog({ ...VALUES, manufacturer: "" }, {}, [], HIDDEN)).toThrow();
    expect(counts()).toEqual(before);
  });

  it("everything is one transaction: a failure after the profile row rolls the profile back", () => {
    const before = counts();
    // a source row the schema refuses (a time longer than the column allows) fails AFTER the profile was created
    expect(() =>
      createProfileFromCatalog(VALUES, secondary(Object.keys(VALUES)), [DENSITY], { ...HIDDEN, retrievedAt: "d".repeat(100) }),
    ).toThrow();
    expect(counts()).toEqual(before);
  });
});

describe("the save action", () => {
  const form = (values: Record<string, string>, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(values)) fd.append(`f.${k}`, v);
    fd.append("specs", JSON.stringify([DENSITY]));
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    return fd;
  };
  const origins = Object.fromEntries(Object.keys(VALUES).map((k) => [`o.${k}`, "secondary"]));
  const hidden = { catalogId: HIDDEN.catalogId, catalogTitle: HIDDEN.title, catalogRetrievedAt: HIDDEN.retrievedAt };

  async function submit(fd: FormData) {
    try {
      return { state: await saveProfileAction({ errors: [] }, fd), redirect: null as string | null };
    } catch (e) {
      const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
      if (!m) throw e;
      return { state: null, redirect: m[1] };
    }
  }

  it("a form with the catalogue id creates the profile with its source row and goes to its page", async () => {
    const r = await submit(form(VALUES, { ...origins, ...hidden }));
    expect(r.redirect).toMatch(/^\/filaments\/\d+\?ok=/);
    const id = Number(/\/filaments\/(\d+)/.exec(r.redirect!)![1]);
    const full = getProfileFull(id)!;
    expect(full.sources).toHaveLength(1);
    expect(full.provenance.manufacturer.sourceId).toBe(full.sources[0].id);
  });

  it("the second save of the same product comes back as a form error that names the existing profile, with the values kept", async () => {
    await submit(form(VALUES, { ...origins, ...hidden }));
    const before = counts();
    const r = await submit(form(VALUES, { ...origins, ...hidden }));
    expect(r.redirect).toBeNull();
    expect(r.state!.errors).toEqual([hu("catalogFill.error.alreadyExists", { name: "Acme Basic Red" })]);
    expect(r.state!.values?.["f.productName"]).toBe("Basic Red");
    expect(counts()).toEqual(before);
  });

  it("a manual save of the very same values (no catalogue id) is NOT refused and writes no source row", async () => {
    await submit(form(VALUES, { ...origins, ...hidden }));
    const before = counts();
    const r = await submit(form(VALUES, origins));
    expect(r.redirect).toMatch(/^\/filaments\/\d+\?ok=/);
    expect(counts()).toEqual({ profiles: before.profiles + 1, sources: before.sources });
  });

  it("an id of a shape no entry has is a manual save", async () => {
    await submit(form(VALUES, { ...origins, ...hidden }));
    const r = await submit(form(VALUES, { ...origins, catalogId: "has a space", catalogTitle: "x" }));
    expect(r.redirect).toMatch(/^\/filaments\/\d+\?ok=/);
  });

  it("an edit of an existing profile ignores the catalogue fields: no check against itself, no new source", async () => {
    const first = await submit(form(VALUES, { ...origins, ...hidden }));
    const id = /\/filaments\/(\d+)/.exec(first.redirect!)![1];
    const before = counts();
    const r = await submit(form({ ...VALUES, nozzleTempMaxC: "225" }, { ...origins, ...hidden, id }));
    expect(r.redirect).toBe(`/filaments/${id}?ok=${encodeURIComponent(hu("profile.saved"))}`);
    expect(counts()).toEqual(before);
  });
});
