import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { addNote, addSource, createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";
import { codeOf, dump, keyOf, okOf, read } from "./capabilities-read-helpers";
import { noSpool } from "./capabilities-helpers";

// The profile reads: the catalogue list with its filters and sorts, one profile the way its page shows it, and the values the profile
// forms offer for a text field. This file seeds the only profiles, so the counts are exact. The reads must leave the database alone.

type Page<T> = { total: number; offset: number; limit: number; has_more: boolean; items: T[] };
type Row = {
  id: number;
  manufacturer: string;
  productName: string;
  materialFamily: string;
  colorName: string | null;
  isDemo: boolean;
  spoolCounts: Record<string, number>;
  activeCount: number;
  stockG: number;
  sellers: string[];
};

let aId = 0;
let bId = 0;
let cId = 0;
let demoId = 0;

beforeAll(() => {
  setSetting("language", "en");
  aId = createProfile(profile({ manufacturer: "Maker-A", productName: "Alpha", sku: "RD-A", colorName: "Red", effect: "silk" }));
  bId = createProfile(
    profile({ manufacturer: "Maker-B", productName: "Beta", sku: "RD-B", materialFamily: "PETG", colorName: "Blue", diameterMm: 2.85 }),
  );
  cId = createProfile(profile({ manufacturer: "Maker-A", productName: "Gamma", sku: "RD-C", colorName: "red" }));
  demoId = createProfile(profile({ manufacturer: "Maker-Demo", productName: "Delta", sku: "RD-D", colorName: "Green" }));
  getDb().update(schema.materialProfiles).set({ isDemo: true }).where(eq(schema.materialProfiles.id, demoId)).run();
  addSpool(aId, { ...noSpool, status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured" });
  addSpool(aId, { ...noSpool, status: "sealed", initialWeightG: 1000 });
  addSpool(bId, { ...noSpool, status: "empty", initialWeightG: 1000, remainingG: 0, remainingOrigin: "measured" });
  addNote(aId, { body: "Prints well at 215", notedAt: "2026-08-01" });
  addSource(aId, {
    url: "https://example.org/a",
    title: "Maker page",
    sourceType: "manufacturer",
    retrievedAt: null,
    fields: ["sku"],
    excerpt: null,
  });
  getDb()
    .insert(schema.documents)
    .values({
      profileId: aId,
      kind: "tds",
      originalName: "datasheet.pdf",
      storedName: "stored-secret-name.bin",
      mime: "application/pdf",
      sizeBytes: 1234,
    })
    .run();
});

const ids = (v: Page<Row>) => v.items.map((r) => r.id);

describe("profile_list", () => {
  it("lists the profiles with the stock fields of the catalogue page", async () => {
    const v = await okOf<Page<Row>>("profile_list", { sort: "name" });
    expect(v).toMatchObject({ total: 4, offset: 0, limit: 50, has_more: false });
    const a = v.items.find((r) => r.id === aId)!;
    expect(a).toMatchObject({
      manufacturer: "Maker-A",
      productName: "Alpha",
      materialFamily: "PLA",
      colorName: "Red",
      isDemo: false,
      activeCount: 2,
      stockG: 1400,
      spoolCounts: { sealed: 1, open: 1, empty: 0, discarded: 0 },
    });
    expect(v.items.find((r) => r.id === demoId)!.isDemo).toBe(true);
  });

  it("cuts a window: limit, offset, the total and has_more", async () => {
    const first = await okOf<Page<Row>>("profile_list", { sort: "name", limit: 2 });
    expect(first).toMatchObject({ total: 4, offset: 0, limit: 2, has_more: true });
    expect(first.items).toHaveLength(2);
    const last = await okOf<Page<Row>>("profile_list", { sort: "name", limit: 2, offset: 2 });
    expect(last).toMatchObject({ total: 4, offset: 2, limit: 2, has_more: false });
    expect([...ids(first), ...ids(last)].sort()).toEqual([aId, bId, cId, demoId].sort());
    expect((await okOf<Page<Row>>("profile_list", { offset: 10 })).items).toEqual([]);
  });

  it("filters like the catalogue page: maker, family, colour (case blind), diameter, status, demo", async () => {
    expect(ids(await okOf("profile_list", { manufacturer: "Maker-A", sort: "name" }))).toEqual([aId, cId]);
    expect(ids(await okOf("profile_list", { family: "PETG" }))).toEqual([bId]);
    expect(ids(await okOf("profile_list", { color: "RED", sort: "name" }))).toEqual([aId, cId]);
    expect(ids(await okOf("profile_list", { diameter: "2.85" }))).toEqual([bId]);
    expect(ids(await okOf("profile_list", { status: "open" }))).toEqual([aId]);
    expect(ids(await okOf("profile_list", { status: "none", sort: "name" }))).toEqual([cId, demoId]);
    expect(ids(await okOf("profile_list", { hide_demo: true, sort: "name" }))).toEqual([aId, cId, bId]);
    const found = await okOf<Page<Row>>("profile_list", { q: "Beta" });
    expect(found.total).toBe(1);
    expect(found.items[0]!.id).toBe(bId);
  });

  it("sorts by name and by stock", async () => {
    expect(ids(await okOf("profile_list", { sort: "name" }))).toEqual([aId, cId, bId, demoId]);
    expect((await okOf<Page<Row>>("profile_list", { sort: "stock_desc" })).items[0]!.id).toBe(aId);
  });

  it("refuses a limit out of range, a bad sort, a bad status and a negative offset", async () => {
    for (const bad of [
      { limit: 0 },
      { limit: 201 },
      { limit: 1.5 },
      { offset: -1 },
      { sort: "random" },
      { status: "lost" },
      { chamber: "maybe" },
    ]) {
      expect(await codeOf("profile_list", bad)).toBe("invalid_input");
    }
    expect((await okOf<Page<Row>>("profile_list", { limit: 200 })).limit).toBe(200);
  });
});

describe("profile_get", () => {
  type Full = {
    id: number;
    fields: Record<string, unknown>;
    origins: Record<string, string>;
    notes: { body: string }[];
    sources: { title: string; fields: string[] }[];
    documents: Record<string, unknown>[];
    spools: { code: string; status: string }[];
    auditTrail: { action: string; source: string; actor: string | null }[];
  };

  it("returns the fields by their snake_case names, and the sections of the page", async () => {
    const v = await okOf<Full>("profile_get", { profile_id: aId });
    expect(v.id).toBe(aId);
    expect(v.fields).toMatchObject({
      manufacturer: "Maker-A",
      product_name: "Alpha",
      material_family: "PLA",
      diameter_mm: 1.75,
      effect: "silk",
    });
    expect(v.fields.nozzle_temp_min_c).toBeNull();
    expect(v.notes.map((n) => n.body)).toEqual(["Prints well at 215"]);
    expect(v.sources).toMatchObject([{ title: "Maker page", fields: ["sku"] }]);
    expect(v.spools).toHaveLength(2);
    // a spool is named by its code only: the keys are exactly code and status, so the database id is not given out under any name
    expect(v.spools.map((s) => Object.keys(s).sort())).toEqual([
      ["code", "status"],
      ["code", "status"],
    ]);
    expect(v.auditTrail.map((e) => e.action)).toContain("note-add");
    expect(v.auditTrail.every((e) => e.source === "ui" && e.actor === null)).toBe(true);
  });

  it("names a document without its stored file name or any path", async () => {
    const v = await okOf<Full>("profile_get", { profile_id: aId });
    expect(v.documents).toEqual([
      {
        id: expect.any(Number),
        kind: "tds",
        name: "datasheet.pdf",
        mime: "application/pdf",
        sizeBytes: 1234,
        createdAt: expect.any(String),
      },
    ]);
    expect(JSON.stringify(v)).not.toContain("stored-secret-name");
  });

  it("is not_found for an unknown id and invalid_input for a bad one", async () => {
    expect(await codeOf("profile_get", { profile_id: 999999 })).toBe("not_found");
    expect(await keyOf("profile_get", { profile_id: 999999 })).toBe("profile.error.notFound");
    for (const bad of [{}, { profile_id: 0 }, { profile_id: -1 }, { profile_id: 1.5 }, { profile_id: "1" }]) {
      expect(await codeOf("profile_get", bad)).toBe("invalid_input");
    }
  });
});

describe("profile_field_values", () => {
  it("lists the values of the owner's profiles, the demo profiles left out", async () => {
    const v = await okOf<Page<string>>("profile_field_values", { field: "manufacturer" });
    expect(v.items).toEqual(["Maker-A", "Maker-B"]);
    expect(v).toMatchObject({ total: 2, offset: 0, limit: 50, has_more: false });
    expect(v.items).not.toContain("Maker-Demo");
  });

  it("counts spellings that differ only in case as one, in the most used spelling", async () => {
    const v = await okOf<Page<string>>("profile_field_values", { field: "color_name" });
    expect(v.items).toEqual(["Red", "Blue"].sort((x, y) => (x === "Red" ? -1 : y === "Red" ? 1 : 0)));
    expect(v.total).toBe(2);
  });

  it("pages the values and refuses a field that is not offered", async () => {
    const v = await okOf<Page<string>>("profile_field_values", { field: "manufacturer", limit: 1 });
    expect(v).toMatchObject({ total: 2, limit: 1, has_more: true, items: ["Maker-A"] });
    // the offset skips the most used ones: the next page, the last one and a page past the end
    const second = await okOf<Page<string>>("profile_field_values", { field: "manufacturer", limit: 1, offset: 1 });
    expect(second).toMatchObject({ total: 2, offset: 1, limit: 1, has_more: false, items: ["Maker-B"] });
    const skipped = await okOf<Page<string>>("profile_field_values", { field: "manufacturer", offset: 1 });
    expect(skipped).toMatchObject({ total: 2, offset: 1, has_more: false, items: ["Maker-B"] });
    const past = await okOf<Page<string>>("profile_field_values", { field: "manufacturer", offset: 2 });
    expect(past).toMatchObject({ total: 2, offset: 2, has_more: false, items: [] });
    expect(await codeOf("profile_field_values", { field: "manufacturer", offset: -1 })).toBe("invalid_input");
    expect(await codeOf("profile_field_values", { field: "net_weight_g" })).toBe("invalid_input");
    expect(await codeOf("profile_field_values", { field: "nope" })).toBe("invalid_input");
    expect(await codeOf("profile_field_values", {})).toBe("invalid_input");
    expect(await codeOf("profile_field_values", { field: "manufacturer", limit: 201 })).toBe("invalid_input");
  });
});

describe("the profile reads write nothing", () => {
  it("the database is the same after every read, with the inputs the tests use", async () => {
    const before = dump();
    for (const [name, input] of [
      ["profile_list", {}],
      ["profile_list", { q: "Beta", limit: 1, offset: 0, sort: "stock_asc", status: "low", hide_demo: true }],
      ["profile_get", { profile_id: aId }],
      ["profile_get", { profile_id: 999999 }],
      ["profile_field_values", { field: "manufacturer" }],
    ] as const) {
      await read(name, input);
    }
    expect(dump()).toBe(before);
  });
});
