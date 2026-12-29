import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { exportJson, exportProfilesCsv } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { DRYING_SETTING_KEYS } from "@/lib/drying-thresholds";
import { dump } from "./capabilities-read-helpers";
import { newSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The text of a confirm_required answer: what the call would remove, by NAME and by COUNT. Each destructive capability is asked
// without confirm over a known set of rows; the text must carry the name and the numbers, the call must change nothing (no row,
// no audit line), and an entity that is not there, or a value that cannot be read, gives the plain text and never an error.

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };

/** Calls a registered capability as an agent would; a setup call that is refused throws. */
async function run(name: string, input: unknown = {}) {
  const r = await execute(getCapability(name)!, input, ctx);
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}

/** The message of the confirm_required answer of a destructive call made without confirm. Proves, on the way, that nothing was written. */
async function ask(name: string, input: unknown = {}, confirm?: false): Promise<string> {
  const before = dump();
  const r = await execute(getCapability(name)!, confirm === undefined ? input : { ...(input as object), confirm }, ctx);
  expect(dump(), `${name} wrote something while asking`).toBe(before);
  expect(r.ok, `${name} was carried out without confirm`).toBe(false);
  const e = (r as { ok: false; error: { code: string; message: string } }).error;
  expect(e.code).toBe("confirm_required");
  expect(e.message.endsWith(" Repeat the call with confirm: true to carry it out.")).toBe(true);
  return e.message.slice(0, -" Repeat the call with confirm: true to carry it out.".length);
}

const db = getDb();
const mkProfile = (over: Parameters<typeof profile>[0]) => ({ id: createProfile(profile(over)) });
const S = schema;

describe("a profile with its notes, sources, print profiles and documents", () => {
  const p = mkProfile({ manufacturer: "Acme", productName: "Silk Blue", sku: "CT-1" });
  for (const body of ["first note", "second note"]) db.insert(S.notes).values({ profileId: p.id, body, notedAt: "2026-05-01" }).run();
  db.insert(S.sources).values({ profileId: p.id, sourceType: "own", title: "Spec page" }).run();
  for (const name of ["Fast", "Quality", "Draft"]) db.insert(S.printProfiles).values({ profileId: p.id, name }).run();
  db.insert(S.documents)
    .values({ profileId: p.id, kind: "tds", originalName: "datasheet.pdf", storedName: "x1.pdf", mime: "application/pdf", sizeBytes: 10 })
    .run();
  const note = db
    .select()
    .from(S.notes)
    .all()
    .find((r) => r.profileId === p.id)!;
  const source = db
    .select()
    .from(S.sources)
    .all()
    .find((r) => r.profileId === p.id)!;
  const printProfile = db
    .select()
    .from(S.printProfiles)
    .all()
    .find((r) => r.profileId === p.id && r.name === "Quality")!;
  const doc = db
    .select()
    .from(S.documents)
    .all()
    .find((r) => r.profileId === p.id)!;

  it("profile_delete names the profile and counts what goes with it", async () => {
    expect(await ask("profile_delete", { profile_id: p.id })).toBe(
      `Deletes material profile ${p.id} "Acme Silk Blue" with 2 notes, 1 source, 3 print profiles and 1 document.`,
    );
  });

  it("profile_note_delete names the date and the start of the note and the profile", async () => {
    expect(await ask("profile_note_delete", { profile_id: p.id, note_id: note.id })).toBe(
      `Deletes note ${note.id} of 2026-05-01 "first note" of material profile ${p.id} "Acme Silk Blue".`,
    );
  });

  it("profile_source_delete names the source, its type and the profile", async () => {
    expect(await ask("profile_source_delete", { profile_id: p.id, source_id: source.id })).toBe(
      `Deletes source ${source.id} "Spec page" (own) of material profile ${p.id} "Acme Silk Blue".`,
    );
  });

  it("profile_print_profile_delete names the print profile and the profile", async () => {
    expect(await ask("profile_print_profile_delete", { profile_id: p.id, print_profile_id: printProfile.id })).toBe(
      `Deletes print profile ${printProfile.id} "Quality" of material profile ${p.id} "Acme Silk Blue".`,
    );
  });

  it("document_delete names the file, its kind and the profile", async () => {
    expect(await ask("document_delete", { profile_id: p.id, document_id: doc.id })).toBe(
      `Deletes document ${doc.id} "datasheet.pdf" (tds) of profile ${p.id} "Acme Silk Blue" with its file.`,
    );
  });

  it("an entity that is not there, or that belongs to another profile, gets the plain text", async () => {
    expect(await ask("profile_delete", { profile_id: 987654 })).toBe(
      "Deletes material profile 987654 with its notes, sources and print profiles.",
    );
    expect(await ask("profile_note_delete", { profile_id: 987654, note_id: note.id })).toBe(
      `Deletes note ${note.id} of material profile 987654.`,
    );
    expect(await ask("profile_source_delete", { profile_id: p.id, source_id: 987654 })).toBe(
      `Deletes source 987654 of material profile ${p.id}.`,
    );
    expect(await ask("profile_print_profile_delete", { profile_id: p.id, print_profile_id: 987654 })).toBe(
      `Deletes print profile 987654 of material profile ${p.id}.`,
    );
    expect(await ask("document_delete", { profile_id: p.id, document_id: 987654 })).toBe(
      `Deletes document 987654 of profile ${p.id} with its file.`,
    );
  });

  it("a note, source, print profile or document of ANOTHER profile is not described under this one", async () => {
    const other = mkProfile({ manufacturer: "Acme", productName: "Other", sku: "CT-OTHER" });
    expect(await ask("document_delete", { profile_id: other.id, document_id: doc.id })).toBe(
      `Deletes document ${doc.id} of profile ${other.id} with its file.`,
    );
    expect(await ask("profile_note_delete", { profile_id: other.id, note_id: note.id })).toBe(
      `Deletes note ${note.id} of material profile ${other.id}.`,
    );
    expect(await ask("profile_source_delete", { profile_id: other.id, source_id: source.id })).toBe(
      `Deletes source ${source.id} of material profile ${other.id}.`,
    );
    expect(await ask("profile_print_profile_delete", { profile_id: other.id, print_profile_id: printProfile.id })).toBe(
      `Deletes print profile ${printProfile.id} of material profile ${other.id}.`,
    );
  });

  it("a name from the owner's data is one line, cut at 60 characters, and cannot swell the answer", async () => {
    const odd = mkProfile({ manufacturer: "Line one\nLine two\u0007", productName: "x".repeat(200), sku: "CT-2" });
    const text = await ask("profile_delete", { profile_id: odd.id });
    expect(text).not.toMatch(/[\n\r\u0007]/);
    // 60 characters including the three dots: "Line one Line two " is 18, so 39 x remain
    expect(text).toContain(`"Line one Line two ${"x".repeat(39)}..."`);
    expect(text.length).toBeLessThan(200);
  });

  it("confirm: false is the same answer as no confirm at all", async () => {
    expect(await ask("profile_delete", { profile_id: p.id }, false)).toBe(await ask("profile_delete", { profile_id: p.id }));
  });
});

describe("a spool, a purchase and the prints they hold", () => {
  const buyer = mkProfile({ manufacturer: "Acme", productName: "Matte Red", sku: "CT-3" });
  const s1 = newSpool({}, buyer.id);
  const s2 = newSpool({}, buyer.id);

  it("spool_delete names the code and the profile, counts the events and the prints that would be left empty", async () => {
    // a print that only s1 feeds, and a print that both spools feed: only the first is left empty by deleting s1
    const only = await run("print_add", { name: "Only s1", at: "2026-05-02", lines: [{ spool_code: s1.code, used_g: 10 }] });
    const shared = await run("print_add", {
      name: "Shared",
      at: "2026-05-03",
      lines: [
        { spool_code: s1.code, used_g: 10 },
        { spool_code: s2.code, used_g: 10 },
      ],
    });
    expect(only.id).not.toBe(shared.id);
    const text = await ask("spool_delete", { spool_code: s1.code });
    expect(text).toBe(
      `Deletes spool ${s1.code} of profile ${buyer.id} "Acme Matte Red" with 2 events, and removes 1 print left without events.`,
    );
    // the database id of the spool is not in the text: the spool is named by its code
    expect(text).not.toMatch(new RegExp(`spool (id )?${s1.id}\\b`));
    expect(await ask("spool_delete", { spool_code: s2.code })).toBe(
      `Deletes spool ${s2.code} of profile ${buyer.id} "Acme Matte Red" with 1 event.`,
    );
    expect(await ask("spool_delete", { spool_code: "FC-9999" })).toBe("Deletes spool FC-9999 with all of its events.");
  });

  it("purchase_delete names the seller and the date, counts the lines, the spools (by code), the events and the prints left empty", async () => {
    const buy = await run("purchase_create", {
      purchased_at: "2026-06-01",
      seller: "Shop A",
      items: [{ profile_id: buyer.id, quantity: 2, unit_price: 20 }],
    });
    const codes = (buy.spoolCodes as string[]).slice().sort();
    await run("print_add", { name: "From the purchase", at: "2026-06-02", lines: codes.map((c) => ({ spool_code: c, used_g: 5 })) });
    expect(await ask("purchase_delete", { purchase_id: buy.purchaseId })).toBe(
      `Deletes purchase ${buy.purchaseId} (Shop A, 2026-06-01) with 1 line, 2 spools (${codes[0]} and ${codes[1]}) and 2 events, ` +
        "and removes 1 print left without events.",
    );
    expect(await ask("purchase_delete", { purchase_id: 987654 })).toBe("Deletes purchase 987654 with its spools and their events.");
  });

  it("purchase_delete lists five codes and counts the rest", async () => {
    const buy = await run("purchase_create", {
      purchased_at: "2026-06-03",
      seller: "Shop B",
      items: [{ profile_id: buyer.id, quantity: 7, unit_price: 20 }],
    });
    const text = await ask("purchase_delete", { purchase_id: buy.purchaseId });
    expect(text).toContain("7 spools (");
    expect(text).toContain(" and 2 more) and 0 events.");
    expect(text.match(/FC-\d+/g)).toHaveLength(5);
  });

  it("print_merge names the prints and counts the spool lines that move", async () => {
    const a = await run("print_add", { name: "Benchy", at: "2026-07-01", lines: [{ spool_code: s2.code, used_g: 1 }] });
    const b = await run("print_add", { name: "Vase", at: "2026-07-02", lines: [{ spool_code: s2.code, used_g: 1 }] });
    const c = await run("print_add", { name: "Owl", at: "2026-07-03", lines: [{ spool_code: s2.code, used_g: 1 }] });
    const expected = `Merges 2 prints ${a.id} "Benchy" and ${b.id} "Vase" into print ${c.id} "Owl": 2 spool lines move to the target and the source prints are removed.`;
    expect(await ask("print_merge", { target_print_id: c.id, source_print_ids: [a.id, b.id] })).toBe(expected);
    // the target ticked among the sources too (the merge skips it): the same text, counted once
    expect(await ask("print_merge", { target_print_id: c.id, source_print_ids: [a.id, c.id, b.id, a.id] })).toBe(expected);
    // a print that is not there makes the merge refuse: the plain text stands
    expect(await ask("print_merge", { target_print_id: c.id, source_print_ids: [a.id, 987654] })).toBe(
      `Merges prints ${a.id}, 987654 into print ${c.id}; the source prints are removed.`,
    );
  });

  it("an unnamed print is shown as unnamed", async () => {
    const a = await run("print_add", { name: "x", at: "2026-07-04", lines: [{ spool_code: s2.code, used_g: 1 }] });
    const b = await run("print_add", { name: "y", at: "2026-07-05", lines: [{ spool_code: s2.code, used_g: 1 }] });
    await run("print_update", { print_id: a.id, name: "", note: null, failed: false });
    expect(await ask("print_merge", { target_print_id: b.id, source_print_ids: [a.id] })).toContain(`${a.id} (no name)`);
  });
});

describe("the DEMO data", () => {
  it("demo_remove says there is none, then counts what the DEMO data holds and leaves the owner's data out", async () => {
    const own = mkProfile({ manufacturer: "Acme", productName: "Own", sku: "CT-OWN" });
    expect(own.id).toBeGreaterThan(0);
    expect(await ask("demo_remove")).toBe("Removes every DEMO item; none is stored now, so nothing changes.");
    const loaded = await run("demo_load");
    const { profiles, purchases } = loaded as { profiles: number; spools: number; purchases: number };
    expect(profiles).toBeGreaterThan(0);
    // a spool the owner added to a DEMO profile is not marked DEMO itself, but the removal takes it with the profile
    const demoProfile = db
      .select()
      .from(S.materialProfiles)
      .all()
      .find((r) => r.isDemo)!;
    await run("spool_add", { profile_id: demoProfile.id });
    const spools = db
      .select()
      .from(S.spools)
      .all()
      .filter(
        (s) =>
          s.isDemo ||
          db
            .select()
            .from(S.materialProfiles)
            .all()
            .some((m) => m.id === s.profileId && m.isDemo),
      ).length;
    expect(spools).toBeGreaterThan((loaded as { spools: number }).spools);
    expect(await ask("demo_remove")).toBe(
      `Removes the DEMO data: ${profiles} filament ${profiles === 1 ? "profile" : "profiles"}, ${spools} ${spools === 1 ? "spool" : "spools"} ` +
        `and ${purchases} ${purchases === 1 ? "purchase" : "purchases"}; your own data stays.`,
    );
  });
});

describe("the equipment", () => {
  it("says there is none to remove, then names the printer and the dryer, and shows an unnamed one as unnamed", async () => {
    expect(await ask("equipment_printer_clear")).toBe("Removes the printer profile; none is stored now, so nothing changes.");
    expect(await ask("equipment_dryer_clear")).toBe("Removes the dryer profile; none is stored now, so nothing changes.");
    db.insert(S.printerProfiles).values({ active: true, name: "Studio Box" }).run();
    db.insert(S.dryerProfiles).values({ active: true, name: null }).run();
    expect(await ask("equipment_printer_clear")).toBe('Removes the printer profile "Studio Box".');
    expect(await ask("equipment_dryer_clear")).toBe("Removes the dryer profile (unnamed).");
  });

  it("equipment_drying_thresholds_reset counts the thresholds that are set and names them", async () => {
    expect(await ask("equipment_drying_thresholds_reset")).toBe(
      "Resets the 4 drying thresholds to their defaults; none is set now, so nothing changes.",
    );
    setSetting(DRYING_SETTING_KEYS.low, "10");
    expect(await ask("equipment_drying_thresholds_reset")).toBe(
      "Resets the 4 drying thresholds to their defaults; 1 of them is set now (low 10 days) and will be lost.",
    );
    setSetting(DRYING_SETTING_KEYS.very_high, "40");
    expect(await ask("equipment_drying_thresholds_reset")).toBe(
      "Resets the 4 drying thresholds to their defaults; 2 of them are set now (low 10 days and very high 40 days) and will be lost.",
    );
  });
});

describe("the import", () => {
  it("counts what a JSON export holds, read the way the import reads it", async () => {
    const exported = exportJson() as { profiles: unknown[]; purchases: unknown[]; spools: unknown[] };
    const text = await ask("data_import", { file_name: "stock.json", content: JSON.stringify(exported) });
    expect(exported.profiles.length).toBeGreaterThan(1);
    expect(text).toBe(
      `Imports "stock.json" into the stock: the file holds ${exported.profiles.length} profiles, ${exported.purchases.length} ` +
        `${exported.purchases.length === 1 ? "purchase" : "purchases"} and ${exported.spools.length} spools; the rows that match a stored profile are skipped.`,
    );
  });

  it("counts the data rows of a CSV, not the header or the empty lines", async () => {
    const csv = exportProfilesCsv();
    // one row per stored profile: a count of the lines would be wrong, a cell may hold a line break inside quotes
    const rows = db.select().from(S.materialProfiles).all().length;
    expect(rows).toBeGreaterThan(1);
    expect(await ask("data_import", { file_name: "stock.CSV", content: `${csv}\n\n` })).toBe(
      `Imports "stock.CSV" into the stock: the file holds ${rows} profile rows; the rows that match a stored profile are skipped.`,
    );
  });

  it("a file that cannot be read gets the plain text, and the call still asks for confirm", async () => {
    const plain = (f: string) => `Imports ${f} into the stock; the rows that match a stored profile are skipped.`;
    expect(await ask("data_import", { file_name: "a.json", content: "{not json" })).toBe(plain("a.json"));
    expect(await ask("data_import", { file_name: "b.json", content: JSON.stringify({ format: "other" }) })).toBe(plain("b.json"));
    expect(await ask("data_import", { file_name: "c.csv", content: "name\n" })).toBe(plain("c.csv"));
    expect(await ask("data_import", { file_name: "d.json", content: "" })).toBe(plain("d.json"));
  });
});

describe("the dryer removals name the dryer, and the dryer that takes over the default", () => {
  const dryer = async (name: string) => (await run("equipment_dryer_add", { name })) as { id: number };

  it("a dryer that is not the default is named; an id that is not there says so", async () => {
    db.delete(S.dryerProfiles).run();
    await dryer("Alpha");
    const b = await dryer("Beta");
    expect(await ask("equipment_dryer_delete", { dryer_id: b.id })).toBe('Removes the dryer "Beta".');
    expect(await ask("equipment_dryer_delete", { dryer_id: 999999 })).toBe("Removes one dryer; no dryer has this id, so nothing changes.");
  });

  it("a dryer with bound places says how many lose their link, and both removals say it", async () => {
    db.delete(S.dryerProfiles).run();
    const a = await dryer("Alpha");
    const bind = (name: string) => run("location_save", { name, kind: "other", dryer_profile_id: a.id });
    await bind("Bound one");
    expect(await ask("equipment_dryer_delete", { dryer_id: a.id })).toBe(
      'Removes the dryer "Alpha", the default one; no other dryer is left. 1 storage place loses its link to it.',
    );
    await bind("Bound two");
    expect(await ask("equipment_dryer_clear")).toBe('Removes the dryer profile "Alpha". 2 storage places lose their link to it.');
    db.delete(S.locations).run();
  });

  it("the default dryer names the one that takes over", async () => {
    db.delete(S.dryerProfiles).run();
    const a = await dryer("Alpha");
    await dryer("Beta");
    expect(await ask("equipment_dryer_delete", { dryer_id: a.id })).toBe(
      'Removes the dryer "Alpha", the default one; "Beta" becomes the default dryer.',
    );
  });

  it("the default dryer with no other dryer left says that", async () => {
    db.delete(S.dryerProfiles).run();
    const a = await dryer("Alpha");
    expect(await ask("equipment_dryer_delete", { dryer_id: a.id })).toBe(
      'Removes the dryer "Alpha", the default one; no other dryer is left.',
    );
  });

  it("the clear names the successor, an unnamed one as unnamed; with no successor it is the plain text", async () => {
    db.delete(S.dryerProfiles).run();
    await dryer("Alpha");
    db.insert(S.dryerProfiles).values({ active: false, name: null }).run();
    expect(await ask("equipment_dryer_clear")).toBe('Removes the dryer profile "Alpha". (unnamed) becomes the default dryer.');
    db.delete(S.dryerProfiles).run();
    await dryer("Alpha");
    expect(await ask("equipment_dryer_clear")).toBe('Removes the dryer profile "Alpha".');
  });
});
