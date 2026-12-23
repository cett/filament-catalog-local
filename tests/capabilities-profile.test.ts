import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  addNoteAction,
  addSourceAction,
  deleteNoteAction,
  deletePrintProfileAction,
  deleteProfileAction,
  deleteSourceAction,
  savePrintProfileAction,
  saveProfileAction,
} from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { createProfile, getProfile, parseSettingsText, savePrintProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { noSpool, profileState } from "./capabilities-helpers";
import { profile } from "./helpers";

// PARITY of the profile capabilities with the server actions, the way the spool and print tests do it: the same scenario through
// the form action and through the capability, on twins, and the stored state must be identical. The update entries also carry
// the write rule: a field that is not in the call never changes.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const call = (name: string, input: unknown) => execute(getCapability(name)!, input, ctx);
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (m) return m[1];
    throw e;
  }
  throw new Error("the action did not redirect");
}
const flash = (url: string, kind: "ok" | "err") => {
  const m = new RegExp(`[?&]${kind}=([^&#]*)`).exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};
type Result = Awaited<ReturnType<typeof call>>;
const ok = (r: Result) => {
  expect(r.ok).toBe(true);
  return (r as { ok: true; value: unknown }).value;
};
const fail = (r: Result) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string; details?: unknown } }).error;
};

/** The per-field problems of an invalid_input answer. */
const items = (e: { details?: unknown }) => e.details as { path: string; message: string }[];

let seq = 0;
/** A profile no other test can match: its own manufacturer and sku. */
const fresh = (over: Parameters<typeof profile>[0] = {}) => {
  const n = ++seq;
  return createProfile(profile({ manufacturer: `Maker${n}`, productName: `Line${n}`, sku: `PC-${n}`, ...over }));
};
/** A profile with the same names as `a` (the audit text and the stored row carry them), but its own sku. */
const twinOf = (a: number, over: Parameters<typeof profile>[0] = {}) =>
  fresh({ manufacturer: String(rowOf(a).manufacturer), productName: String(rowOf(a).productName), ...over });
const profileCount = () => getDb().select().from(schema.materialProfiles).all().length;
const rowOf = (id: number) => getProfile(id) as unknown as Record<string, unknown>;
/** Every stored column of a profile except the timestamp the writer moves. */
const columnsOf = (id: number) => Object.fromEntries(Object.entries(rowOf(id)).filter(([key]) => key !== "updatedAt"));

/** The form of the edit page with the stored value of every field: what the browser sends back when only one field is changed. */
function fullForm(id: number, over: Record<string, string>): FormData {
  const row = rowOf(id);
  const o: Record<string, string> = { id: String(id) };
  for (const [k, v] of Object.entries(row)) if (typeof v === "string" || typeof v === "number") o[`f.${k}`] = String(v);
  return form({ ...o, ...over });
}

// ---- profile_create ----------------------------------------------------------------------------------------------

describe("profile_create", () => {
  const specs = [{ key: "density", label: "Density", value: 1.24, unit: "g/cm3", origin: "manufacturer" }];

  it("stores the same profile, origins and technical data as the form", async () => {
    const url = await redirectOf(() =>
      saveProfileAction(
        { errors: [] },
        form({
          "f.manufacturer": "Acme",
          "f.productName": "Prime",
          "f.materialFamily": "PLA",
          "f.sku": "PC-A",
          "f.diameterMm": "1,75",
          "f.tags": "b, a",
          "f.abrasive": "no",
          "o.diameterMm": "manufacturer",
          specs: JSON.stringify(specs),
        }),
      ),
    );
    const formId = Number(/\/filaments\/(\d+)/.exec(url)![1]);
    const r = ok(
      await call("profile_create", {
        manufacturer: "Acme",
        product_name: "Prime",
        material_family: "PLA",
        sku: "PC-B",
        diameter_mm: 1.75,
        tags: "b, a",
        abrasive: false,
        origins: { diameter_mm: "manufacturer" },
        specs,
      }),
    ) as { id: number };
    expect(profileState(r.id)).toEqual(profileState(formId));
    expect(profileState(r.id).origins).toEqual(["diameterMm:manufacturer"]);
    expect(profileState(r.id).specs).toHaveLength(1);
  });

  it("refuses a missing required field, a field the profile does not have and an out-of-range number, and stores nothing", async () => {
    const before = profileCount();
    const base = { manufacturer: "Acme", product_name: "Prime", material_family: "PLA" };
    expect(fail(await call("profile_create", { manufacturer: "Acme", material_family: "PLA" })).code).toBe("invalid_input");
    expect(fail(await call("profile_create", { ...base, colour_name: "Black" })).code).toBe("invalid_input");
    const range = fail(await call("profile_create", { ...base, diameter_mm: 9 }));
    expect(range.code).toBe("invalid_input");
    expect(items(range)[0].path).toBe("diameter_mm");
    expect(fail(await call("profile_create", { ...base, material_family: "Wood" })).code).toBe("invalid_input");
    expect(profileCount()).toBe(before);
  });

  it("gives the form's own message for a rule only the domain knows (a datasheet address that is not http)", async () => {
    const before = profileCount();
    const formState = await saveProfileAction(
      { errors: [] },
      form({ "f.manufacturer": "Acme", "f.productName": "Prime", "f.materialFamily": "PLA", "f.datasheetUrl": "ftp://x" }),
    );
    const e = fail(
      await call("profile_create", { manufacturer: "Acme", product_name: "Prime", material_family: "PLA", datasheet_url: "ftp://x" }),
    );
    expect(e.code).toBe("invalid_input");
    expect(formState.errors.length).toBeGreaterThan(0);
    expect(items(e).map((d) => d.message)).toEqual(formState.errors);
    expect(profileCount()).toBe(before);
  });

  it("gives the form's single message for a bad technical-data row", async () => {
    const bad = [{ key: " ", label: "Density", value: 1 }];
    const formState = await saveProfileAction(
      { errors: [] },
      form({ "f.manufacturer": "Acme", "f.productName": "Prime", "f.materialFamily": "PLA", specs: JSON.stringify(bad) }),
    );
    const e = fail(await call("profile_create", { manufacturer: "Acme", product_name: "Prime", material_family: "PLA", specs: bad }));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toBe(formState.errors[0]);
    expect(formState.errors).toEqual(["One of the technical data rows is invalid (key, name and value are required)."]);
    expect(e.details).toEqual({ key: "profile.error.invalidSpecs" });
  });
});

// ---- profile_create_from_catalog ---------------------------------------------------------------------------------

describe("profile_create_from_catalog", () => {
  const catalog = {
    catalog_id: "acme:prime:black",
    catalog_title: "SpoolmanDB: Acme, Prime",
    catalog_retrieved_at: "2026-12-01T10:00:00Z",
  };

  it("stores the same profile as the catalogue form and the catalogue as a source of the claimed fields", async () => {
    const url = await redirectOf(() =>
      saveProfileAction(
        { errors: [] },
        form({
          "f.manufacturer": "CatA",
          "f.productName": "Prime",
          "f.materialFamily": "PLA",
          "f.sku": "CT-A",
          "f.colorName": "Black",
          "o.colorName": "secondary",
          catalogId: catalog.catalog_id,
          catalogTitle: catalog.catalog_title,
          catalogRetrievedAt: catalog.catalog_retrieved_at,
        }),
      ),
    );
    const formId = Number(/\/filaments\/(\d+)/.exec(url)![1]);
    const r = ok(
      await call("profile_create_from_catalog", {
        manufacturer: "CatB",
        product_name: "Prime",
        material_family: "PLA",
        sku: "CT-B",
        color_name: "Black",
        origins: { color_name: "secondary" },
        ...catalog,
      }),
    ) as { id: number };
    const a = profileState(formId);
    const b = profileState(r.id);
    // the two differ only in the manufacturer (the "already there" rule would refuse a second identical entry)
    expect({ ...b, profile: { ...b.profile, manufacturer: "x" }, audit: [] }).toEqual({
      ...a,
      profile: { ...a.profile, manufacturer: "x" },
      audit: [],
    });
    expect(b.sources).toHaveLength(1);
    expect(b.sources[0]).toMatchObject({ title: catalog.catalog_title, sourceType: "secondary" });
    expect(b.audit.map((x) => x.action)).toEqual(a.audit.map((x) => x.action));
  });

  it("refuses an entry the app already has, names it, and stores nothing", async () => {
    const id = fresh({ manufacturer: "Dup", productName: "Twice", sku: "DUP-1" });
    const before = profileCount();
    const e = fail(
      await call("profile_create_from_catalog", {
        manufacturer: "Dup",
        product_name: "Twice",
        material_family: "PLA",
        sku: "DUP-1",
        ...catalog,
      }),
    );
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("Dup");
    expect(profileCount()).toBe(before);
    expect(id).toBeGreaterThan(0);
  });

  it("refuses a catalogue id of a shape no entry has", async () => {
    const e = fail(
      await call("profile_create_from_catalog", {
        manufacturer: "Z",
        product_name: "Z",
        material_family: "PLA",
        ...catalog,
        catalog_id: "has space",
      }),
    );
    expect(e.code).toBe("invalid_input");
    expect(items(e)[0].path).toBe("catalog_id");
  });
});

// ---- profile_update (field-partial) ------------------------------------------------------------------------------

describe("profile_update", () => {
  it("writes what the form writes when the form sends every field unchanged but one: same stored state and audit line", async () => {
    const a = fresh({ colorName: "Black", brand: "Own", diameterMm: 1.75 });
    const b = twinOf(a, { colorName: "Black", brand: "Own", diameterMm: 1.75 });
    await redirectOf(() => saveProfileAction({ errors: [] }, fullForm(a, { "f.colorName": "Red" })));
    ok(await call("profile_update", { profile_id: b, color_name: "Red" }));
    expect(profileState(b)).toEqual(profileState(a));
    expect(profileState(b).audit.at(-1)?.summary).toContain("Colour name");
  });

  it("leaves every field that is not in the call, and every origin, as stored", async () => {
    const id = fresh({ colorName: "Black", brand: "Own", netWeightG: 750, description: "kept", tags: "x, y" });
    ok(await call("profile_update", { profile_id: id, origins: { net_weight_g: "seller", brand: "own" } }));
    const before = columnsOf(id);
    const originsBefore = profileState(id).origins;
    expect(originsBefore).toEqual(["brand:own", "netWeightG:seller"]);
    ok(await call("profile_update", { profile_id: id, color_name: "Red" }));
    expect(columnsOf(id)).toEqual({ ...before, colorName: "Red" });
    expect(profileState(id).origins).toEqual(originsBefore);
  });

  it("empties a field only with an explicit null, and the emptied field loses its origin", async () => {
    const id = fresh({ brand: "Own", netWeightG: 750 });
    ok(await call("profile_update", { profile_id: id, origins: { brand: "own" } }));
    ok(await call("profile_update", { profile_id: id, brand: null }));
    expect(rowOf(id).brand).toBeNull();
    expect(rowOf(id).netWeightG).toBe(750);
    expect(profileState(id).origins).toEqual([]);
  });

  it("does not read an empty text as 'leave it': the empty text clears like the form's blank, the missing field stays", async () => {
    const id = fresh({ brand: "Own", colorName: "Black" });
    ok(await call("profile_update", { profile_id: id, brand: "" }));
    expect(rowOf(id).brand).toBeNull();
    expect(rowOf(id).colorName).toBe("Black");
  });

  it("cannot empty a required field, with null or an empty text, and nothing changes", async () => {
    const id = fresh();
    const before = columnsOf(id);
    expect(fail(await call("profile_update", { profile_id: id, manufacturer: null })).code).toBe("invalid_input");
    expect(fail(await call("profile_update", { profile_id: id, product_name: "" })).code).toBe("invalid_input");
    expect(columnsOf(id)).toEqual(before);
  });

  it("changes nothing at all when the call has no field: no write, no audit line", async () => {
    const id = fresh();
    const before = profileState(id);
    const cols = columnsOf(id);
    ok(await call("profile_update", { profile_id: id }));
    expect(profileState(id)).toEqual(before);
    expect(columnsOf(id)).toEqual(cols);
  });

  it("refuses a bad value of one field without writing the others of the same call", async () => {
    const id = fresh({ colorName: "Black" });
    const before = columnsOf(id);
    const e = fail(await call("profile_update", { profile_id: id, color_name: "Red", datasheet_url: "ftp://x" }));
    expect(e.code).toBe("invalid_input");
    expect(columnsOf(id)).toEqual(before);
  });

  it("sets the origin against the value the field holds, and clears it with null", async () => {
    const id = fresh({ colorName: "Black" });
    ok(await call("profile_update", { profile_id: id, origins: { color_name: "seller" } }));
    expect(profileState(id).origins).toEqual(["colorName:seller"]);
    ok(await call("profile_update", { profile_id: id, origins: { color_name: null } }));
    expect(profileState(id).origins).toEqual([]);
    // an origin for a field that holds no value is not stored
    ok(await call("profile_update", { profile_id: id, origins: { effect: "own" } }));
    expect(profileState(id).origins).toEqual([]);
  });

  it("leaves the technical data alone when specs is not in the call, replaces it when given, and empties it only with an empty list", async () => {
    const id = fresh();
    ok(await call("profile_update", { profile_id: id, specs: [{ key: "density", label: "Density", value: 1.2 }] }));
    ok(await call("profile_update", { profile_id: id, color_name: "Red" }));
    expect(profileState(id).specs).toHaveLength(1);
    ok(
      await call("profile_update", {
        profile_id: id,
        specs: [
          { key: "hdt", label: "HDT", value: 55 },
          { key: "vicat", label: "Vicat", value: 60 },
        ],
      }),
    );
    expect(profileState(id).specs.map((s) => s.key)).toEqual(["hdt", "vicat"]);
    ok(await call("profile_update", { profile_id: id, specs: [] }));
    expect(profileState(id).specs).toEqual([]);
  });

  it("is the same call twice: the second finds nothing to change", async () => {
    const id = fresh();
    ok(await call("profile_update", { profile_id: id, color_name: "Red" }));
    const once = profileState(id);
    ok(await call("profile_update", { profile_id: id, color_name: "Red" }));
    expect(profileState(id)).toEqual(once);
  });

  it("says not found for a profile that is not there, and refuses a field the profile does not have", async () => {
    expect(fail(await call("profile_update", { profile_id: 999999, color_name: "Red" })).code).toBe("not_found");
    expect(fail(await call("profile_update", { profile_id: fresh(), colour_name: "Red" })).code).toBe("invalid_input");
  });
});

// ---- profile_delete ----------------------------------------------------------------------------------------------

describe("profile_delete", () => {
  it("asks for confirm first and deletes nothing without it", async () => {
    const id = fresh();
    const e = fail(await call("profile_delete", { profile_id: id }));
    expect(e.code).toBe("confirm_required");
    expect(getProfile(id)).toBeTruthy();
  });

  it("removes the profile with the same audit line as the delete button", async () => {
    const a = fresh({ manufacturer: "DelCo", productName: "Same" });
    const b = fresh({ manufacturer: "DelCo", productName: "Same" });
    await redirectOf(() => deleteProfileAction(form({ id: String(a) })));
    ok(await call("profile_delete", { profile_id: b, confirm: true }));
    expect(getProfile(b)).toBeUndefined();
    expect(profileState(b).audit).toEqual(profileState(a).audit);
  });

  it("refuses a profile that still has stock with the form's message and keeps it", async () => {
    const id = fresh();
    addSpool(id, { ...noSpool, initialWeightG: 1000 });
    const url = await redirectOf(() => deleteProfileAction(form({ id: String(id) })));
    const e = fail(await call("profile_delete", { profile_id: id, confirm: true }));
    expect(e.code).toBe("conflict");
    expect(e.message).toBe(flash(url, "err"));
    expect(getProfile(id)).toBeTruthy();
  });

  it("says not found for a profile that is not there", async () => {
    expect(fail(await call("profile_delete", { profile_id: 999999, confirm: true })).code).toBe("not_found");
  });
});

// ---- notes -------------------------------------------------------------------------------------------------------

describe("profile_note_add and profile_note_delete", () => {
  it("adds the same note as the form, dated today when no date is given", async () => {
    const a = fresh();
    const b = twinOf(a);
    await redirectOf(() => addNoteAction(form({ profileId: String(a), body: "Dries well" })));
    ok(await call("profile_note_add", { profile_id: b, body: "Dries well" }));
    expect(profileState(b).notes).toEqual(profileState(a).notes);
    expect(profileState(b).notes).toHaveLength(1);
  });

  it("refuses an empty note, and a profile that is not there is not found (no foreign-key fault)", async () => {
    const id = fresh();
    expect(fail(await call("profile_note_add", { profile_id: id, body: "   " })).code).toBe("invalid_input");
    expect(fail(await call("profile_note_add", { profile_id: 999999, body: "x" })).code).toBe("not_found");
    expect(profileState(id).notes).toEqual([]);
  });

  it("deletes only the named note of that profile, after confirm", async () => {
    const a = fresh();
    const other = fresh();
    ok(await call("profile_note_add", { profile_id: a, body: "one" }));
    ok(await call("profile_note_add", { profile_id: a, body: "two" }));
    ok(await call("profile_note_add", { profile_id: other, body: "elsewhere" }));
    const rows = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, a)).all();
    const otherNote = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, other)).get()!;
    expect(fail(await call("profile_note_delete", { profile_id: a, note_id: rows[0].id })).code).toBe("confirm_required");
    // a note id of another profile is not found, and the note stays
    expect(fail(await call("profile_note_delete", { profile_id: a, note_id: otherNote.id, confirm: true })).code).toBe("not_found");
    expect(getDb().select().from(schema.notes).where(eq(schema.notes.id, otherNote.id)).get()).toBeTruthy();
    ok(await call("profile_note_delete", { profile_id: a, note_id: rows[0].id, confirm: true }));
    expect(profileState(a).notes.map((n) => n.body)).toEqual(["two"]);
  });

  it("deletes like the delete button", async () => {
    const a = fresh();
    const b = twinOf(a);
    ok(await call("profile_note_add", { profile_id: a, body: "gone" }));
    ok(await call("profile_note_add", { profile_id: b, body: "gone" }));
    const na = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, a)).get()!;
    const nb = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, b)).get()!;
    await redirectOf(() => deleteNoteAction(form({ profileId: String(a), noteId: String(na.id) })));
    ok(await call("profile_note_delete", { profile_id: b, note_id: nb.id, confirm: true }));
    expect(profileState(b)).toEqual(profileState(a));
  });
});

// ---- sources -----------------------------------------------------------------------------------------------------

describe("profile_source_add and profile_source_delete", () => {
  const src = {
    url: "https://example.com/datasheet",
    title: "Datasheet",
    source_type: "manufacturer",
    retrieved_at: "2026-12-01",
    excerpt: "PLA, 1.75",
  };

  it("adds the same source as the form, with its field list", async () => {
    const a = fresh();
    const b = twinOf(a);
    await redirectOf(() =>
      addSourceAction(
        form({
          profileId: String(a),
          url: src.url,
          title: src.title,
          sourceType: src.source_type,
          retrievedAt: src.retrieved_at,
          excerpt: src.excerpt,
          fields: "colorName, brand",
        }),
      ),
    );
    const r = ok(await call("profile_source_add", { profile_id: b, ...src, fields: ["colorName", "brand"] })) as { id: number };
    expect(r.id).toBeGreaterThan(0);
    expect(profileState(b).sources).toEqual(profileState(a).sources);
    expect(profileState(b).sources).toHaveLength(1);
  });

  it("refuses an address that is not http, an unknown type and a profile that is not there", async () => {
    const id = fresh();
    expect(fail(await call("profile_source_add", { profile_id: id, ...src, url: "ftp://x" })).code).toBe("invalid_input");
    expect(fail(await call("profile_source_add", { profile_id: id, ...src, source_type: "rumour" })).code).toBe("invalid_input");
    expect(fail(await call("profile_source_add", { profile_id: 999999, ...src })).code).toBe("not_found");
    expect(profileState(id).sources).toEqual([]);
  });

  it("deletes only the named source of that profile, after confirm, like the delete button", async () => {
    const a = fresh();
    const b = twinOf(a);
    const other = fresh();
    for (const p of [a, b, other]) ok(await call("profile_source_add", { profile_id: p, ...src }));
    const idOf = (p: number) => getDb().select().from(schema.sources).where(eq(schema.sources.profileId, p)).get()!.id;
    expect(fail(await call("profile_source_delete", { profile_id: b, source_id: idOf(b) })).code).toBe("confirm_required");
    expect(fail(await call("profile_source_delete", { profile_id: b, source_id: idOf(other), confirm: true })).code).toBe("not_found");
    expect(profileState(other).sources).toHaveLength(1);
    await redirectOf(() => deleteSourceAction(form({ profileId: String(a), sourceId: String(idOf(a)) })));
    ok(await call("profile_source_delete", { profile_id: b, source_id: idOf(b), confirm: true }));
    expect(profileState(b)).toEqual(profileState(a));
  });
});

// ---- print profiles ----------------------------------------------------------------------------------------------

describe("profile_print_profile_add, profile_print_profile_update and profile_print_profile_delete", () => {
  const rows = [
    { key: "layer_height", value: 0.2 },
    { key: "supports", value: "tree" },
  ];

  it("adds the same print profile as the form, the settings as rows or as text", async () => {
    const a = fresh();
    const b = twinOf(a);
    await redirectOf(() =>
      savePrintProfileAction(
        form({
          profileId: String(a),
          name: "Draft",
          slicer: "Slicer X",
          printer: "Printer 1",
          nozzleDiameterMm: "0,4",
          nozzleMaterial: "brass",
          version: "2.1",
          notes: "fast",
          origin: "own",
          settings: "layer_height: 0.2\nsupports: tree",
        }),
      ),
    );
    ok(
      await call("profile_print_profile_add", {
        profile_id: b,
        name: "Draft",
        slicer: "Slicer X",
        printer: "Printer 1",
        nozzle_diameter_mm: 0.4,
        nozzle_material: "brass",
        version: "2.1",
        notes: "fast",
        origin: "own",
        settings: rows,
      }),
    );
    expect(profileState(b)).toEqual(profileState(a));
    expect(parseSettingsText("layer_height: 0.2\nsupports: tree")).toEqual({ layer_height: 0.2, supports: "tree" });
  });

  it("refuses a missing name, a nozzle out of range, a repeated setting key and a profile that is not there", async () => {
    const id = fresh();
    expect(fail(await call("profile_print_profile_add", { profile_id: id })).code).toBe("invalid_input");
    expect(fail(await call("profile_print_profile_add", { profile_id: id, name: "X", nozzle_diameter_mm: 5 })).code).toBe("invalid_input");
    expect(
      fail(
        await call("profile_print_profile_add", {
          profile_id: id,
          name: "X",
          settings: [
            { key: "a", value: 1 },
            { key: "a", value: 2 },
          ],
        }),
      ).code,
    ).toBe("invalid_input");
    expect(fail(await call("profile_print_profile_add", { profile_id: 999999, name: "X" })).code).toBe("not_found");
    expect(profileState(id).printProfiles).toEqual([]);
  });

  it("changes only the fields in the call and leaves the others, and the settings, as stored", async () => {
    const id = fresh();
    const pp = savePrintProfile(id, {
      name: "Base",
      slicer: "Slicer X",
      printer: "Printer 1",
      nozzleDiameterMm: "0.4",
      nozzleMaterial: "brass",
      version: "2.1",
      notes: "fast",
      origin: "manufacturer",
      settings: { layer_height: 0.2 },
    });
    const stored = () => getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.id, pp)).get()!;
    const before = stored();
    ok(await call("profile_print_profile_update", { profile_id: id, print_profile_id: pp, printer: "Printer 2" }));
    const after = stored();
    expect({ ...after, updatedAt: "", printer: "" }).toEqual({ ...before, updatedAt: "", printer: "" });
    expect(after.printer).toBe("Printer 2");
  });

  it("empties a field only with null and cannot empty the name; the settings are not in the call, so they stay", async () => {
    const id = fresh();
    const pp = savePrintProfile(id, {
      name: "Base",
      slicer: "Slicer X",
      printer: null,
      nozzleDiameterMm: "",
      nozzleMaterial: "",
      version: "",
      notes: "",
      origin: "own",
      settings: { a: 1 },
    });
    const stored = () => getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.id, pp)).get()!;
    ok(await call("profile_print_profile_update", { profile_id: id, print_profile_id: pp, slicer: null }));
    expect(stored().slicer).toBeNull();
    expect(stored().settings).toEqual({ a: 1 });
    expect(fail(await call("profile_print_profile_update", { profile_id: id, print_profile_id: pp, name: "" })).code).toBe("invalid_input");
    expect(fail(await call("profile_print_profile_update", { profile_id: id, print_profile_id: pp, name: null })).code).toBe(
      "invalid_input",
    );
    expect(stored().name).toBe("Base");
  });

  describe("the settings of an update are merged key by key", () => {
    const withSettings = (settings: Record<string, string | number>) => {
      const id = fresh();
      const pp = savePrintProfile(id, {
        name: "Base",
        slicer: "Slicer X",
        printer: "",
        nozzleDiameterMm: "",
        nozzleMaterial: "",
        version: "",
        notes: "",
        origin: "own",
        settings,
      });
      const stored = () => getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.id, pp)).get()!;
      const update = (settings: unknown) => call("profile_print_profile_update", { profile_id: id, print_profile_id: pp, settings });
      return { id, pp, stored, update };
    };

    it("writes the keys given, keeps the others and adds a new one", async () => {
      const t = withSettings({ layer_height: 0.2, supports: "tree", infill: 15 });
      ok(
        await t.update([
          { key: "layer_height", value: 0.12 },
          { key: "walls", value: 3 },
        ]),
      );
      expect(t.stored().settings).toEqual({ layer_height: 0.12, supports: "tree", infill: 15, walls: 3 });
    });

    it("removes a key given as null, ignores a null for a key that is not there, and leaves the rest", async () => {
      const t = withSettings({ a: 1, b: "x", c: 3 });
      ok(
        await t.update([
          { key: "b", value: null },
          { key: "never_there", value: null },
        ]),
      );
      expect(t.stored().settings).toEqual({ a: 1, c: 3 });
    });

    it("an empty row list changes nothing, and a call without settings leaves them alone", async () => {
      const t = withSettings({ a: 1 });
      ok(await t.update([]));
      expect(t.stored().settings).toEqual({ a: 1 });
      ok(await call("profile_print_profile_update", { profile_id: t.id, print_profile_id: t.pp, version: "2" }));
      expect(t.stored().settings).toEqual({ a: 1 });
      expect(t.stored().version).toBe("2");
    });

    it("refuses a repeated key and a value over the limit, and stores nothing of the call", async () => {
      const t = withSettings({ a: 1 });
      expect(
        fail(
          await t.update([
            { key: "a", value: 2 },
            { key: "a", value: 3 },
          ]),
        ).code,
      ).toBe("invalid_input");
      expect(fail(await t.update([{ key: "b", value: "x".repeat(301) }])).code).toBe("invalid_input");
      expect(
        fail(
          await call("profile_print_profile_update", {
            profile_id: t.id,
            print_profile_id: t.pp,
            version: "9",
            settings: [{ key: "b", value: "x".repeat(301) }],
          }),
        ).code,
      ).toBe("invalid_input");
      expect(t.stored().settings).toEqual({ a: 1 });
      expect(t.stored().version).not.toBe("9");
    });

    it("is not how a create reads settings: a create takes values only, a null there is refused", async () => {
      const t = withSettings({});
      expect(
        fail(await call("profile_print_profile_add", { profile_id: t.id, name: "N", settings: [{ key: "a", value: null }] })).code,
      ).toBe("invalid_input");
    });
  });

  it("does not find a print profile through another profile, for an update or a delete", async () => {
    const owner = fresh();
    const stranger = fresh();
    const pp = savePrintProfile(owner, {
      name: "Mine",
      slicer: "",
      printer: "",
      nozzleDiameterMm: "",
      nozzleMaterial: "",
      version: "",
      notes: "",
      origin: "own",
      settings: {},
    });
    expect(fail(await call("profile_print_profile_update", { profile_id: stranger, print_profile_id: pp, name: "Stolen" })).code).toBe(
      "not_found",
    );
    expect(fail(await call("profile_print_profile_delete", { profile_id: stranger, print_profile_id: pp, confirm: true })).code).toBe(
      "not_found",
    );
    expect(profileState(owner).printProfiles).toHaveLength(1);
    expect(profileState(owner).printProfiles[0]).toMatchObject({ name: "Mine" });
  });

  it("deletes after confirm, like the delete button", async () => {
    const a = fresh();
    const b = twinOf(a);
    const mk = (p: number) =>
      savePrintProfile(p, {
        name: "Gone",
        slicer: "",
        printer: "",
        nozzleDiameterMm: "",
        nozzleMaterial: "",
        version: "",
        notes: "",
        origin: "own",
        settings: {},
      });
    const pa = mk(a);
    const pb = mk(b);
    expect(fail(await call("profile_print_profile_delete", { profile_id: b, print_profile_id: pb })).code).toBe("confirm_required");
    await redirectOf(() => deletePrintProfileAction(form({ profileId: String(a), printProfileId: String(pa) })));
    ok(await call("profile_print_profile_delete", { profile_id: b, print_profile_id: pb, confirm: true }));
    expect(profileState(b).printProfiles).toEqual([]);
    expect(profileState(b).printProfiles).toEqual(profileState(a).printProfiles);
  });
});
