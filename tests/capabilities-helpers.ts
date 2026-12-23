import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";

// Shared fixtures of the capability tests: a spool with every field named, a profile with a unique sku, and a projection of the
// stored rows that leaves out what differs between two runs of the same scenario (ids, codes, timestamps).

/** Every field of a spool input, empty: a test names only what it needs. */
export const noSpool: {
  status: "sealed" | "open" | "empty" | "discarded";
  initialWeightG: number | null;
  remainingG: number | null;
  remainingOrigin: "measured" | "estimate" | null;
  receivedAt: string | null;
  openedAt: string | null;
  location: string | null;
  storageMethod: string | null;
  moistureState: string | null;
  notes: string | null;
} = {
  status: "sealed",
  initialWeightG: null,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  moistureState: null,
  notes: null,
};

let seq = 0;
/** A new profile, unique by sku. */
export const newProfile = () => createProfile(profile({ sku: `CAP-${++seq}` }));

/** A new spool on a new profile (or on the given one). */
export function newSpool(over: Partial<typeof noSpool> = {}, pid = newProfile()) {
  const s = addSpool(pid, { ...noSpool, initialWeightG: 1000, ...over });
  return { pid, id: s.id, code: s.code };
}

const drop = <T extends Record<string, unknown>>(row: T, keys: string[]) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));

/**
 * Everything stored about one spool that a scenario can change: the spool row, its events in order with their print, and the audit
 * lines about it. Ids, the code, timestamps and the profile are left out, so two spools that went through the same steps by two
 * different routes give the same projection.
 */
export function spoolState(spoolId: number) {
  const db = getDb();
  const spool = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  const events = db.select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).all();
  const prints = db.select().from(schema.prints).all();
  const audit = db
    .select()
    .from(schema.auditEvents)
    .where(eq(schema.auditEvents.entityId, spoolId))
    .all()
    .filter((a) => a.entity === "spool");
  return {
    spool: spool ? drop(spool, ["id", "code", "profileId", "createdAt", "updatedAt"]) : null,
    events: events
      .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)
      .map((e) => {
        const p = prints.find((x) => x.id === e.printId);
        return {
          ...drop(e, ["id", "spoolId", "printId", "createdAt"]),
          print: p ? { name: p.name, note: p.note, failed: p.failed } : null,
        };
      }) as { at: string; remainingG: number | null; print: { name: string; note: string | null; failed: boolean } | null }[],
    // the spool code inside an audit summary differs between two spools: replaced by a marker
    audit: audit.map((a) => ({ action: a.action, summary: a.summary.replace(/FC-\d{4}/g, "<code>") })),
  };
}

/**
 * Everything stored about one material profile that a scenario can change: the profile row, the origin of each field, the
 * technical-data rows, the notes, the sources, the print profiles and the audit lines. Ids, timestamps and the sku (the one field
 * the two profiles of a parity pair must differ in) are left out.
 */
export function profileState(profileId: number) {
  const db = getDb();
  const row = db.select().from(schema.materialProfiles).where(eq(schema.materialProfiles.id, profileId)).get();
  const by = <T extends { id: number }>(rows: T[]) => rows.sort((a, b) => a.id - b.id);
  const strip = (rows: Record<string, unknown>[]) =>
    rows.map((r) => drop(r, ["id", "profileId", "sourceId", "createdAt", "updatedAt", "retrievedAt"]));
  return {
    profile: row ? drop(row, ["id", "sku", "createdAt", "updatedAt"]) : null,
    origins: db
      .select()
      .from(schema.fieldProvenance)
      .where(eq(schema.fieldProvenance.profileId, profileId))
      .all()
      .map((p) => `${p.field}:${p.origin}`)
      .sort(),
    specs: strip(by(db.select().from(schema.technicalSpecs).where(eq(schema.technicalSpecs.profileId, profileId)).all())),
    notes: strip(by(db.select().from(schema.notes).where(eq(schema.notes.profileId, profileId)).all())),
    sources: strip(by(db.select().from(schema.sources).where(eq(schema.sources.profileId, profileId)).all())),
    printProfiles: strip(by(db.select().from(schema.printProfiles).where(eq(schema.printProfiles.profileId, profileId)).all())),
    audit: db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, profileId))
      .all()
      .filter((a) => a.entity === "profile")
      .map((a) => ({ action: a.action, summary: a.summary })),
  };
}
