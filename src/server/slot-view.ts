import type { SpoolStatus } from "@/lib/fields";
import type { LocationKind } from "@/lib/location-path";
import { loadCatalog, type SpoolView } from "./catalog";
import { placeDryers, type PlaceDryer } from "./dryer-view";
import { locationTree, type LocationNode } from "./locations";
import { slotList, type Slot } from "./slots";
import { bagNamesOf } from "./stock/spool-bags";
import { occupiesSlot } from "./stock/spool-location";
import { homeLocationsOf } from "./stock/spool-move";

// What the Slots tab shows: the slots grouped by the unit or printer they belong to, the spools one can load, and the places a
// spool can be sent to. A read: it writes nothing.

export interface SlotSpool {
  id: number;
  code: string;
  status: SpoolStatus;
  profileId: number;
  /** manufacturer, product and colour */
  name: string;
  colorHex: string | null;
  material: string;
  isDemo: boolean;
  initialWeightG: number | null;
  stockG: number | null;
  stockBasis: SpoolView["stockBasis"];
  lastDriedAt: string | null;
  lastDryTempC: number | null;
  lastDryHours: number | null;
}

export interface SlotCard {
  id: number;
  name: string;
  path: string;
  /** the sealed or open spools in the slot: one, or two after an undone "used up" */
  holders: (SlotSpool & { homeId: number | null; homeInBag: boolean })[];
  /** the codes of the used-up and discarded spools still in it */
  spent: string[];
}

export interface SlotGroup {
  key: string;
  /** `unit`: the slots of one place (an AMS); `external`: the slots directly under a printer; `loose`: the rest */
  type: "unit" | "external" | "loose";
  /** of the unit or of the printer; empty for `loose` */
  name: string;
  kind: LocationKind | null;
  /** the printer a unit is under, or null */
  printerName: string | null;
  path: string;
  /** the printer an external holder is added under */
  printerId: number | null;
  /**
   * of a unit that has a dryer (its own or one above it), else null. `inheritedFrom`: the name of the place above the unit
   * that the dryer is bound to, null when it is bound to the unit itself
   */
  dryer: (PlaceDryer & { inheritedFrom: string | null }) | null;
  slots: SlotCard[];
}

export interface SlotCandidate extends SlotSpool {
  /** the place as it is written on the spool */
  where: string | null;
  /** false: it is in no place of the tree and has no home, so loading asks where it should return to */
  placed: boolean;
}

export interface SlotsView {
  groups: SlotGroup[];
  candidates: SlotCandidate[];
  /** every place a spool can be sent back to: all but the slots, in tree order */
  places: { id: number; path: string; kind: string }[];
  /** the bags a spool can be unloaded into: empty (no spool, no place under them), with their paths */
  emptyBags: { id: number; path: string }[];
  /** the parent of each bag (null: the top level), to start "back to" with the place a bag's spool came from */
  bagParents: Map<number, number | null>;
  /** the default name a new bag gets under each place that can take one (null: the top level) */
  bagNames: Map<number | null, string>;
}

/** A room or a zone only says where something stands: its slots are listed with those that belong to nothing. */
const GROUPING_PARENT = (kind: string) => kind !== "room" && kind !== "zone";

export function slotsView(): SlotsView {
  const tree = locationTree();
  const byId = new Map(tree.map((n) => [n.id, n]));
  const slots = slotList();
  const spools = loadCatalog().flatMap((r) =>
    r.spools.map((s) => ({
      row: s,
      view: {
        id: s.id,
        code: s.code,
        status: s.status as SpoolStatus,
        profileId: r.profile.id,
        name: [r.profile.manufacturer, r.profile.productName, r.profile.colorName].filter(Boolean).join(" · "),
        colorHex: r.profile.colorHex,
        material: r.profile.materialFamily,
        isDemo: r.profile.isDemo,
        initialWeightG: s.initialWeightG,
        stockG: s.stockG,
        stockBasis: s.stockBasis,
        lastDriedAt: s.lastDriedAt,
        lastDryTempC: s.lastDryTempC,
        lastDryHours: s.lastDryHours,
      } satisfies SlotSpool,
    })),
  );
  const dryers = placeDryers(tree);
  const spoolById = new Map(spools.map((s) => [s.view.id, s.view]));
  const slotIds = new Set(slots.map((s) => s.node.id));

  // a spool that came out of a vacuum bag goes back into that bag when it is unloaded: the home is the bag itself, and homeInBag
  // says so (the unload form offers the bag as its place, never a new bag inside it)
  const homeOf = (homeLocationId: number | null): { homeId: number | null; homeInBag: boolean } => ({
    homeId: homeLocationId,
    homeInBag: homeLocationId !== null && byId.get(homeLocationId)?.kind === "vacbag",
  });

  const cardOf = (slot: Slot): SlotCard => {
    const inside = slot.occupants.map((o) => ({ ...spoolById.get(o.spoolId)!, ...homeOf(o.homeLocationId) }));
    return {
      id: slot.node.id,
      name: slot.node.name,
      path: slot.node.path,
      holders: inside.filter((s) => occupiesSlot(s.status)),
      spent: inside.filter((s) => !occupiesSlot(s.status)).map((s) => s.code),
    };
  };

  const printerOf = (node: LocationNode): LocationNode | null => {
    let n: LocationNode | undefined = node;
    while (n && n.kind !== "printer") n = n.parentId === null ? undefined : byId.get(n.parentId);
    return n ?? null;
  };

  // one group per unit, in tree order; a printer's external holders follow its units; the loose slots come last
  const units = new Map<number, Slot[]>();
  const external = new Map<number, Slot[]>(tree.filter((n) => n.kind === "printer").map((n) => [n.id, []]));
  const loose: Slot[] = [];
  for (const slot of slots) {
    const parent = slot.node.parentId === null ? null : byId.get(slot.node.parentId)!;
    if (parent?.kind === "printer") external.get(parent.id)!.push(slot);
    else if (parent && GROUPING_PARENT(parent.kind)) units.set(parent.id, [...(units.get(parent.id) ?? []), slot]);
    else loose.push(slot);
  }

  const dryerOf = (id: number): SlotGroup["dryer"] => {
    const dryer = dryers.get(id);
    return dryer ? { ...dryer, inheritedFrom: dryer.placeId === id ? null : byId.get(dryer.placeId)!.name } : null;
  };

  const unitGroup = (id: number): SlotGroup => {
    const unit = byId.get(id)!;
    return {
      key: `unit-${id}`,
      type: "unit",
      name: unit.name,
      kind: unit.kind as LocationKind,
      printerName: printerOf(unit)?.name ?? null,
      path: unit.path,
      printerId: null,
      dryer: dryerOf(id),
      slots: units.get(id)!.map(cardOf),
    };
  };
  const unitIds = tree.filter((n) => units.has(n.id)).map((n) => n.id);
  const groups: SlotGroup[] = [];
  for (const printer of tree.filter((n) => n.kind === "printer")) {
    groups.push(...unitIds.filter((id) => printerOf(byId.get(id)!)?.id === printer.id).map(unitGroup));
    groups.push({
      key: `printer-${printer.id}`,
      type: "external",
      name: printer.name,
      kind: "printer",
      printerName: printer.name,
      path: printer.path,
      printerId: printer.id,
      dryer: null,
      slots: external.get(printer.id)!.map(cardOf),
    });
  }
  groups.push(...unitIds.filter((id) => !printerOf(byId.get(id)!)).map(unitGroup));
  if (loose.length > 0)
    groups.push({
      key: "loose",
      type: "loose",
      name: "",
      kind: null,
      printerName: null,
      path: "",
      printerId: null,
      dryer: null,
      slots: loose.map(cardOf),
    });

  // open ones first (they are the ones to use up), then by code
  const free = spools.filter(({ row }) => occupiesSlot(row.status) && !(row.locationId !== null && slotIds.has(row.locationId)));
  // a spool that is nowhere now may still have a home (taken out to "no place"): that is what it returns to, so it is not asked
  const homes = homeLocationsOf(free.map(({ row }) => row.id));
  const candidates = free
    .map(({ row, view }) => ({ ...view, where: row.location, placed: row.locationId !== null || homes.get(row.id) !== null }))
    .sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open") || (a.code < b.code ? -1 : 1));

  const hasChild = new Set(tree.map((n) => n.parentId).filter((id): id is number => id !== null));
  const bags = tree.filter((n) => n.kind === "vacbag");
  return {
    groups,
    candidates,
    places: tree.filter((n) => n.kind !== "slot").map((n) => ({ id: n.id, path: n.path, kind: n.kind })),
    emptyBags: bags.filter((n) => n.spoolsTotal === 0 && !hasChild.has(n.id)).map((n) => ({ id: n.id, path: n.path })),
    bagParents: new Map(bags.map((n) => [n.id, n.parentId] as const)),
    bagNames: bagNamesOf([null, ...tree.filter((n) => n.kind !== "slot" && n.kind !== "vacbag").map((n) => n.id)]),
  };
}
