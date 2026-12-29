import type { DryingNeeds } from "@/lib/dry-suggestion";
import { nearestBound } from "@/lib/location-rules";
import { loadCatalog } from "./catalog";
import { listDryers, type DryerEntry } from "./equipment";
import { locationSubtreeIds, locationTree } from "./locations";

// What the pages show about the dryers of the storage places: which places a dryer is bound to, which dryer a place uses, and
// the spools one can dry from a place. A read: it writes nothing.

/** A place bound to a dryer of the list. */
export interface BoundPlace {
  id: number;
  path: string;
  dryerId: number;
}

export interface PlaceDryer {
  /** the place the binding stands on: the place asked about, or one above it */
  placeId: number;
  /** null: the dryer has no name */
  name: string | null;
}

export interface DrySpool extends DryingNeeds {
  code: string;
  /** manufacturer, product and colour */
  name: string;
  colorHex: string | null;
  material: string;
  /** the place as it is written on the spool */
  where: string | null;
}

export interface DryFromView {
  places: (BoundPlace & { dryerName: string | null })[];
  /** null: no place is bound to a dryer */
  selected: null | {
    id: number;
    maxC: number | null;
    capacity: number | null;
    /** the sealed and open spools in the place and below it: ticked at the start */
    inside: string[];
  };
  /** every sealed and open spool, by code */
  spools: DrySpool[];
}

export function boundPlaces(): BoundPlace[] {
  return locationTree().flatMap((n) => (n.dryerProfileId === null ? [] : [{ id: n.id, path: n.path, dryerId: n.dryerProfileId }]));
}

/** For each place that has a dryer (its own or one above it): that dryer. */
export function placeDryers(
  nodes: readonly { id: number; parentId: number | null; dryerProfileId: number | null }[],
  dryers: readonly DryerEntry[] = listDryers(),
): Map<number, PlaceDryer> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nameOf = new Map(dryers.map((d) => [d.id, d.name]));
  return new Map(
    nodes.flatMap((n) => {
      const bound = nearestBound(byId, n.id);
      return bound ? [[n.id, { placeId: bound.id, name: nameOf.get(bound.dryerProfileId) ?? null }] as const] : [];
    }),
  );
}

/** The drying section of the equipment page. `wanted`: the place of the address; an unknown or unbound one is the first bound. */
export function dryFromView(wanted: number | null): DryFromView {
  const dryers = new Map(listDryers().map((d) => [d.id, d]));
  const places = boundPlaces().map((p) => ({ ...p, dryerName: dryers.get(p.dryerId)?.name ?? null }));
  const chosen = places.find((p) => p.id === wanted) ?? places[0];
  if (!chosen) return { places, selected: null, spools: [] };
  const within = new Set(locationSubtreeIds(chosen.id));
  const spools = loadCatalog()
    .flatMap((r) =>
      r.spools
        .filter((s) => s.status === "sealed" || s.status === "open")
        .map((s) => ({
          locationId: s.locationId,
          view: {
            code: s.code,
            name: [r.profile.manufacturer, r.profile.productName, r.profile.colorName].filter(Boolean).join(" · "),
            colorHex: r.profile.colorHex,
            material: r.profile.materialFamily,
            where: s.location,
            tempC: r.profile.dryingTempC,
            hours: r.profile.dryingTimeH,
          },
        })),
    )
    .sort((a, b) => (a.view.code < b.view.code ? -1 : 1));
  const dryer = dryers.get(chosen.dryerId)!;
  return {
    places,
    selected: {
      id: chosen.id,
      maxC: dryer.maxC,
      capacity: dryer.capacitySpools,
      inside: spools.filter((s) => s.locationId !== null && within.has(s.locationId)).map((s) => s.view.code),
    },
    spools: spools.map((s) => s.view),
  };
}
