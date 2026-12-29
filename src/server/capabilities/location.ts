import { z, ZodError } from "zod";
import { AppError } from "@/i18n/errors";
import { LOCATION_KINDS } from "@/lib/location-path";
import {
  createLocation,
  deleteLocation,
  locationSubtreeIds,
  locationTree,
  moveLocation,
  resolveLocationPath,
  updateLocation,
  type LocationNode,
} from "../locations";
import { locationDeleteText } from "./confirm-text";
import { pageInput, pageOf } from "./read-page";
import { listItemOf, spoolRows } from "./spool-read";
import { defineCapability } from "./types";

// The tree of storage places. The rules are the domain's (server/locations.ts); an entry here only translates names and shapes.
// The equipment of a place (printer_profile_id, dryer_profile_id) is shown but cannot be set yet: nothing an agent can call
// lists those ids.

const locationId = z.number().int().positive();

const viewOf = (n: LocationNode) => ({
  id: n.id,
  parent_id: n.parentId,
  name: n.name,
  kind: n.kind,
  code: n.code,
  path: n.path,
  sort_order: n.sortOrder,
  notes: n.notes,
  printer_profile_id: n.printerProfileId,
  dryer_profile_id: n.dryerProfileId,
});

const countedViewOf = (n: LocationNode) => ({ ...viewOf(n), spools_direct: n.spoolsDirect, spools_total: n.spoolsTotal });

function nodeIn(tree: LocationNode[], id: number | null): LocationNode {
  const node = tree.find((n) => n.id === id);
  if (!node) throw new AppError("location.error.notFound");
  return node;
}

/** The place as it is now: what a writer answers with. */
const stateOf = (id: number) => viewOf(nodeIn(locationTree(), id));

const refuse = (path: string[], message: string) => new ZodError([{ code: "custom", path, message }]);

export const locationCapabilities = [
  defineCapability({
    name: "location_tree",
    description:
      "The storage places as a tree, parents before their children: each with its id, parent_id, name, kind, place code, full " +
      "path, sort_order, notes and equipment ids, and the number of spools in it (spools_direct) and in it together with " +
      "everything below (spools_total; empty and discarded spools count). With parent_id: that place and what is below it. " +
      "An unknown id is not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ parent_id: locationId.optional().describe("only this place and what is below it") }),
    run: (a) => {
      const tree = locationTree();
      if (a.parent_id === undefined) return { locations: tree.map(countedViewOf) };
      nodeIn(tree, a.parent_id);
      const below = new Set(locationSubtreeIds(a.parent_id));
      return { locations: tree.filter((n) => below.has(n.id)).map(countedViewOf) };
    },
  }),
  defineCapability({
    name: "location_get",
    description:
      "One storage place, named by exactly one of location_id, code (the place code) or path (the full path from the top level, " +
      'for example "Room / Shelf"): the place, the places directly in it with their spool counts, and its spools as spool_list ' +
      "shows them, ordered by code. include_subtree (default true) takes the spools of everything below as well. limit is 1 to " +
      "200 (default 50), offset the spools to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      location_id: locationId.optional(),
      code: z.string().trim().min(1).optional().describe("the place code"),
      path: z.string().trim().min(1).optional().describe('the full path, levels separated by " / "'),
      include_subtree: z.boolean().optional().describe("false: only the spools of the place itself"),
      ...pageInput,
    }),
    run: (a) => {
      if ([a.location_id, a.code, a.path].filter((v) => v !== undefined).length !== 1)
        throw refuse([], "Give exactly one of location_id, code or path.");
      const tree = locationTree();
      let node: LocationNode;
      if (a.location_id !== undefined) node = nodeIn(tree, a.location_id);
      else if (a.path !== undefined) node = nodeIn(tree, resolveLocationPath(a.path));
      else {
        const code = a.code!.toUpperCase();
        node = nodeIn(tree, tree.find((n) => n.code === code)?.id ?? null);
      }
      const within = new Set(a.include_subtree === false ? [node.id] : locationSubtreeIds(node.id));
      const page = pageOf(
        spoolRows().filter((r) => r.view.locationId !== null && within.has(r.view.locationId)),
        a,
        listItemOf,
      );
      return {
        location: viewOf(node),
        children: tree.filter((n) => n.parentId === node.id).map(countedViewOf),
        spools: page.items,
        total: page.total,
        has_more: page.has_more,
      };
    },
  }),
  defineCapability({
    name: "location_save",
    description:
      "Create a storage place (without location_id) or change one (with location_id). name and kind are always needed. " +
      "parent_id is for a new place only: an existing one is moved with location_move. When changing, a notes or sort_order " +
      "you leave out keeps its value and notes null clears it. A new name is written into the location text of every spool " +
      "below. Returns the place.",
    kind: "write",
    actions: ["createLocationAction", "renameLocationAction"],
    clientRef: true,
    input: z.object({
      location_id: locationId.optional().describe("the place to change; left out: a new place"),
      name: z.string().describe('1 to 60 characters, without "/"'),
      kind: z.enum(LOCATION_KINDS),
      parent_id: locationId.nullable().optional().describe("a new place only: where it goes; null or left out: the top level"),
      notes: z.string().max(4000).nullable().optional(),
      sort_order: z.number().int().optional().describe("the order among the places of one parent, lowest first"),
    }),
    run: (a) => {
      const fields = { name: a.name, kind: a.kind, notes: a.notes, sortOrder: a.sort_order };
      if (a.location_id === undefined) {
        const made = createLocation({ ...fields, parentId: a.parent_id ?? null });
        return { location: stateOf(made.id) };
      }
      if (a.parent_id !== undefined) throw refuse(["parent_id"], "A place is moved with location_move, not with location_save.");
      updateLocation(a.location_id, fields);
      return { location: stateOf(a.location_id) };
    },
  }),
  defineCapability({
    name: "location_move",
    description:
      "Put a storage place, with everything in it, into another one (parent_id null: to the top level). The location text of " +
      "every spool below follows and each gets a history row. Returns the place and the number of spools moved (0 when the " +
      "place is there already).",
    kind: "write",
    actions: ["moveLocationAction"],
    idempotent: true,
    input: z.object({
      location_id: locationId,
      parent_id: locationId.nullable().describe("the new parent; null: the top level"),
    }),
    run: (a) => {
      const { movedSpools } = moveLocation(a.location_id, a.parent_id);
      return { location: stateOf(a.location_id), moved_spools: movedSpools };
    },
  }),
  defineCapability({
    name: "location_delete",
    description: "Delete an empty storage place (no place and no spool in it); its place code is gone with it. This cannot be undone.",
    kind: "destructive",
    actions: ["deleteLocationAction"],
    input: z.object({ location_id: locationId }),
    confirmText: locationDeleteText,
    run: (a) => {
      deleteLocation(a.location_id);
      return { deleted: true };
    },
  }),
];
