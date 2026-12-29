import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import type { TFn } from "@/i18n/core";
import {
  cleanLocationName,
  isLocationName,
  joinLocationPath,
  LOCATION_PATH_MAX,
  locationNameKey,
  locationPathKeys,
  type LocationKind,
} from "@/lib/location-path";
import { nameProblem, type PlaceRef } from "@/lib/location-rules";
import { rankSpellings } from "@/lib/rank-spellings";
import { audit } from "./audit";
import { createLocation, listLocations, resolveLocationText } from "./locations";
import { reindexProfile } from "./search";
import { storedT } from "./settings";
import { occupiesSlot, setSpoolLocation } from "./stock/spool-location";

// Taking over the location texts typed before the storage tree existed. A pure PLANNER (it writes nothing) and an APPLY that
// works the very same plan out again inside its transaction, refuses it when the fingerprint of the preview no longer matches,
// and then carries out exactly the lists of that plan. So what the preview shows is what happens.

export const CONVERT_ACTIONS = ["new_root", "path", "existing", "keep"] as const;
export type ConvertAction = (typeof CONVERT_ACTIONS)[number];

/** The most texts and the most storage methods one choice takes. */
export const CONVERT_ITEMS_MAX = 1000;
export const CONVERT_METHODS_MAX = 100;

/** What the user chose. A text that is not listed stays a text (`keep`). */
export const convertInput = z.strictObject({
  items: z
    .array(
      z.strictObject({
        text: z.string().min(1),
        action: z.enum(CONVERT_ACTIONS),
        locationId: z.number().int().positive().nullish(),
      }),
    )
    .max(CONVERT_ITEMS_MAX)
    .optional(),
  /** the storage methods whose sealed and open spools get a vacuum bag each */
  bagStorageMethods: z.array(z.string().min(1)).max(CONVERT_METHODS_MAX).optional(),
});
export type ConvertInput = z.infer<typeof convertInput>;

export interface ConvertSuggestion {
  action: ConvertAction;
  /** of the place an `existing` suggestion names */
  locationId: number | null;
}

export interface ConvertText {
  /** the most frequent spelling of the group */
  text: string;
  spools: number;
  suggestion: ConvertSuggestion;
}

export interface ConvertStorageMethod {
  text: string;
  /** the sealed and open spools that have it */
  spools: number;
}

/** A place the plan creates; `id` is negative (it is not there yet), its parent stands before it in the list. */
export interface NewPlace {
  id: number;
  parentId: number | null;
  name: string;
  kind: LocationKind;
  path: string;
}

export interface ConvertLink {
  text: string;
  action: Exclude<ConvertAction, "keep">;
  path: string;
  /** null: a place the plan creates */
  locationId: number | null;
  spoolCodes: string[];
}

export interface ConvertBag {
  spoolCode: string;
  name: string;
  path: string;
}

export type BagSkipReason = "already_bagged" | "in_slot" | "text_kept";

export interface ConvertProblem {
  code: "slot_taken" | "under_slot" | "name" | "path_too_long" | "unknown_location";
  /** the location text it is about; null for a problem of a bag */
  text: string | null;
  /** the place or name in question */
  detail: string;
}

export interface ConvertPlan {
  texts: ConvertText[];
  storageMethods: ConvertStorageMethod[];
  newPlaces: NewPlace[];
  links: ConvertLink[];
  bags: ConvertBag[];
  bagsSkipped: { spoolCode: string; reason: BagSkipReason }[];
  /**
   * The sealed spools a link puts into a slot. A conversion records where a spool already is and loads nothing, so they stay
   * sealed; the preview names them.
   */
  sealedInSlots: { spoolCode: string; path: string }[];
  kept: { text: string; spools: number }[];
  counts: { newPlaces: number; linkedSpools: number; bags: number; keptSpools: number };
  problems: ConvertProblem[];
  fingerprint: string;
}

/** What the apply step writes; the database ids in it never leave this module. */
interface Writes {
  /** `target`: the place the spool ends in (negative: one of the new places), `bag`: the name of its own bag in that place */
  spools: { id: number; profileId: number; target: number | null; bag: string | null }[];
}

interface Planned {
  plan: ConvertPlan;
  writes: Writes;
  /** an item names a text no spool has, or a storage method none has */
  unknown: string | null;
}

/**
 * The next free name of an automatically named bag: "Bag 0001" and on, the first number no place of the tree has. The name is
 * added to `taken` (the name keys in use), so the next call gives the next one.
 */
export function freeBagName(taken: Set<string>, t: TFn): string {
  for (let n = 1; ; n++) {
    const name = t("location.bagName", { n: String(n).padStart(4, "0") });
    const key = locationNameKey(name);
    if (taken.has(key)) continue;
    taken.add(key);
    return name;
  }
}

/** What two texts are one group by: the levels of a path, so "A/B" and "A / B" are the same. */
const textKey = (text: string): string => locationPathKeys(text)?.join(" / ") ?? locationNameKey(text);

/** The levels of a text read as a path, as names; a level may turn out to be no name. */
const levelsOf = (text: string): string[] => text.split("/").map(cleanLocationName);

function suggest(text: string, db: DBX): ConvertSuggestion {
  const found = resolveLocationText(text, db);
  if (found !== null) return { action: "existing", locationId: found };
  if (text.includes("/")) return { action: levelsOf(text).every(isLocationName) ? "path" : "keep", locationId: null };
  return { action: isLocationName(cleanLocationName(text)) ? "new_root" : "keep", locationId: null };
}

/** The non-demo spools with what the plan needs of them, in code order. */
const spoolFacts = (db: DBX) =>
  db
    .select({
      id: schema.spools.id,
      code: schema.spools.code,
      profileId: schema.spools.profileId,
      status: schema.spools.status,
      location: schema.spools.location,
      locationId: schema.spools.locationId,
      storageMethod: schema.spools.storageMethod,
    })
    .from(schema.spools)
    .where(eq(schema.spools.isDemo, false))
    .orderBy(asc(schema.spools.code))
    .all();

type Facts = ReturnType<typeof spoolFacts>[number];

/** The spools of each group, keyed by `keyOf`, with the most frequent spelling; most spools first, then alphabetically. */
function grouped(spools: Facts[], valueOf: (s: Facts) => string | null, keyOf: (value: string) => string) {
  const groups = new Map<string, { spools: Facts[]; spellings: Map<string, number> }>();
  for (const s of spools) {
    const value = valueOf(s)?.trim();
    if (!value) continue;
    const key = keyOf(value);
    const group = groups.get(key) ?? { spools: [], spellings: new Map<string, number>() };
    group.spools.push(s);
    group.spellings.set(value, (group.spellings.get(value) ?? 0) + 1);
    groups.set(key, group);
  }
  return [...groups]
    .map(([key, g]) => {
      const rows = [...g.spellings].map(([value, n]) => ({ value, n }));
      return { key, text: rankSpellings(rows, 1)[0]!, spools: g.spools };
    })
    .sort((a, b) => b.spools.length - a.spools.length || a.text.localeCompare(b.text, "hu"));
}

/** The tree as it is, growing by the places the plan adds (negative ids). */
class PlannedTree {
  readonly places: (PlaceRef & { path: string })[] = [];
  readonly added: NewPlace[] = [];
  private readonly byId = new Map<number, PlaceRef & { path: string }>();
  private readonly byName = new Map<string, number>();

  constructor(rows: ReturnType<typeof listLocations>) {
    const childrenOf = new Map<number | null, typeof rows>();
    for (const l of rows) childrenOf.set(l.parentId, [...(childrenOf.get(l.parentId) ?? []), l]);
    // parents before children, as `nameProblem` and the apply step need them
    const walk = (parentId: number | null) => {
      for (const l of childrenOf.get(parentId) ?? []) {
        this.put({ id: l.id, parentId, name: l.name, kind: l.kind as LocationKind });
        walk(l.id);
      }
    };
    walk(null);
  }

  /** Takes back the places added since `mark` (the number of added ones then): a refused text adds no place. */
  rollback(mark: number) {
    while (this.added.length > mark) {
      const { id, parentId, name } = this.added.pop()!;
      this.places.pop();
      this.byId.delete(id);
      this.byName.delete(`${parentId ?? 0}:${locationNameKey(name)}`);
    }
  }

  private put(place: PlaceRef): PlaceRef & { path: string } {
    const above = place.parentId === null ? null : this.byId.get(place.parentId)!;
    const full = { ...place, path: above ? joinLocationPath([above.path, place.name]) : place.name };
    this.places.push(full);
    this.byId.set(full.id, full);
    this.byName.set(`${full.parentId ?? 0}:${locationNameKey(full.name)}`, full.id);
    return full;
  }

  get(id: number) {
    return this.byId.get(id);
  }

  /** The place called `name` in `parentId`, the planned ones included. */
  child(parentId: number | null, name: string) {
    const id = this.byName.get(`${parentId ?? 0}:${locationNameKey(name)}`);
    return id === undefined ? undefined : this.byId.get(id);
  }

  add(parentId: number | null, name: string, kind: LocationKind) {
    const place = this.put({ id: -(this.added.length + 1), parentId, name, kind });
    this.added.push({ id: place.id, parentId, name, kind, path: place.path });
    return place;
  }

  /** The place and everything above it. */
  *chain(id: number | null) {
    for (let p = id === null ? undefined : this.byId.get(id); p; p = p.parentId === null ? undefined : this.byId.get(p.parentId)) yield p;
  }
}

/** The place a chosen action puts the spools of a text into, or the problem that stops it. Adds what is missing to the tree. */
function targetOf(
  tree: PlannedTree,
  text: string,
  item: { action: Exclude<ConvertAction, "keep">; locationId?: number | null },
): { id: number } | { problem: Omit<ConvertProblem, "text"> } {
  if (item.action === "existing") {
    const found = item.locationId == null ? undefined : tree.get(item.locationId);
    return found ? { id: found.id } : { problem: { code: "unknown_location", detail: String(item.locationId ?? "") } };
  }
  const names = item.action === "new_root" ? [cleanLocationName(text)] : levelsOf(text);
  const mark = tree.added.length;
  let parentId: number | null = null;
  for (const [depth, name] of names.entries()) {
    const there = tree.child(parentId, name);
    if (there) {
      parentId = there.id;
      continue;
    }
    const above = parentId === null ? null : tree.get(parentId)!;
    // an empty level is no name; `nameProblem` leaves that one to its dialog
    const problem = above?.kind === "slot" ? "under_slot" : name === "" ? "name" : nameProblem(tree.places, parentId, name, null)?.kind;
    if (problem) {
      tree.rollback(mark);
      if (problem === "under_slot") return { problem: { code: "under_slot", detail: above!.path } };
      if (problem === "path") return { problem: { code: "path_too_long", detail: joinLocationPath(names) } };
      return { problem: { code: "name", detail: name } };
    }
    parentId = tree.add(parentId, name, depth === 0 ? "room" : "other").id;
  }
  return { id: parentId! };
}

function planned(input: ConvertInput, db: DBX): Planned {
  const items = new Map<string, NonNullable<ConvertInput["items"]>[number]>();
  for (const item of input.items ?? []) {
    const key = textKey(item.text);
    if (items.has(key)) throw new AppError("location.convert.error.duplicate", { text: item.text });
    items.set(key, item);
  }
  const methodKeys = new Set((input.bagStorageMethods ?? []).map(locationNameKey));

  const spools = spoolFacts(db);
  const loose = grouped(
    spools.filter((s) => s.locationId === null),
    (s) => s.location,
    textKey,
  );
  const methods = grouped(
    spools.filter((s) => occupiesSlot(s.status)),
    (s) => s.storageMethod,
    locationNameKey,
  );

  const textKeys = new Set(loose.map((g) => g.key));
  const knownMethods = new Set(methods.map((g) => g.key));
  const unknown =
    [...items].find(([key]) => !textKeys.has(key))?.[1].text ??
    (input.bagStorageMethods ?? []).find((m) => !knownMethods.has(locationNameKey(m))) ??
    null;

  const rows = listLocations(db);
  const tree = new PlannedTree(rows);
  const problems: ConvertProblem[] = [];
  const links: ConvertLink[] = [];
  const kept: ConvertPlan["kept"] = [];
  /** spool id -> the place its text is linked to */
  const linked = new Map<number, number>();
  /** the spools whose text stays a text */
  const textStays = new Set<number>();
  /** slot id -> the link of the first text that goes into it */
  const intoSlots = new Map<number, ConvertLink>();

  for (const group of loose) {
    const item = items.get(group.key);
    const action = item?.action ?? "keep";
    const target = action === "keep" ? null : targetOf(tree, group.text, { action, locationId: item!.locationId });
    if (target && "id" in target) {
      for (const s of group.spools) linked.set(s.id, target.id);
      const place = tree.get(target.id)!;
      const link: ConvertLink = {
        text: group.text,
        action: action as ConvertLink["action"],
        path: place.path,
        locationId: target.id > 0 ? target.id : null,
        spoolCodes: group.spools.map((s) => s.code),
      };
      links.push(link);
      if (place.kind === "slot" && !intoSlots.has(place.id)) intoSlots.set(place.id, link);
      continue;
    }
    if (target) problems.push({ ...target.problem, text: group.text });
    for (const s of group.spools) textStays.add(s.id);
    kept.push({ text: group.text, spools: group.spools.length });
  }

  // two holders for one slot: the demo spools hold one as well, so the slot is read from every spool
  const inSlot = db
    .select({ code: schema.spools.code, status: schema.spools.status, locationId: schema.spools.locationId })
    .from(schema.spools)
    .innerJoin(schema.locations, eq(schema.locations.id, schema.spools.locationId))
    .where(eq(schema.locations.kind, "slot"))
    .orderBy(asc(schema.spools.code))
    .all();
  for (const [slot, link] of intoSlots) {
    const coming = spools.filter((s) => linked.get(s.id) === slot && occupiesSlot(s.status)).length;
    const there = inSlot.filter((s) => s.locationId === slot && occupiesSlot(s.status)).length;
    if (coming > 0 && coming + there > 1) problems.push({ code: "slot_taken", text: link.text, detail: link.path });
  }

  const sealedInSlots = spools.flatMap((s) => {
    const place = s.status === "sealed" && linked.has(s.id) ? tree.get(linked.get(s.id)!)! : null;
    return place?.kind === "slot" ? [{ spoolCode: s.code, path: place.path }] : [];
  });

  // the bags, in code order; their names are taken from what neither the tree nor the plan uses
  const t = storedT(db);
  const taken = new Set(tree.places.map((p) => locationNameKey(p.name)));
  const bags: ConvertBag[] = [];
  const bagsSkipped: ConvertPlan["bagsSkipped"] = [];
  const bagOf = new Map<number, string>();
  for (const s of spools) {
    if (!occupiesSlot(s.status) || !s.storageMethod?.trim() || !methodKeys.has(locationNameKey(s.storageMethod))) continue;
    const place = linked.get(s.id) ?? s.locationId;
    const reason: BagSkipReason | null = [...tree.chain(place)].some((p) => p.kind === "vacbag")
      ? "already_bagged"
      : place !== null && tree.get(place)!.kind === "slot"
        ? "in_slot"
        : // a kept text is lost when the spool goes into a place
          textStays.has(s.id)
          ? "text_kept"
          : null;
    if (reason) {
      bagsSkipped.push({ spoolCode: s.code, reason });
      continue;
    }
    const name = freeBagName(taken, t);
    const path = place === null ? name : joinLocationPath([tree.get(place)!.path, name]);
    if (path.length > LOCATION_PATH_MAX) problems.push({ code: "path_too_long", text: null, detail: path });
    bagOf.set(s.id, name);
    bags.push({ spoolCode: s.code, name, path });
  }

  const writes: Writes = {
    spools: spools
      .filter((s) => linked.has(s.id) || bagOf.has(s.id))
      .map((s) => ({ id: s.id, profileId: s.profileId, target: linked.get(s.id) ?? s.locationId, bag: bagOf.get(s.id) ?? null })),
  };

  const plan: ConvertPlan = {
    texts: loose.map((g) => ({ text: g.text, spools: g.spools.length, suggestion: suggest(g.text, db) })),
    storageMethods: methods.map((g) => ({ text: g.text, spools: g.spools.length })),
    newPlaces: tree.added,
    links,
    bags,
    bagsSkipped,
    sealedInSlots,
    kept,
    counts: {
      newPlaces: tree.added.length,
      linkedSpools: linked.size,
      bags: bags.length,
      keptSpools: textStays.size,
    },
    problems,
    fingerprint: "",
  };

  // the plan itself, the choice as it was made (order and listed `keep`s aside), the tree, and every spool it looks at or moves
  plan.fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        plan,
        items: [...items]
          .filter(([, i]) => i.action !== "keep")
          .map(([key, i]) => [key, i.action, i.action === "existing" ? (i.locationId ?? null) : null])
          .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
        methods: [...methodKeys].sort(),
        tree: [...rows].sort((a, b) => a.id - b.id).map((l) => [l.id, l.parentId, l.name, l.kind]),
        spools: spools.map((s) => [s.id, s.status, s.location, s.locationId, s.storageMethod]),
        slots: inSlot.map((s) => [s.code, s.status, s.locationId]),
      }),
    )
    .digest("hex");

  return { plan, writes, unknown };
}

/** How many spools still have their place only as a text (the demo ones aside): the Locations page offers to take them over. */
export function unlinkedSpoolCount(db: DBX = getDb()): number {
  return spoolFacts(db).filter((s) => s.locationId === null && s.location?.trim()).length;
}

const refuseUnknown = (unknown: string | null): void => {
  if (unknown !== null) throw new AppError("location.convert.error.unknown", { text: unknown });
};

/** The preview: nothing is written. With no choice it lists the texts and the storage methods, and the plan is empty. */
export function planLocationConvert(input: ConvertInput = {}, db: DBX = getDb()): ConvertPlan {
  const { plan, unknown } = planned(input, db);
  refuseUnknown(unknown);
  return plan;
}

/**
 * Carries the previewed plan out in one transaction. Refused, with nothing written, when what the preview was made from has
 * changed (a repeated call too: the first one changed it) or the plan has a problem.
 */
export function applyLocationConvert(input: ConvertInput, fingerprint: string, db: DBX = getDb()): ConvertPlan {
  const write = (tx: DBX): ConvertPlan => {
    const { plan, writes, unknown } = planned(input, tx);
    // first: after a change (a second apply) a chosen text may be gone, and that is a stale preview, not a wrong input
    if (plan.fingerprint !== fingerprint) throw new AppError("location.convert.error.stale");
    refuseUnknown(unknown);
    if (plan.problems.length) throw new AppError("location.convert.error.problems");
    if (writes.spools.length === 0 && plan.newPlaces.length === 0) return plan;

    const created = new Map<number, number>();
    const real = (id: number | null) => (id === null || id > 0 ? id : created.get(id)!);
    for (const place of plan.newPlaces)
      created.set(place.id, createLocation({ name: place.name, kind: place.kind, parentId: real(place.parentId) }, tx, { log: false }).id);

    const now = new Date().toISOString();
    for (const spool of writes.spools) {
      let target = real(spool.target);
      if (spool.bag !== null) target = createLocation({ name: spool.bag, kind: "vacbag", parentId: target }, tx, { log: false }).id;
      // one write to the final place, so the spool gets one history row from its old text
      const { changed } = setSpoolLocation(tx, spool.id, { locationId: target! }, { reason: "move", reindex: false });
      if (changed) tx.update(schema.spools).set({ updatedAt: now }).where(eq(schema.spools.id, spool.id)).run();
    }
    for (const profileId of new Set(writes.spools.map((s) => s.profileId))) reindexProfile(profileId, tx);

    const { newPlaces, linkedSpools, bags, keptSpools } = plan.counts;
    const summary = storedT(tx)("audit.location.convert", { places: newPlaces, spools: linkedSpools, bags, kept: keptSpools });
    audit("location", null, "convert", summary, tx);
    return plan;
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}
