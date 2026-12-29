// What the Locations page can tell before it asks the server: why a name cannot be saved, and where a place cannot be moved.
// A convenience only: the rules are the domain's (server/locations.ts), which checks every write again. No imports from the
// server, so the client dialogs use it.

import type { TFn } from "@/i18n/core";
import type { FormState } from "./form-state";
import {
  cleanLocationName,
  isLocationName,
  joinLocationPath,
  LOCATION_NAME_MAX,
  LOCATION_PATH_MAX,
  locationNameKey,
  type LocationKind,
} from "./location-path";

/** A place as a dialog needs it. The list is in tree order: every parent stands before its children. */
export interface PlaceRef {
  id: number;
  parentId: number | null;
  name: string;
  kind: LocationKind;
}

/** A place as the picker of the spool and purchase forms shows it: with its full path and its spool counts. */
export interface PickerPlace extends PlaceRef {
  path: string;
  spoolsDirect: number;
  spoolsTotal: number;
  /** a slot that is taken: the code of the sealed or open spool in it */
  holder?: string;
}

/** What a picker holds: a place of the tree, or a text that names none ("" = no place). The form sends one of the two. */
export type PlaceChoice = { locationId: number } | { text: string };

/** What a search compares: case and accents do not count, so "zsak" finds "Zsák". */
const searchFold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("hu");

/** Whether every word of `query` stands somewhere in the path. An empty query matches everything. */
export function matchesPlaceSearch(path: string, query: string): boolean {
  const text = searchFold(path);
  return searchFold(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** A stored place as the dialogs take it (the database types the kind as a text; its writers only store a known one). */
export const placeRefOf = (l: { id: number; parentId: number | null; name: string; kind: string }): PlaceRef => ({
  id: l.id,
  parentId: l.parentId,
  name: l.name,
  kind: l.kind as LocationKind,
});

/** What a place action answers with: the form state, and on success where to go and what to say there. */
export interface PlaceFormState extends FormState {
  done?: { id: number | null; message: string };
}

/** What an action of the Slots tab answers with: on success what to say, and the token that takes the operation back. */
export interface SlotFormState extends FormState {
  done?: { message: string; token?: string };
}

/**
 * The place whose dryer a place uses: the place itself when it is bound to one, else the closest bound place above it (a slot
 * of an AMS is dried by what the AMS is bound to). Null: no dryer. `seen` only ends a loop a hand-edited database could hold.
 */
export function nearestBound<T extends { id: number; parentId: number | null; dryerProfileId: number | null }>(
  byId: ReadonlyMap<number, T>,
  id: number,
): (T & { dryerProfileId: number }) | null {
  const seen = new Set<number>();
  let place = byId.get(id);
  while (place && !seen.has(place.id)) {
    if (place.dryerProfileId !== null) return place as T & { dryerProfileId: number };
    seen.add(place.id);
    place = place.parentId === null ? undefined : byId.get(place.parentId);
  }
  return null;
}

/** "1 used up, 2 thrown out" for the spools of a place that are no longer stock; empty text when there is none. */
export function goneList(t: TFn, empty: number, discarded: number): string {
  return [
    empty > 0 ? t("locations.count.empty", { count: empty }) : "",
    discarded > 0 ? t("locations.count.discarded", { count: discarded }) : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The address of the Locations page with a place selected and a message to show. */
export function placeHref({ id, message }: { id: number | null; message: string }): string {
  return `/locations?${id === null ? "" : `id=${id}&`}ok=${encodeURIComponent(message)}`;
}

const byId = (places: readonly PlaceRef[]) => new Map(places.map((p) => [p.id, p]));

/** The names from the top level down to the place; empty for the top level itself. */
export function namesTo(places: readonly PlaceRef[], id: number | null): string[] {
  const index = byId(places);
  const names: string[] = [];
  for (let p = id === null ? undefined : index.get(id); p; p = p.parentId === null ? undefined : index.get(p.parentId))
    names.unshift(p.name);
  return names;
}

/** The ids of a place and of everything below it. */
export function subtreeOf(places: readonly PlaceRef[], id: number): Set<number> {
  const ids = new Set([id]);
  // tree order: a parent is seen before its children
  for (const p of places) if (p.parentId !== null && ids.has(p.parentId)) ids.add(p.id);
  return ids;
}

/** The longest path the subtree of `id` would have with `prefix` as the path of `id`, and which path that is. */
function longestPath(places: readonly PlaceRef[], id: number, prefix: readonly string[]): string {
  const depth = namesTo(places, id).length;
  let longest = joinLocationPath(prefix);
  for (const x of subtreeOf(places, id)) {
    const path = joinLocationPath([...prefix, ...namesTo(places, x).slice(depth)]);
    if (path.length > longest.length) longest = path;
  }
  return longest;
}

const nameTaken = (places: readonly PlaceRef[], parentId: number | null, name: string, self: number | null): boolean =>
  places.some((p) => p.parentId === parentId && p.id !== self && locationNameKey(p.name) === locationNameKey(name));

export type NameProblem =
  { kind: "slash" } | { kind: "long" } | { kind: "taken" } | { kind: "path"; length: number } | { kind: "subpath"; path: string };

/**
 * Why `raw` cannot be the name of a place in `parentId` (`self`: the place being renamed, null for a new one), or null. An
 * empty name has no problem to report: the save button is off for it anyway.
 */
export function nameProblem(places: readonly PlaceRef[], parentId: number | null, raw: string, self: number | null): NameProblem | null {
  const name = cleanLocationName(raw);
  if (name === "") return null;
  if (name.includes("/")) return { kind: "slash" };
  if (!isLocationName(name)) return { kind: "long" };
  if (nameTaken(places, parentId, name, self)) return { kind: "taken" };
  const prefix = [...namesTo(places, parentId), name];
  const own = joinLocationPath(prefix);
  if (own.length > LOCATION_PATH_MAX) return { kind: "path", length: own.length };
  if (self !== null) {
    const longest = longestPath(places, self, prefix);
    if (longest.length > LOCATION_PATH_MAX) return { kind: "subpath", path: longest };
  }
  return null;
}

export const LOCATION_LIMITS = { name: LOCATION_NAME_MAX, path: LOCATION_PATH_MAX } as const;

export type MoveBlock = "current" | "own" | "slot" | "taken" | "path";

export interface MoveTarget {
  /** null: the top level */
  id: number | null;
  name: string | null;
  depth: number;
  block: MoveBlock | null;
}

/** Every place (and the top level) as a new parent of `id`, with the reason when it cannot be one. */
export function moveTargets(places: readonly PlaceRef[], id: number): MoveTarget[] {
  const moved = places.find((p) => p.id === id);
  if (!moved) return [];
  const own = subtreeOf(places, id);
  const blockOf = (target: PlaceRef | null): MoveBlock | null => {
    const parentId = target?.id ?? null;
    if (parentId === moved.parentId) return "current";
    if (target && own.has(target.id)) return "own";
    if (target?.kind === "slot") return "slot";
    if (nameTaken(places, parentId, moved.name, id)) return "taken";
    if (longestPath(places, id, [...namesTo(places, parentId), moved.name]).length > LOCATION_PATH_MAX) return "path";
    return null;
  };
  return [
    { id: null, name: null, depth: 0, block: blockOf(null) },
    ...places.map((p) => ({ id: p.id, name: p.name, depth: namesTo(places, p.id).length, block: blockOf(p) })),
  ];
}
