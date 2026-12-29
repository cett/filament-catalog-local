import { asc, isNotNull } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { locationSubtreeIds, locationTree, type LocationNode } from "./locations";
import { occupiesSlot } from "./stock/spool-location";
import { homeLocationsOf } from "./stock/spool-move";

// The slots of the tree with what is in them. A read: it writes nothing.

export interface SlotOccupant {
  spoolId: number;
  /** where the spool goes when it leaves the slot; null: nowhere known */
  homeLocationId: number | null;
}

export interface Slot {
  node: LocationNode;
  /** the nearest printer above the slot, or null */
  printer: LocationNode | null;
  /** the place the slot is directly in, unless that is a printer (an external holder) or there is none */
  unit: LocationNode | null;
  /** the spool that holds the slot: the first sealed or open one by code */
  holder: SlotOccupant | null;
  /** every spool in the slot by code: the empty ones too, and two holders when an undone "empty" left two */
  occupants: SlotOccupant[];
}

/** The slots in the order of the tree; with `within`, only those at or below that place (an unknown one is refused). */
export function slotList(within?: number, db: DBX = getDb()): Slot[] {
  const tree = locationTree(db);
  const byId = new Map(tree.map((n) => [n.id, n]));
  if (within !== undefined && !byId.has(within)) throw new AppError("location.error.notFound");
  const inside = within === undefined ? null : new Set(locationSubtreeIds(within, db));
  const slots = tree.filter((n) => n.kind === "slot" && (inside === null || inside.has(n.id)));
  const slotIds = new Set(slots.map((n) => n.id));

  const spools = db
    .select({ id: schema.spools.id, status: schema.spools.status, locationId: schema.spools.locationId })
    .from(schema.spools)
    .where(isNotNull(schema.spools.locationId))
    .orderBy(asc(schema.spools.code))
    .all()
    .filter((s) => slotIds.has(s.locationId!));
  const homes = homeLocationsOf(
    spools.map((s) => s.id),
    db,
  );

  return slots.map((node) => {
    const parent = node.parentId === null ? null : byId.get(node.parentId)!;
    let printer = parent;
    while (printer && printer.kind !== "printer") printer = printer.parentId === null ? null : byId.get(printer.parentId)!;
    const here = spools.filter((s) => s.locationId === node.id);
    const occupant = (s: (typeof here)[number]): SlotOccupant => ({ spoolId: s.id, homeLocationId: homes.get(s.id)! });
    const holder = here.find((s) => occupiesSlot(s.status));
    return {
      node,
      printer,
      unit: parent && parent.kind !== "printer" ? parent : null,
      holder: holder ? occupant(holder) : null,
      occupants: here.map(occupant),
    };
  });
}
