import { z, ZodError } from "zod";
import { AppError } from "@/i18n/errors";
import { LOCATION_KINDS, LOCATION_NAME_MAX } from "@/lib/location-path";
import { qrDrawing, qrSvg } from "@/lib/qr";
import {
  applyLocationConvert,
  CONVERT_ACTIONS,
  CONVERT_ITEMS_MAX,
  CONVERT_METHODS_MAX,
  planLocationConvert,
  type ConvertAction,
  type ConvertPlan,
} from "../location-convert";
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
import { labelOf } from "../labels";
import { resolveLabelBaseUrl } from "../label-url";
import { storedLocale } from "../settings";
import { slotList, type SlotOccupant } from "../slots";
import { bagOpenText, createBag, openBag } from "../stock/spool-bags";
import { moveSpools } from "../stock/spool-move";
import { locationDeleteText } from "./confirm-text";
import { pageInput, pageOf } from "./read-page";
import { listItemOf, spoolRows, spoolStatesOf } from "./spool-read";
import { defineCapability } from "./types";

// The tree of storage places, and the spools in its slots. The rules are the domain's (server/locations.ts, server/slots.ts,
// server/stock/spool-move.ts); an entry here only translates names and shapes. The dryer of a place (dryer_profile_id, an id
// equipment_get lists) can be set; its printer_profile_id is only shown: nothing an agent can call lists those ids.

const locationId = z.number().int().positive();

/** The most moves one batch takes. */
const SPOOL_MOVE_MAX = 50;

/** The choice of a conversion, shared by the preview and the apply. */
const convertChoice = {
  items: z
    .array(
      z.strictObject({
        text: z.string().min(1).describe("a location text as the preview lists it"),
        action: z
          .enum(CONVERT_ACTIONS)
          .describe(
            'new_root: a top-level place with the whole text as its name; path: the text split at "/" into levels; ' +
              "existing: the place location_id names; keep: it stays a text",
          ),
        location_id: locationId.optional().describe("with existing: the place"),
      }),
    )
    .max(CONVERT_ITEMS_MAX)
    .optional()
    .describe("what to do with each text; a text left out stays a text"),
  bag_storage_methods: z
    .array(z.string().min(1))
    .max(CONVERT_METHODS_MAX)
    .optional()
    .describe("storage methods (as the preview lists them) whose sealed and open spools get a vacuum bag each"),
};

const choiceOf = (a: { items?: { text: string; action: ConvertAction; location_id?: number }[]; bag_storage_methods?: string[] }) => ({
  items: a.items?.map((i) => ({ text: i.text, action: i.action, locationId: i.location_id })),
  bagStorageMethods: a.bag_storage_methods,
});

/** The plan of a conversion as an agent reads it: a place that is not there yet has no id. */
const convertView = (p: ConvertPlan) => ({
  plan: {
    new_places: p.newPlaces.map((n) => ({ path: n.path, name: n.name, kind: n.kind })),
    links: p.links.map((l) => ({
      text: l.text,
      action: l.action,
      path: l.path,
      location_id: l.locationId,
      spool_codes: l.spoolCodes,
    })),
    bags: p.bags.map((b) => ({ spool_code: b.spoolCode, name: b.name, path: b.path })),
    bags_skipped: p.bagsSkipped.map((b) => ({ spool_code: b.spoolCode, reason: b.reason })),
    sealed_in_slots: p.sealedInSlots.map((s) => ({ spool_code: s.spoolCode, path: s.path })),
    kept: p.kept,
  },
  counts: {
    new_places: p.counts.newPlaces,
    linked_spools: p.counts.linkedSpools,
    bags: p.counts.bags,
    kept_spools: p.counts.keptSpools,
  },
});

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
    name: "location_label",
    description:
      "The label of one storage place or one spool, named by exactly one of location_id or spool_code: its code, the address " +
      "its QR code carries (url), the large line (title), the small lines (lines) and the QR code as an SVG document (qr_svg), " +
      "for a 62 x 29 mm label. The texts are in the language of the app. The address starts with the base address of the labels " +
      "(settings_label_base_url_save); with none set the call is refused (rule_violation). An unknown place or code is " +
      "not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      location_id: locationId.optional(),
      spool_code: z.string().trim().min(1).optional().describe("the spool code, for example FC-0001"),
    }),
    run: (a) => {
      if ((a.location_id === undefined) === (a.spool_code === undefined))
        throw refuse([], "Give exactly one of location_id or spool_code.");
      // an agent looks at no page: only the saved address counts
      const base = resolveLabelBaseUrl(null);
      if (base === null) throw new AppError("label.error.noBaseUrl");
      const target = a.location_id !== undefined ? { locationId: a.location_id } : { spoolCode: a.spool_code! };
      const label = labelOf(target, base, storedLocale());
      return { ...label, qr_svg: qrSvg(qrDrawing(label.url)) };
    },
  }),
  defineCapability({
    name: "location_save",
    description:
      "Create a storage place (without location_id) or change one (with location_id). name and kind are always needed. " +
      "parent_id is for a new place only: an existing one is moved with location_move. When changing, a notes, sort_order or " +
      "dryer_profile_id you leave out keeps its value and notes null clears it. dryer_profile_id (a dryer id from " +
      "equipment_get) binds the place to that dryer, null unbinds it. A new name is written into the location text of every " +
      "spool below. Returns the place.",
    kind: "write",
    actions: ["createLocationAction", "renameLocationAction", "addHolderAction"],
    clientRef: true,
    input: z.object({
      location_id: locationId.optional().describe("the place to change; left out: a new place"),
      name: z.string().describe('1 to 60 characters, without "/"'),
      kind: z.enum(LOCATION_KINDS),
      parent_id: locationId.nullable().optional().describe("a new place only: where it goes; null or left out: the top level"),
      notes: z.string().max(4000).nullable().optional(),
      sort_order: z.number().int().optional().describe("the order among the places of one parent, lowest first"),
      dryer_profile_id: z.number().int().positive().nullable().optional().describe("the dryer of the place; null: none"),
    }),
    run: (a) => {
      const fields = { name: a.name, kind: a.kind, notes: a.notes, sortOrder: a.sort_order, dryerProfileId: a.dryer_profile_id };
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
  defineCapability({
    name: "spool_move",
    description:
      "Move spools between storage places in one batch: loading a slot, swapping and unloading are all this. moves is 1 to 50 " +
      "items of {spool_code, to_location_id} (null: no place), applied in order; a spool may come twice. A slot holds one " +
      "sealed or open spool, judged on the state the whole batch leaves, so two slots can trade. A spool that holds a slot " +
      "which the batch fills, and that the batch does not move, goes back to its home (the last place that was not a slot); " +
      "an empty or discarded one left there loses its place. A sealed spool that comes into a slot is recorded as opened " +
      "today unless mark_opened is false. new_bag puts a spool into a new bag of its own under to_location_id (only a sealed " +
      "or open spool; a spool named twice is refused). Refused as a whole (rule_violation, nothing written) when an empty or discarded " +
      "spool would go into a slot, two spools would hold one slot, or a spool to push out has no home. Returns the spools " +
      "the batch names (spools) and the ones it pushed out (displaced).",
    kind: "write",
    actions: ["slotMoveAction"],
    clientRef: true,
    input: z.object({
      moves: z
        .array(
          z.strictObject({
            spool_code: z.string().min(1).describe("the spool code, for example FC-0001"),
            to_location_id: locationId.nullable().describe("where it goes; null: no place"),
            new_bag: z
              .boolean()
              .optional()
              .describe("true: the spool goes into a new bag of its own, made under to_location_id (null: the top level)"),
          }),
        )
        .min(1)
        .max(SPOOL_MOVE_MAX),
      mark_opened: z.boolean().optional().describe("false: a sealed spool that comes into a slot stays sealed"),
    }),
    run: (a) => {
      const { spoolIds, displacedIds } = moveSpools({
        moves: a.moves.map((m) => ({ spoolCode: m.spool_code, toLocationId: m.to_location_id, newBag: m.new_bag })),
        markOpened: a.mark_opened,
      });
      // one read of the catalogue for both lists
      const states = spoolStatesOf([...spoolIds, ...displacedIds]);
      return { spools: states.slice(0, spoolIds.length), displaced: states.slice(spoolIds.length) };
    },
  }),
  defineCapability({
    name: "location_convert_preview",
    description:
      "Show how the location texts that name no storage place can be taken into the tree. texts lists them (demo spools left " +
      "out) with the number of spools and a suggested action, storage_methods the storage methods of the sealed and open " +
      "spools. With items and/or bag_storage_methods, plan says what location_convert_apply would do: the new places, the " +
      "links, the vacuum bags, the spools that get none and why (already_bagged, in_slot, text_kept), the sealed spools that go " +
      "into a slot and stay sealed (a conversion loads nothing) and the texts kept. " +
      "problems must be empty to apply. Returns a fingerprint. An unknown or repeated text is rule_violation. Writes nothing.",
    // a read with a body: the input is a list of items, which a query string cannot carry
    kind: "read",
    body: true,
    actions: ["previewLocationConvertAction"],
    input: z.object(convertChoice),
    run: (a) => {
      const plan = planLocationConvert(choiceOf(a));
      return {
        texts: plan.texts.map((t) => ({
          text: t.text,
          spools: t.spools,
          suggestion: { action: t.suggestion.action, location_id: t.suggestion.locationId },
        })),
        storage_methods: plan.storageMethods,
        ...convertView(plan),
        problems: plan.problems,
        fingerprint: plan.fingerprint,
      };
    },
  }),
  defineCapability({
    name: "location_convert_apply",
    description:
      "Carry out what location_convert_preview showed: the same items and bag_storage_methods with its fingerprint. All of it " +
      "is written or nothing: new places, the link of each spool (one history row each) and the vacuum bags; the storage " +
      "method text of a spool stays. preview_stale when the tree or the spools changed since the preview (a repeated call " +
      "too), rule_violation when the plan has a problem. Returns the plan that was carried out.",
    kind: "write",
    actions: ["applyLocationConvertAction"],
    input: z.object({ ...convertChoice, fingerprint: z.string().min(1) }),
    run: (a) => convertView(applyLocationConvert(choiceOf(a), a.fingerprint)),
  }),
  defineCapability({
    name: "location_bag_create",
    description:
      "Put spools into a new bag: a vacuum bag, a storage place of kind vacbag, with its own place code. spool_codes is 1 to 50 " +
      "different spool codes, each sealed or open (an empty or discarded one is rule_violation). name: left out, the bag gets " +
      "the next free default name under its parent. parent_id: where the bag goes (null: the top level); left out, it goes " +
      "where the first spool is (a spool in a slot: its home place; a spool in a bag: that bag's parent). Each spool gets one " +
      "history row. Refused as a whole (nothing written) when a spool is unknown, named twice or not sealed or open. Returns " +
      "the bag and its spools.",
    kind: "write",
    actions: [],
    clientRef: true,
    input: z.object({
      spool_codes: z.array(z.string().min(1)).min(1).max(SPOOL_MOVE_MAX).describe("the spool codes, for example FC-0001"),
      name: z.string().trim().min(1).max(LOCATION_NAME_MAX).optional().describe('the bag name, without "/"'),
      parent_id: locationId.nullable().optional().describe("where the bag goes; null: the top level"),
    }),
    run: (a) => {
      const made = createBag({ spoolCodes: a.spool_codes, name: a.name, parentId: a.parent_id });
      return { location: stateOf(made.locationId), spools: spoolStatesOf(made.spoolIds) };
    },
  }),
  defineCapability({
    name: "location_bag_open",
    description:
      "Open a vacuum bag: its spools go to the bag's own parent place (to no place, for a bag at the top level), and the bag " +
      "is removed with its place code. A bag with places in it is rule_violation: move those out first. Returns the spools " +
      "that were in it. This cannot be undone.",
    kind: "destructive",
    actions: [],
    input: z.object({ location_id: locationId }),
    confirmText: (a) => bagOpenText(a.location_id),
    run: (a) => {
      const { spoolIds } = openBag(a.location_id);
      return { deleted: true, spools: spoolStatesOf(spoolIds) };
    },
  }),
  defineCapability({
    name: "slot_list",
    description:
      "The slots of the storage tree (the places of kind slot: AMS slots, external holders) with what is in them, in the order " +
      "of the tree: each with the place (location), the nearest printer above it (printer) and the unit it is in (unit), the " +
      "sealed or open spool that holds it (spool, null when free) and every spool in it (occupants: empty ones too). Each " +
      "spool is shown as spool_list shows it, with home_location_id, the place it goes back to (null: none known). With " +
      "location_id: only the slots at or below that place. An unknown id is not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ location_id: locationId.optional().describe("only the slots at or below this place") }),
    run: (a) => {
      const slots = slotList(a.location_id);
      const ids = [...new Set(slots.flatMap((s) => s.occupants.map((o) => o.spoolId)))];
      const states = spoolStatesOf(ids);
      const stateById = new Map(ids.map((id, i) => [id, states[i]!]));
      const spoolIn = (o: SlotOccupant) => ({ ...stateById.get(o.spoolId)!, home_location_id: o.homeLocationId });
      return {
        slots: slots.map((s) => ({
          location: viewOf(s.node),
          printer: s.printer ? viewOf(s.printer) : null,
          unit: s.unit ? viewOf(s.unit) : null,
          spool: s.holder ? spoolIn(s.holder) : null,
          occupants: s.occupants.map(spoolIn),
        })),
      };
    },
  }),
];
