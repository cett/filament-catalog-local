import type { SpoolStatus } from "@/lib/fields";
import type { LocationKind } from "@/lib/location-path";
import type { PickerPlace } from "@/lib/location-rules";
import { loadCatalog, type SpoolView } from "./catalog";
import { locationTree, type LocationNode } from "./locations";
import { slotList } from "./slots";
import { occupiesSlot } from "./stock/spool-location";

// What the Locations page shows about the selected place: the tree, the way to the place, the places in it and a page of the
// spools of everything below it. A read: it writes nothing.

export const PLACE_PAGE_SIZE = 10;

export interface PlaceSpool {
  id: number;
  code: string;
  status: SpoolStatus;
  initialWeightG: number | null;
  stockG: number | null;
  stockBasis: SpoolView["stockBasis"];
  profile: {
    id: number;
    manufacturer: string;
    productName: string;
    colorName: string | null;
    colorHex: string | null;
    materialFamily: string;
    isDemo: boolean;
  };
  /** the levels below the selected place down to where the spool is; empty: in the place itself */
  below: string[];
}

export interface PlaceView {
  /** the whole tree, parents before their children */
  nodes: LocationNode[];
  selected: LocationNode | null;
  /** the places above the selected one, the outermost first */
  chain: LocationNode[];
  children: LocationNode[];
  /** how many of the spools of the subtree are used up or thrown out */
  empty: number;
  discarded: number;
  spools: PlaceSpool[];
  page: number;
  pages: number;
  /** the range of rows shown, both 0 when there is no spool */
  from: number;
  to: number;
}

/** Every place in tree order, as the pickers of the spool and purchase forms take it. */
export function pickerPlaces(): PickerPlace[] {
  const codes = new Map(loadCatalog().flatMap((r) => r.spools.filter((s) => occupiesSlot(s.status)).map((s) => [s.id, s.code] as const)));
  const holders = new Map(slotList().flatMap((s) => (s.holder ? [[s.node.id, codes.get(s.holder.spoolId)!] as const] : [])));
  return locationTree().map(({ id, parentId, name, kind, path, spoolsDirect, spoolsTotal }) => ({
    id,
    parentId,
    name,
    // the database types the kind as a text; its writers only store a known one
    kind: kind as LocationKind,
    path,
    spoolsDirect,
    spoolsTotal,
    ...(holders.has(id) ? { holder: holders.get(id) } : {}),
  }));
}

/** The names from the selected place (not included) down to `id`. */
function levelsBelow(id: number, selected: number, byId: Map<number, LocationNode>): string[] {
  const names: string[] = [];
  for (let n = byId.get(id); n && n.id !== selected; n = n.parentId === null ? undefined : byId.get(n.parentId)) names.unshift(n.name);
  return names;
}

/** The places above `node`, the outermost first. */
export function chainOf(node: LocationNode | null, byId: ReadonlyMap<number, LocationNode>): LocationNode[] {
  const chain: LocationNode[] = [];
  for (let p = node?.parentId ?? null; p !== null; p = byId.get(p)!.parentId) chain.unshift(byId.get(p)!);
  return chain;
}

/** Every spool in `selected` and in the places below it, by code. */
export function subtreeSpools(nodes: readonly LocationNode[], selected: LocationNode | null): PlaceSpool[] {
  if (!selected) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const within = new Set<number>([selected.id]);
  for (const n of nodes) if (n.parentId !== null && within.has(n.parentId)) within.add(n.id);
  return loadCatalog()
    .flatMap((r) => r.spools.map((s) => ({ s, profile: r.profile })))
    .filter(({ s }) => s.locationId !== null && within.has(s.locationId))
    .sort((a, b) => (a.s.code < b.s.code ? -1 : a.s.code > b.s.code ? 1 : 0))
    .map(({ s, profile: p }) => ({
      id: s.id,
      code: s.code,
      status: s.status as SpoolStatus,
      initialWeightG: s.initialWeightG,
      stockG: s.stockG,
      stockBasis: s.stockBasis,
      profile: {
        id: p.id,
        manufacturer: p.manufacturer,
        productName: p.productName,
        colorName: p.colorName,
        colorHex: p.colorHex,
        materialFamily: p.materialFamily,
        isDemo: p.isDemo,
      },
      below: levelsBelow(s.locationId!, selected.id, byId),
    }));
}

/** `id` unknown or null: the first place of the tree. `page` outside the list: the nearest one. */
export function placeView(id: number | null, page: number): PlaceView {
  const nodes = locationTree();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const selected = (id === null ? undefined : byId.get(id)) ?? nodes[0] ?? null;
  const all = subtreeSpools(nodes, selected);

  const pages = Math.max(1, Math.ceil(all.length / PLACE_PAGE_SIZE));
  const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const offset = (at - 1) * PLACE_PAGE_SIZE;
  const shown = all.slice(offset, offset + PLACE_PAGE_SIZE);

  return {
    nodes,
    selected,
    chain: chainOf(selected, byId),
    children: selected ? nodes.filter((n) => n.parentId === selected.id) : [],
    empty: all.filter((s) => s.status === "empty").length,
    discarded: all.filter((s) => s.status === "discarded").length,
    spools: shown,
    page: at,
    pages,
    from: all.length === 0 ? 0 : offset + 1,
    to: offset + shown.length,
  };
}
