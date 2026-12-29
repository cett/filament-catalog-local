import { and, asc, count, eq, inArray, isNotNull, notInArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { DRYING_FIELDS } from "@/lib/drying-thresholds";
import { LOCATION_PATH_MAX } from "@/lib/location-path";
import { exportFileSchema } from "../export/import-schema";
import { parseCsv } from "../export/csv";
import { locationPath } from "../locations";
import { getSetting } from "../settings";

// The text of a `confirm_required` answer: what the destructive call would remove, by NAME and by COUNT, so the agent (and the
// owner reading its log) sees the effect before it repeats the call with confirm: true.
//
// Every function here only READS (nothing is written, no audit row) and never throws: a missing entity, or any fault while reading,
// gives the general text of the call (`plain`), which names the ids of the input as before. The answer never names the database id
// of a spool (a spool is named by its code); the ids of a profile, a print, a purchase, a note, a source and a document are the
// ones the agent already sees and passes in. A name is the owner's own text: it is flattened to one line and cut, so a long or
// multi-line value cannot swell the answer or break its shape.

const MAX_NAME = 60;
const MAX_CODES = 5;

/** One line, no control characters, at most MAX_NAME characters (a cut one ends in "..."). */
const clip = (s: string | null | undefined, max = MAX_NAME): string => {
  const flat = (s ?? "")
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 3)}...` : flat;
};
const quoted = (s: string | null | undefined, empty = "no name"): string => (clip(s) ? `"${clip(s)}"` : `(${empty})`);
const n = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
/** "a", "a and b", "a, b and c". */
const list = (items: string[]): string => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** Runs the reader; its text, or `plain` when it finds nothing (null) or fails. */
const text = (plain: string, read: () => string | null): string => {
  try {
    return read() ?? plain;
  } catch {
    // by design: a reader that cannot read (a file that is not an export, a fault of the database) must not break the confirmation
    // gate; the plain text names the ids of the input as before, and the call still asks for confirm
    return plain;
  }
};

const profileLabel = (id: number): string => {
  const p = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.id, id)).get();
  return p ? quoted(`${p.manufacturer} ${p.productName}`) : "(unknown)";
};

const countOf = (rows: { n: number }[]): number => rows[0]?.n ?? 0;

/** A set of ids split off the rest: the prints that only the given spools feed (they would be left with no event). */
function printsLeftEmpty(spoolIds: number[]): number {
  if (!spoolIds.length) return 0;
  const db = getDb();
  const E = schema.spoolEvents;
  const held = new Set(
    db
      .select({ printId: E.printId })
      .from(E)
      .where(and(inArray(E.spoolId, spoolIds), isNotNull(E.printId)))
      .all()
      .map((r) => r.printId as number),
  );
  if (!held.size) return 0;
  const kept = new Set(
    db
      .select({ printId: E.printId })
      .from(E)
      .where(and(inArray(E.printId, [...held]), notInArray(E.spoolId, spoolIds)))
      .all()
      .map((r) => r.printId as number),
  );
  return [...held].filter((id) => !kept.has(id)).length;
}

const emptyPrintsNote = (prints: number): string => (prints > 0 ? `, and removes ${n(prints, "print")} left without events` : "");

export function documentDeleteText(a: { profile_id: number; document_id: number }): string {
  const plain = `Deletes document ${a.document_id} of profile ${a.profile_id} with its file.`;
  return text(plain, () => {
    const d = getDb()
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, a.document_id), eq(schema.documents.profileId, a.profile_id)))
      .get();
    if (!d) return null;
    return `Deletes document ${a.document_id} ${quoted(d.originalName)} (${d.kind}) of profile ${a.profile_id} ${profileLabel(a.profile_id)} with its file.`;
  });
}

export function dataImportText(a: { file_name: string; content: string }): string {
  const plain = `Imports ${clip(a.file_name)} into the stock; the rows that match a stored profile are skipped.`;
  return text(plain, () => {
    // a count of what the file holds, read the way the import reads it; nothing is stored here
    if (/\.csv$/i.test(a.file_name)) {
      // parseCsv already drops the empty lines
      const rows = parseCsv(a.content);
      if (rows.length < 2) return null;
      return `Imports ${quoted(a.file_name)} into the stock: the file holds ${n(rows.length - 1, "profile row")}; the rows that match a stored profile are skipped.`;
    }
    const parsed = exportFileSchema.safeParse(JSON.parse(a.content));
    if (!parsed.success) return null;
    const d = parsed.data;
    return (
      `Imports ${quoted(a.file_name)} into the stock: the file holds ${n(d.profiles.length, "profile")}, ` +
      `${n(d.purchases.length, "purchase")} and ${n(d.spools.length, "spool")}; the rows that match a stored profile are skipped.`
    );
  });
}

export function demoRemoveText(): string {
  const plain = "Removes every DEMO item; your own data stays.";
  return text(plain, () => {
    const db = getDb();
    const S = schema;
    const profiles = countOf(db.select({ n: count() }).from(S.materialProfiles).where(eq(S.materialProfiles.isDemo, true)).all());
    const purchases = countOf(db.select({ n: count() }).from(S.purchases).where(eq(S.purchases.isDemo, true)).all());
    const demoProfileIds = db
      .select({ id: S.materialProfiles.id })
      .from(S.materialProfiles)
      .where(eq(S.materialProfiles.isDemo, true))
      .all()
      .map((r) => r.id);
    // the removal takes the spools marked DEMO and every spool of a DEMO profile
    const marked = db
      .select({ id: S.spools.id })
      .from(S.spools)
      .where(eq(S.spools.isDemo, true))
      .all()
      .map((r) => r.id);
    const ofProfiles = demoProfileIds.length
      ? db
          .select({ id: S.spools.id })
          .from(S.spools)
          .where(inArray(S.spools.profileId, demoProfileIds))
          .all()
          .map((r) => r.id)
      : [];
    const spools = new Set([...marked, ...ofProfiles]).size;
    if (!profiles && !purchases && !spools) return "Removes every DEMO item; none is stored now, so nothing changes.";
    return `Removes the DEMO data: ${n(profiles, "filament profile")}, ${n(spools, "spool")} and ${n(purchases, "purchase")}; your own data stays.`;
  });
}

export function printerClearText(): string {
  const plain = "Removes the printer profile.";
  return text(plain, () => {
    const p = getDb().select().from(schema.printerProfiles).where(eq(schema.printerProfiles.active, true)).get();
    return p
      ? `Removes the printer profile ${quoted(p.name, "unnamed")}.`
      : "Removes the printer profile; none is stored now, so nothing changes.";
  });
}

/** The dryers by id, with the default one marked: what the two dryer removals read. */
const dryerRows = () =>
  getDb()
    .select({ id: schema.dryerProfiles.id, name: schema.dryerProfiles.name, active: schema.dryerProfiles.active })
    .from(schema.dryerProfiles)
    .orderBy(asc(schema.dryerProfiles.id))
    .all();

/** What a removal also does to the storage places bound to the dryer; nothing when none is. */
function unlinkedPlaces(dryerId: number): string {
  const n = getDb()
    .select({ id: schema.locations.id })
    .from(schema.locations)
    .where(eq(schema.locations.dryerProfileId, dryerId))
    .all().length;
  if (n === 0) return "";
  return n === 1 ? " 1 storage place loses its link to it." : ` ${n} storage places lose their link to it.`;
}

export function dryerClearText(): string {
  const plain = "Removes the dryer profile.";
  return text(plain, () => {
    const rows = dryerRows();
    const d = rows.find((r) => r.active);
    if (!d) return "Removes the dryer profile; none is stored now, so nothing changes.";
    const base = `Removes the dryer profile ${quoted(d.name, "unnamed")}.`;
    const next = rows.find((r) => r.id !== d.id);
    const heir = next ? ` ${quoted(next.name, "unnamed")} becomes the default dryer.` : "";
    return `${base}${heir}${unlinkedPlaces(d.id)}`;
  });
}

export function dryerDeleteText(input: { dryer_id: number }): string {
  const plain = "Removes one dryer.";
  return text(plain, () => {
    const rows = dryerRows();
    const d = rows.find((r) => r.id === input.dryer_id);
    if (!d) return "Removes one dryer; no dryer has this id, so nothing changes.";
    const label = quoted(d.name, "unnamed");
    const unlinked = unlinkedPlaces(d.id);
    if (!d.active) return `Removes the dryer ${label}.${unlinked}`;
    const next = rows.find((r) => r.id !== d.id);
    return next
      ? `Removes the dryer ${label}, the default one; ${quoted(next.name, "unnamed")} becomes the default dryer.${unlinked}`
      : `Removes the dryer ${label}, the default one; no other dryer is left.${unlinked}`;
  });
}

export function dryingThresholdsResetText(): string {
  const plain = "Resets the drying thresholds to their defaults; the values you set are lost.";
  return text(plain, () => {
    const set = DRYING_FIELDS.flatMap((f) => {
      const v = getSetting(f.key);
      return v === null ? [] : [`${f.level.replace("_", " ")} ${clip(v, 12)} days`];
    });
    if (!set.length) return `Resets the ${DRYING_FIELDS.length} drying thresholds to their defaults; none is set now, so nothing changes.`;
    const verb = set.length === 1 ? "1 of them is" : `${set.length} of them are`;
    return `Resets the ${DRYING_FIELDS.length} drying thresholds to their defaults; ${verb} set now (${list(set)}) and will be lost.`;
  });
}

export function printMergeText(a: { target_print_id: number; source_print_ids: number[] }): string {
  const plain = `Merges prints ${a.source_print_ids.join(", ")} into print ${a.target_print_id}; the source prints are removed.`;
  return text(plain, () => {
    const db = getDb();
    const P = schema.prints;
    // the target may be ticked among the sources too (the merge skips it)
    const sourceIds = [...new Set(a.source_print_ids)].filter((id) => id !== a.target_print_id);
    const rows = db
      .select()
      .from(P)
      .where(inArray(P.id, [a.target_print_id, ...sourceIds]))
      .all();
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    // a print that is not there makes the merge refuse: the plain text stands
    if (!byId.has(a.target_print_id) || sourceIds.some((id) => !byId.has(id))) return null;
    const lines = countOf(
      db
        .select({ n: count() })
        .from(schema.spoolEvents)
        .where(inArray(schema.spoolEvents.printId, sourceIds.length ? sourceIds : [-1]))
        .all(),
    );
    const sources = list(sourceIds.map((id) => `${id} ${quoted(byId.get(id)!.name)}`));
    return (
      `Merges ${n(sourceIds.length, "print")} ${sources} into print ${a.target_print_id} ${quoted(byId.get(a.target_print_id)!.name)}: ` +
      `${n(lines, "spool line")} move to the target and the source prints are removed.`
    );
  });
}

export function profileDeleteText(a: { profile_id: number }): string {
  const plain = `Deletes material profile ${a.profile_id} with its notes, sources and print profiles.`;
  return text(plain, () => {
    const db = getDb();
    const S = schema;
    const p = db.select().from(S.materialProfiles).where(eq(S.materialProfiles.id, a.profile_id)).get();
    if (!p) return null;
    const notes = countOf(db.select({ n: count() }).from(S.notes).where(eq(S.notes.profileId, p.id)).all());
    const sources = countOf(db.select({ n: count() }).from(S.sources).where(eq(S.sources.profileId, p.id)).all());
    const prints = countOf(db.select({ n: count() }).from(S.printProfiles).where(eq(S.printProfiles.profileId, p.id)).all());
    const docs = countOf(db.select({ n: count() }).from(S.documents).where(eq(S.documents.profileId, p.id)).all());
    return (
      `Deletes material profile ${p.id} ${quoted(`${p.manufacturer} ${p.productName}`)} with ${n(notes, "note")}, ${n(sources, "source")}, ` +
      `${n(prints, "print profile")} and ${n(docs, "document")}.`
    );
  });
}

export function profileNoteDeleteText(a: { profile_id: number; note_id: number }): string {
  const plain = `Deletes note ${a.note_id} of material profile ${a.profile_id}.`;
  return text(plain, () => {
    const s = schema.notes;
    const row = getDb()
      .select()
      .from(s)
      .where(and(eq(s.id, a.note_id), eq(s.profileId, a.profile_id)))
      .get();
    if (!row) return null;
    return `Deletes note ${row.id} of ${row.notedAt} ${quoted(row.body, "empty")} of material profile ${a.profile_id} ${profileLabel(a.profile_id)}.`;
  });
}

export function profileSourceDeleteText(a: { profile_id: number; source_id: number }): string {
  const plain = `Deletes source ${a.source_id} of material profile ${a.profile_id}.`;
  return text(plain, () => {
    const s = schema.sources;
    const row = getDb()
      .select()
      .from(s)
      .where(and(eq(s.id, a.source_id), eq(s.profileId, a.profile_id)))
      .get();
    if (!row) return null;
    return `Deletes source ${row.id} ${quoted(row.title ?? row.url, "untitled")} (${row.sourceType}) of material profile ${a.profile_id} ${profileLabel(a.profile_id)}.`;
  });
}

export function printProfileDeleteText(a: { profile_id: number; print_profile_id: number }): string {
  const plain = `Deletes print profile ${a.print_profile_id} of material profile ${a.profile_id}.`;
  return text(plain, () => {
    const s = schema.printProfiles;
    const row = getDb()
      .select()
      .from(s)
      .where(and(eq(s.id, a.print_profile_id), eq(s.profileId, a.profile_id)))
      .get();
    if (!row) return null;
    return `Deletes print profile ${row.id} ${quoted(row.name)} of material profile ${a.profile_id} ${profileLabel(a.profile_id)}.`;
  });
}

export function purchaseDeleteText(a: { purchase_id: number }): string {
  const plain = `Deletes purchase ${a.purchase_id} with its spools and their events.`;
  return text(plain, () => {
    const db = getDb();
    const S = schema;
    const p = db.select().from(S.purchases).where(eq(S.purchases.id, a.purchase_id)).get();
    if (!p) return null;
    const itemIds = db
      .select({ id: S.purchaseItems.id })
      .from(S.purchaseItems)
      .where(eq(S.purchaseItems.purchaseId, p.id))
      .all()
      .map((r) => r.id);
    const spools = itemIds.length
      ? db.select({ id: S.spools.id, code: S.spools.code }).from(S.spools).where(inArray(S.spools.purchaseItemId, itemIds)).all()
      : [];
    const spoolIds = spools.map((s) => s.id);
    const events = spoolIds.length
      ? countOf(db.select({ n: count() }).from(S.spoolEvents).where(inArray(S.spoolEvents.spoolId, spoolIds)).all())
      : 0;
    const codes = spools.map((s) => s.code).sort();
    const shown = codes.slice(0, MAX_CODES);
    const named = shown.length ? ` (${list(shown)}${codes.length > shown.length ? ` and ${codes.length - shown.length} more` : ""})` : "";
    const who = [p.seller ? clip(p.seller) : null, p.purchasedAt].filter(Boolean).join(", ");
    return (
      `Deletes purchase ${p.id}${who ? ` (${who})` : ""} with ${n(itemIds.length, "line")}, ${n(spools.length, "spool")}${named} ` +
      `and ${n(events, "event")}${emptyPrintsNote(printsLeftEmpty(spoolIds))}.`
    );
  });
}

export function locationDeleteText(a: { location_id: number }): string {
  const plain = `Deletes storage place ${a.location_id} with its place code.`;
  // an unknown id throws in locationPath: the plain text stands
  return text(
    plain,
    () =>
      `Deletes storage place ${a.location_id} "${clip(locationPath(a.location_id), LOCATION_PATH_MAX)}"; its place code no longer exists afterwards.`,
  );
}

export function spoolDeleteText(a: { spool_code: string }): string {
  const plain = `Deletes spool ${a.spool_code} with all of its events.`;
  return text(plain, () => {
    const db = getDb();
    const S = schema;
    const s = db.select().from(S.spools).where(eq(S.spools.code, a.spool_code)).get();
    if (!s) return null;
    const events = countOf(db.select({ n: count() }).from(S.spoolEvents).where(eq(S.spoolEvents.spoolId, s.id)).all());
    return `Deletes spool ${s.code} of profile ${s.profileId} ${profileLabel(s.profileId)} with ${n(events, "event")}${emptyPrintsNote(printsLeftEmpty([s.id]))}.`;
  });
}
