import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import {
  addNote,
  addSource,
  createProfile,
  deleteNote,
  deletePrintProfile,
  deleteSource,
  parseSettingsText,
  savePrintProfile,
  sourceSchema,
  printProfileSchema,
} from "@/server/profiles";
import { profile } from "./helpers";

describe("parseSettingsText: 'key: value' lines into a settings object", () => {
  it("reads colon and equals separators, trims both sides, and keeps numbers as numbers", () => {
    expect(parseSettingsText("  retraction : 0,8 \nspeed=60\n")).toEqual({ retraction: 0.8, speed: 60 });
  });

  it("keeps text values as text, and skips lines without a separator or an empty key", () => {
    expect(parseSettingsText("profile: fine detail\nnot a setting\n: nothing\nflow: -3")).toEqual({
      profile: "fine detail",
      flow: -3,
    });
  });

  it("handles CRLF line endings and an empty text", () => {
    expect(parseSettingsText("a: 1\r\nb: x\r\n")).toEqual({ a: 1, b: "x" });
    expect(parseSettingsText("")).toEqual({});
  });
});

describe("notes, sources and print profiles of one profile", () => {
  it("adds a note and deletes it only for the profile that owns it", () => {
    const owner = createProfile(profile());
    const other = createProfile(profile());
    addNote(owner, { body: "  dried for 4 h  ", notedAt: "2026-02-01T10:00" });
    const db = getDb();
    const [note] = db.select().from(schema.notes).where(eq(schema.notes.profileId, owner)).all();
    expect(note.body).toBe("dried for 4 h");

    deleteNote(other, note.id);
    expect(db.select().from(schema.notes).where(eq(schema.notes.id, note.id)).all()).toHaveLength(1);
    deleteNote(owner, note.id);
    expect(db.select().from(schema.notes).where(eq(schema.notes.id, note.id)).all()).toHaveLength(0);
  });

  it("refuses an empty note body and a source that is not an http address", () => {
    expect(() => sourceSchema.parse({ url: "ftp://example.org", title: "t", sourceType: "own" })).toThrow();
    expect(() => addNote(1, { body: "   ", notedAt: "2026-02-01T10:00" })).toThrow();
    expect(sourceSchema.parse({ url: "", title: "t", sourceType: "own" }).url).toBeNull();
  });

  it("adds a source and deletes it only for the profile that owns it", () => {
    const owner = createProfile(profile());
    const other = createProfile(profile());
    const id = addSource(owner, {
      url: "https://example.org/datasheet",
      title: "Datasheet",
      sourceType: "manufacturer",
      fields: ["nozzleTempMinC"],
    } as never);
    const db = getDb();
    expect(db.select().from(schema.sources).where(eq(schema.sources.id, id)).get()?.title).toBe("Datasheet");

    deleteSource(other, id);
    expect(db.select().from(schema.sources).where(eq(schema.sources.id, id)).get()).toBeDefined();
    deleteSource(owner, id);
    expect(db.select().from(schema.sources).where(eq(schema.sources.id, id)).get()).toBeUndefined();
  });

  it("saves a print profile, updates it in place, and deletes it for its owner only", () => {
    const owner = createProfile(profile());
    const other = createProfile(profile());
    const id = savePrintProfile(owner, { name: "Draft", nozzleDiameterMm: "0,4", settings: { layer: 0.2 } } as never);
    const db = getDb();
    const saved = db.select().from(schema.printProfiles).where(eq(schema.printProfiles.id, id)).get();
    expect(saved?.name).toBe("Draft");
    expect(saved?.nozzleDiameterMm).toBe(0.4);

    expect(savePrintProfile(owner, { name: "Fine", nozzleDiameterMm: "0.2" } as never, id)).toBe(id);
    expect(db.select().from(schema.printProfiles).where(eq(schema.printProfiles.id, id)).get()?.name).toBe("Fine");

    deletePrintProfile(other, id);
    expect(
      db
        .select()
        .from(schema.printProfiles)
        .where(and(eq(schema.printProfiles.id, id)))
        .get(),
    ).toBeDefined();
    deletePrintProfile(owner, id);
    expect(db.select().from(schema.printProfiles).where(eq(schema.printProfiles.id, id)).get()).toBeUndefined();
  });

  it("refuses a print profile with a nozzle outside 0.1 to 2 mm and a missing name", () => {
    expect(() => printProfileSchema.parse({ name: "x", nozzleDiameterMm: "3" })).toThrow();
    expect(() => printProfileSchema.parse({ name: "", nozzleDiameterMm: "0.4" })).toThrow();
  });
});
