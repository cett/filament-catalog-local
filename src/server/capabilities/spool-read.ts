import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { SPOOL_STATUSES } from "@/lib/fields";
import { loadCatalog, type SpoolView } from "../catalog";
import { assertLocationExists, locationSubtreeIds } from "../locations";
import { spoolIdByCode, spoolMovesOf } from "../stock";
import { pageInput, pageOf } from "./read-page";
import { defineCapability } from "./types";

// The spools as reads: the stock list (every spool with its profile, the stock in grams and where the number comes from) and one spool
// with its event history. A spool is named by its CODE, never by the database id, like the writers. The views are the catalogue's own
// (loadCatalog), so the stock a spool shows here is the stock the pages show. A read writes nothing.

type Row = { view: SpoolView; profileId: number; manufacturer: string; productName: string; colorName: string | null; isDemo: boolean };

/** Every spool of the stock with its profile, ordered by code. */
export function spoolRows(): Row[] {
  return loadCatalog()
    .flatMap((r) =>
      r.spools.map((view) => ({
        view,
        profileId: r.profile.id,
        manufacturer: r.profile.manufacturer,
        productName: r.profile.productName,
        colorName: r.profile.colorName,
        isDemo: r.profile.isDemo,
      })),
    )
    .sort((a, b) => (a.view.code < b.view.code ? -1 : a.view.code > b.view.code ? 1 : 0));
}

/** The fields of a spool as the page shows them: no database internals (the purchase item row id, the log columns). */
const spoolOf = (s: SpoolView) => ({
  code: s.code,
  status: s.status,
  initialWeightG: s.initialWeightG,
  remainingG: s.remainingG,
  remainingOrigin: s.remainingOrigin,
  stockG: s.stockG,
  stockBasis: s.stockBasis,
  receivedAt: s.receivedAt,
  openedAt: s.openedAt,
  lastMeasuredAt: s.lastMeasuredAt,
  location: s.location,
  location_id: s.locationId,
  storageMethod: s.storageMethod,
  moistureState: s.moistureState,
  lastDriedAt: s.lastDriedAt,
  lastDryTempC: s.lastDryTempC,
  lastDryHours: s.lastDryHours,
  notes: s.notes,
  purchasedAt: s.purchasedAt,
  seller: s.seller,
  cost: s.cost ? { effective: s.cost.effective, currency: s.cost.currency, computed: s.cost.computed } : null,
});

/**
 * The state of the given spools as the reads show it, in the order of the ids: what a writer returns so that an agent sees the result
 * of its call without a second call. Every spool belongs to a profile (a required foreign key), so the catalogue holds each id that
 * the stock functions accepted; the catalogue is loaded once whatever the number of ids.
 */
export function spoolStatesOf(ids: readonly number[]) {
  const byId = new Map(spoolRows().map((r) => [r.view.id, spoolOf(r.view)]));
  return ids.map((id) => byId.get(id)!);
}

/** One item of a spool list: the fields of the spool, whether it is demo data and its material profile. */
export const listItemOf = (r: Row) => ({
  ...spoolOf(r.view),
  isDemo: r.view.isDemo,
  profile: { id: r.profileId, manufacturer: r.manufacturer, productName: r.productName, colorName: r.colorName },
});

export const spoolReadCapabilities = [
  defineCapability({
    name: "spool_list",
    description:
      "The spools of the stock, ordered by code: each with its material profile (id, maker, product, colour), status, the stock in " +
      "grams (stockG) and where that number comes from (stockBasis: measured, estimate, nominal or unknown), location, dates, " +
      "purchase date and seller, and the cost of a spool. Filter by status, location (exact, case blind), location_id (a storage " +
      "place and, unless include_subtree is false, everything below it), profile_id, or hide the demo spools. limit is 1 to 200 " +
      "(default 50), offset the rows to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      status: z.enum(SPOOL_STATUSES).optional(),
      location: z.string().trim().min(1).optional().describe("the storage place, compared case blind"),
      location_id: z.number().int().positive().optional().describe("only the spools of this storage place"),
      include_subtree: z.boolean().optional().describe("with location_id; false: not the places below it"),
      profile_id: z.number().int().positive().optional().describe("only the spools of this material profile"),
      hide_demo: z.boolean().optional().describe("true: leave the demo spools out"),
      ...pageInput,
    }),
    run: (a) => {
      const where = a.location?.toLocaleLowerCase("hu");
      let within: Set<number> | undefined;
      if (a.location_id !== undefined) {
        assertLocationExists(a.location_id);
        within = new Set(a.include_subtree === false ? [a.location_id] : locationSubtreeIds(a.location_id));
      }
      const rows = spoolRows().filter(
        (r) =>
          (a.status === undefined || r.view.status === a.status) &&
          (where === undefined || r.view.location?.toLocaleLowerCase("hu") === where) &&
          (within === undefined || (r.view.locationId !== null && within.has(r.view.locationId))) &&
          (a.profile_id === undefined || r.profileId === a.profile_id) &&
          !(a.hide_demo && (r.view.isDemo || r.isDemo)),
      );
      return pageOf(rows, a, listItemOf);
    },
  }),
  defineCapability({
    name: "spool_get",
    description:
      "One spool by its code (for example FC-0001): the fields of the spool list plus the event history, newest first (type: " +
      "measure, dry, print_use, status or note; date, change and remaining grams, whether the figure is an estimate, drying " +
      "temperature and hours, the note, the print it belongs to and the cost of the used grams). An unknown code is not_found. " +
      "Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ spool_code: z.string().min(1).describe("the spool code, for example FC-0001") }),
    run: (a) => {
      // an unknown code is refused by spoolIdByCode; a spool that exists always has its profile, so its row is in the catalogue
      const id = spoolIdByCode(a.spool_code);
      const row = spoolRows().find((r) => r.view.id === id)!;
      const events = getDb()
        .select()
        .from(schema.spoolEvents)
        .where(eq(schema.spoolEvents.spoolId, id))
        .orderBy(desc(schema.spoolEvents.at), desc(schema.spoolEvents.id))
        .all();
      return {
        ...spoolOf(row.view),
        isDemo: row.view.isDemo,
        profile: { id: row.profileId, manufacturer: row.manufacturer, productName: row.productName, colorName: row.colorName },
        events: events.map((e) => ({
          id: e.id,
          type: e.type,
          at: e.at,
          deltaG: e.deltaG,
          remainingG: e.remainingG,
          isEstimate: e.isEstimate,
          dryTempC: e.dryTempC,
          dryHours: e.dryHours,
          note: e.note,
          printId: e.printId,
          costAmount: e.costAmount,
          costCurrency: e.costCurrency,
        })),
      };
    },
  }),
  defineCapability({
    name: "spool_move_history",
    description:
      "Where one spool was, newest move first. One entry per change of its place: at (the time of the change), from_path and to_path " +
      "(the place as a path, as it was written at that time; null = no place; a place renamed or removed since keeps its old path here), " +
      "reason (move, swap, replaced, undo: an Undo on the Slots tab took a change back, or container: a place above it was moved), " +
      "source (ui, mcp, rest or import) and actor (the name of " +
      "the agent's token, null for the interface). The spool is named by its code; an unknown code is not_found. limit is 1 to 200 " +
      "(default 50), offset the rows to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      spool_code: z.string().min(1).describe("the spool code, for example FC-0001"),
      ...pageInput,
    }),
    run: (a) => {
      const id = spoolIdByCode(a.spool_code);
      const page = pageOf(spoolMovesOf([id]), a, (m) => ({
        at: m.at,
        from_path: m.fromPath,
        to_path: m.toPath,
        reason: m.reason,
        source: m.source,
        actor: m.actor,
      }));
      return { total: page.total, offset: page.offset, limit: page.limit, has_more: page.has_more, moves: page.items };
    },
  }),
];
