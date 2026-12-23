import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getCapability } from "@/server/capabilities";
import { inputJsonSchema } from "@/server/capabilities/describe";
import { EXPOSED_DESTRUCTIVE_TOOLS, NOT_EXPOSED_TOOLS, exposedTools } from "@/server/mcp/protocol";

// What the card and the docs tell the user about an agent's reach must agree with what the endpoint exposes. The card says the agent
// can delete one event of a spool and nothing else: so the only exposed capabilities that may remove an entity are spool_event_apply
// (one event) and purchase_update_apply (the spools of a line whose quantity the owner lowers or whose line is removed, after a preview).
// If the exposed list gains another one that deletes, this test fails until the texts and this list are changed together.

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const lang = (l: "en" | "hu") => JSON.parse(read(`src/i18n/${l}.json`)) as Record<string, string>;

/**
 * Writers whose description says "remove" about a VALUE, not an entity: a slicer setting key given as null leaves the print profile,
 * and the equipment saves name the clear tool that removes the whole profile (which they do not). Nothing of these removes a row.
 */
const REMOVES_ONLY_A_VALUE = ["profile_print_profile_update", "equipment_printer_save", "equipment_dryer_save"];
// `backup_create` is the one writer that removes a FILE: after the tenth copy it drops the oldest backup of its own folder. A backup
// copy is not an entity of the stock (no profile, spool or print is touched), so it is not an entity removal either.
REMOVES_ONLY_A_VALUE.push("backup_create");

/** The exposed capabilities that remove something, a read never does, so only writers count: judged by kind and by their own description. */
const removers = () =>
  exposedTools().filter(
    (c) => c.kind !== "read" && !REMOVES_ONLY_A_VALUE.includes(c.name) && (c.kind === "destructive" || /delet|remov/i.test(c.description)),
  );

describe("the card and the docs say what the endpoint exposes", () => {
  it("the exposed capabilities that remove an entity are spool_event_apply, purchase_update_apply and the destructive tools, which need confirm", () => {
    expect(removers().map((c) => c.name)).toEqual(["spool_event_apply", "purchase_update_apply", ...EXPOSED_DESTRUCTIVE_TOOLS]);
    // every one of the destructive tools refuses to run without `confirm: true`: that is what makes its removal the agent's explicit act
    for (const c of removers().filter((r) => r.kind === "destructive")) expect(c.annotations.destructiveHint, c.name).toBe(true);
  });

  it("the value-only exceptions really are exposed writers with no removal of an entity in their input", () => {
    for (const name of REMOVES_ONLY_A_VALUE) {
      const cap = exposedTools().find((c) => c.name === name)!;
      expect(cap.kind).toBe("write");
      expect(cap.annotations.destructiveHint).toBe(false);
    }
  });

  it("the card says in both languages that an event is corrected or deleted after a preview, and that a deletion of a spool, a profile and the rest needs the agent's explicit yes", () => {
    const en = lang("en")["settings.mcp.scope"]!;
    expect(en).toMatch(/A correction or deletion of one event of a spool/);
    expect(en).toMatch(/after a preview/);
    expect(en).toMatch(/It can also delete: a spool, a purchase, a profile/);
    const hu = lang("hu")["settings.mcp.scope"]!;
    expect(hu).toMatch(/előnézete után/);
    expect(hu).toMatch(/Törölni is tud: tekercset, beszerzést, profilt/);
  });

  it("the card and the docs name the confirm of a deletion and the confirm_removal of a purchase, and the fields exist", () => {
    for (const text of [
      lang("en")["settings.mcp.scope"]!,
      lang("hu")["settings.mcp.scope"]!,
      read("docs/en/2-features.md"),
      read("docs/hu/2-features.md"),
    ]) {
      expect(text).toContain("confirm: true");
      expect(text).toContain("confirm_removal: true");
    }
    // the words are about real input fields: every destructive tool has `confirm`, and the purchase update has `confirm_removal`
    for (const name of EXPOSED_DESTRUCTIVE_TOOLS)
      expect((inputJsonSchema(getCapability(name)!).properties ?? {}) as object, name).toHaveProperty("confirm");
    expect((inputJsonSchema(getCapability("purchase_update_apply")!).properties ?? {}) as object).toHaveProperty("confirm_removal");
  });

  it("the card and the docs say that the catalogue address, the switches, the tokens, the language and the end of the app stay on the interface", () => {
    expect(lang("en")["settings.mcp.scope"]!).toMatch(
      /It cannot change the catalogue address, the two switches, the tokens or the language, or stop the app\./,
    );
    expect(lang("hu")["settings.mcp.scope"]!).toMatch(
      /A katalógus címét, a két kapcsolót, a tokeneket és a nyelvet nem módosíthatja, és az alkalmazást sem tudja leállítani\./,
    );
    // what is named is true: the address is the one capability on the not-exposed list, and exposure-coverage.test.ts pins the rest
    expect(Object.keys(NOT_EXPOSED_TOOLS)).toEqual(["settings_catalog_save"]);
    expect(read("docs/en/3-operations.md")).toContain("`settings_catalog_save`");
    expect(read("docs/hu/3-operations.md")).toContain("`settings_catalog_save`");
  });

  it("no text claims that the agent cannot delete anything at all", () => {
    const texts = [
      lang("en")["settings.mcp.scope"]!,
      lang("en")["settings.mcp.sub"]!,
      lang("hu")["settings.mcp.scope"]!,
      lang("hu")["settings.mcp.sub"]!,
      read("docs/en/2-features.md"),
      read("docs/hu/2-features.md"),
      read("docs/en/3-operations.md"),
      read("docs/hu/3-operations.md"),
    ];
    for (const t of texts) {
      expect(t).not.toMatch(/cannot delete anything|can only read|nem tud semmit törölni|csak olvasni tud/i);
    }
  });

  it("the docs of the features say the same as the card, in both languages", () => {
    const en = read("docs/en/2-features.md");
    expect(en).toMatch(/only after a preview of that change, with the fingerprint of the preview/);
    expect(en).toMatch(/It can also delete: a spool, a purchase, a profile/);
    const hu = read("docs/hu/2-features.md");
    expect(hu).toMatch(/csak az adott változtatás előnézete után hajtódik végre, az előnézet ujjlenyomatával/);
    expect(hu).toMatch(/Törölni is tud: tekercset, beszerzést, profilt/);
  });

  it("the operations docs name spool_event_apply and its delete in both languages", () => {
    for (const rel of ["docs/en/3-operations.md", "docs/hu/3-operations.md"]) {
      const t = read(rel);
      expect(t).toContain("`spool_event_apply`");
      expect(t).toContain("`delete`");
    }
  });
});
