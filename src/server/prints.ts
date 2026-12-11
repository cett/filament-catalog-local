import { eq, inArray, isNotNull, not, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { norm } from "@/lib/normalize";
import { storedT } from "./settings";
import { spoolCost } from "./stock/cost";

// The print list (issue #40): one row per print, with what its spool events add up to. Read-only: the writes are in stock/prints.ts.

export type PrintSort = "recent" | "name" | "used";

export interface PrintListRow {
  id: number;
  /** the name as stored: empty for a print made from an event that had no name */
  name: string;
  /** what the list shows: the name, or the fallback label of an unnamed print */
  label: string;
  unnamed: boolean;
  note: string | null;
  failed: boolean;
  /** the date of its latest event (YYYY-MM-DD) */
  at: string;
  /** grams used, summed over its events */
  usedG: number;
  eventCount: number;
  /** how many spools its events are on */
  spoolCount: number;
  /** the spools its events are on, by code: the code is linked to the spool on its profile's stock section */
  spools: { id: number; code: string; profileId: number }[];
  /** the printer profile it was made on, and that profile's name (null when the profile has none) */
  printerProfileId: number | null;
  printerName: string | null;
  /** the material cost of the print (see printCosts); null when any part of it is unknown */
  cost: PrintCost | null;
}

export interface PrintCost {
  amount: number;
  currency: string;
}

/** A printer a print can be made on: the choice list of the entry and edit forms. */
export interface PrinterChoice {
  id: number;
  name: string | null;
  active: boolean;
}

/** The printer profiles, for the choice list. The form asks only when there are two or more. */
export function listPrinterChoices(db: DBX = getDb()): PrinterChoice[] {
  return db
    .select({ id: schema.printerProfiles.id, name: schema.printerProfiles.name, active: schema.printerProfiles.active })
    .from(schema.printerProfiles)
    .orderBy(schema.printerProfiles.id)
    .all();
}

export interface PrintListOptions {
  /** a search over the names: case and accent blind, a part of a name is enough. Unnamed prints are not matched by it. */
  q?: string;
  /** only the failed prints */
  failedOnly?: boolean;
  /** recent (the default: latest date first), name (A to Z) or used (most grams first) */
  sort?: PrintSort;
  /** the date range, on the print's date (its latest event), both ends inclusive, YYYY-MM-DD; a value not in that form is ignored */
  from?: string;
  to?: string;
  /** a material family, a maker, or a spool: the print has at least one event on a spool of it */
  material?: string;
  maker?: string;
  spoolId?: number;
}

export interface PrintFilterChoices {
  materials: string[];
  makers: string[];
  /** the spools that have a print on them */
  spools: { id: number; label: string }[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

interface PrintDetail {
  spools: Map<number, { code: string; profileId: number }>;
  makers: Set<string>;
  materials: Set<string>;
}

/** Per print: the spools its events are on, and their makers and material families. The filters read this. */
function printDetail(db: DBX): Map<number, PrintDetail> {
  const map = new Map<number, PrintDetail>();
  const rows = db
    .select({
      printId: schema.spoolEvents.printId,
      spoolId: schema.spoolEvents.spoolId,
      spoolCode: schema.spools.code,
      profileId: schema.spools.profileId,
      maker: schema.materialProfiles.manufacturer,
      material: schema.materialProfiles.materialFamily,
    })
    .from(schema.spoolEvents)
    .innerJoin(schema.spools, eq(schema.spools.id, schema.spoolEvents.spoolId))
    .innerJoin(schema.materialProfiles, eq(schema.materialProfiles.id, schema.spools.profileId))
    .where(isNotNull(schema.spoolEvents.printId))
    .all();
  for (const r of rows) {
    if (r.printId == null) continue;
    let d = map.get(r.printId);
    if (!d) {
      d = { spools: new Map(), makers: new Set(), materials: new Set() };
      map.set(r.printId, d);
    }
    d.spools.set(r.spoolId, { code: r.spoolCode, profileId: r.profileId });
    d.makers.add(r.maker);
    d.materials.add(r.material);
  }
  return map;
}

/**
 * The material cost of every print, computed and never stored: each spool the print used, its used grams over the spool's initial
 * weight, times the spool's effective price per spool (spoolCost, the same number the purchases page shows). A print is unknown
 * (null) when any part of it is unknown: a spool not bought in the system, a spool without its initial weight, an unknown unit
 * price, or spools in different currencies. There is no partial sum.
 */
function printCosts(db: DBX): Map<number, PrintCost | null> {
  const used = new Map<number, Map<number, number>>();
  const events = db
    .select({ printId: schema.spoolEvents.printId, spoolId: schema.spoolEvents.spoolId, deltaG: schema.spoolEvents.deltaG })
    .from(schema.spoolEvents)
    .where(isNotNull(schema.spoolEvents.printId))
    .all();
  for (const e of events) {
    if (e.printId == null) continue;
    const perSpool = used.get(e.printId) ?? new Map<number, number>();
    perSpool.set(e.spoolId, (perSpool.get(e.spoolId) ?? 0) - (e.deltaG ?? 0));
    used.set(e.printId, perSpool);
  }
  const spoolIds = [...new Set([...used.values()].flatMap((m) => [...m.keys()]))];
  const spools = new Map(
    spoolIds.length === 0
      ? []
      : db
          .select({
            id: schema.spools.id,
            initialWeightG: schema.spools.initialWeightG,
            purchaseItemId: schema.spools.purchaseItemId,
          })
          .from(schema.spools)
          .where(inArray(schema.spools.id, spoolIds))
          .all()
          .map((s) => [s.id, s]),
  );
  const itemIds = [...new Set([...spools.values()].flatMap((s) => (s.purchaseItemId == null ? [] : [s.purchaseItemId])))];
  const items = new Map(
    itemIds.length === 0
      ? []
      : db
          .select()
          .from(schema.purchaseItems)
          .where(inArray(schema.purchaseItems.id, itemIds))
          .all()
          .map((i) => [i.id, i]),
  );
  const purchaseIds = [...new Set([...items.values()].map((i) => i.purchaseId))];
  const purchases = new Map(
    purchaseIds.length === 0
      ? []
      : db
          .select()
          .from(schema.purchases)
          .where(inArray(schema.purchases.id, purchaseIds))
          .all()
          .map((p) => [p.id, p]),
  );
  // every line of those purchases: a spool's share of the shipping and the discount depends on the whole purchase
  const siblings = new Map<number, { quantity: number; unitPrice: number | null }[]>();
  if (purchaseIds.length > 0) {
    for (const i of db
      .select({
        purchaseId: schema.purchaseItems.purchaseId,
        quantity: schema.purchaseItems.quantity,
        unitPrice: schema.purchaseItems.unitPrice,
      })
      .from(schema.purchaseItems)
      .where(inArray(schema.purchaseItems.purchaseId, purchaseIds))
      .all()) {
      siblings.set(i.purchaseId, [...(siblings.get(i.purchaseId) ?? []), i]);
    }
  }

  const out = new Map<number, PrintCost | null>();
  for (const [printId, perSpool] of used) {
    let amount = 0;
    let currency: string | null = null;
    let known = true;
    for (const [spoolId, grams] of perSpool) {
      const s = spools.get(spoolId);
      const item = s?.purchaseItemId == null ? undefined : items.get(s.purchaseItemId);
      const purchase = item ? purchases.get(item.purchaseId) : undefined;
      if (!s || !item || !purchase || s.initialWeightG == null || s.initialWeightG <= 0) {
        known = false;
        break;
      }
      const c = spoolCost(item, purchase, siblings.get(item.purchaseId) ?? [item]);
      if (c.effective === null || (currency !== null && c.currency !== currency)) {
        known = false;
        break;
      }
      currency = c.currency;
      amount += c.effective * (grams / s.initialWeightG);
    }
    out.set(printId, known && currency !== null ? { amount, currency } : null);
  }
  return out;
}

/** One print's material cost, for its edit page; null when it is unknown or the print has no spool event. */
export function printCost(printId: number, db: DBX = getDb()): PrintCost | null {
  return printCosts(db).get(printId) ?? null;
}

/** The spools one print's events are on, by code (its edit page lists them). */
export function printSpools(printId: number, db: DBX = getDb()): { id: number; code: string; profileId: number }[] {
  return spoolsOf(printDetail(db).get(printId));
}

/** The spools of one print's detail, by code: the one order the list and the print page both show. */
function spoolsOf(d: PrintDetail | undefined): { id: number; code: string; profileId: number }[] {
  return [...(d?.spools.entries() ?? [])]
    .map(([id, s]) => ({ id, code: s.code, profileId: s.profileId }))
    .sort((a, b) => a.code.localeCompare(b.code) || a.id - b.id);
}

/** The values the list filters offer: only the materials, makers and spools that some print is on. */
export function listPrintFilterChoices(db: DBX = getDb()): PrintFilterChoices {
  const detail = printDetail(db);
  const materials = new Set<string>();
  const makers = new Set<string>();
  const spoolIds = new Set<number>();
  for (const d of detail.values()) {
    d.materials.forEach((m) => materials.add(m));
    d.makers.forEach((m) => makers.add(m));
    d.spools.forEach((_spool, id) => spoolIds.add(id));
  }
  // not listSpoolChoices: that one leaves out the empty and discarded spools, and a print can sit on those too
  const spools =
    spoolIds.size === 0
      ? []
      : db
          .select({
            id: schema.spools.id,
            code: schema.spools.code,
            manufacturer: schema.materialProfiles.manufacturer,
            productName: schema.materialProfiles.productName,
            colorName: schema.materialProfiles.colorName,
          })
          .from(schema.spools)
          .innerJoin(schema.materialProfiles, eq(schema.spools.profileId, schema.materialProfiles.id))
          .where(inArray(schema.spools.id, [...spoolIds]))
          .orderBy(schema.materialProfiles.manufacturer, schema.materialProfiles.productName, schema.spools.code)
          .all()
          .map((r) => ({ id: r.id, label: spoolLabel(r) }));
  return {
    materials: [...materials].sort((a, b) => a.localeCompare(b)),
    makers: [...makers].sort((a, b) => a.localeCompare(b)),
    spools,
  };
}

/**
 * The print list. INNER JOIN on the events: a print with no event is not listed, so a leftover empty print (one no delete path
 * removed) never shows up as a ghost row. Filters and the sort run here, on the rows of the join.
 */
export function listPrints(db: DBX = getDb(), opts: PrintListOptions = {}): PrintListRow[] {
  const t = storedT(db);
  const rows = db
    .select({
      id: schema.prints.id,
      name: schema.prints.name,
      note: schema.prints.note,
      failed: schema.prints.failed,
      // the latest date; an imported event may carry a time, the list shows the date only (the first 10 characters)
      at: sql<string>`substr(MAX(${schema.spoolEvents.at}), 1, 10)`,
      usedG: sql<number>`-COALESCE(SUM(${schema.spoolEvents.deltaG}), 0)`,
      eventCount: sql<number>`COUNT(${schema.spoolEvents.id})`,
      spoolCount: sql<number>`COUNT(DISTINCT ${schema.spoolEvents.spoolId})`,
      printerProfileId: schema.prints.printerProfileId,
      printerName: schema.printerProfiles.name,
    })
    .from(schema.prints)
    .innerJoin(schema.spoolEvents, eq(schema.spoolEvents.printId, schema.prints.id))
    .leftJoin(schema.printerProfiles, eq(schema.printerProfiles.id, schema.prints.printerProfileId))
    .groupBy(schema.prints.id)
    .all();

  // The search reads the name two ways: normalised (accent and case blind, a part of the name is enough), and literally, for the
  // characters the normalisation drops (a query of only "%" or "_" must find the name that holds it, not every print).
  const from = opts.from && ISO_DAY.test(opts.from) ? opts.from : null;
  const to = opts.to && ISO_DAY.test(opts.to) ? opts.to : null;
  const detail = printDetail(db);
  const costs = printCosts(db);
  const needle = norm(opts.q);
  const literal = (opts.q ?? "").trim().toLowerCase();
  const listed: PrintListRow[] = rows
    .map((r) => {
      const unnamed = r.name.trim() === "";
      return {
        ...r,
        unnamed,
        label: unnamed ? t("prints.unnamed") : r.name,
        spools: spoolsOf(detail.get(r.id)),
        cost: costs.get(r.id) ?? null,
      };
    })
    .filter((r) => !literal || (!r.unnamed && ((needle !== "" && norm(r.name).includes(needle)) || r.name.toLowerCase().includes(literal))))
    .filter((r) => !from || r.at >= from)
    .filter((r) => !to || r.at <= to)
    .filter((r) => !opts.material || detail.get(r.id)?.materials.has(opts.material) === true)
    .filter((r) => !opts.maker || detail.get(r.id)?.makers.has(opts.maker) === true)
    .filter((r) => opts.spoolId == null || detail.get(r.id)?.spools.has(opts.spoolId) === true)
    .filter((r) => !opts.failedOnly || r.failed);

  const sort = opts.sort ?? "recent";
  listed.sort((a, b) => {
    if (sort === "name") return a.label.localeCompare(b.label) || a.id - b.id;
    if (sort === "used") return b.usedG - a.usedG || b.id - a.id;
    return b.at.localeCompare(a.at) || b.id - a.id;
  });
  return listed;
}

/** The totals of a list, over the rows it is given (the filtered rows, not the whole table). */
export function summarizePrints(rows: PrintListRow[]) {
  return {
    count: rows.length,
    usedG: rows.reduce((sum, r) => sum + r.usedG, 0),
    failed: rows.filter((r) => r.failed).length,
  };
}

/** A spool a print can be logged on (the multi-spool entry): every spool that is not empty or discarded, labelled with its profile. */
/** The label of a spool in a choice list: maker, product, colour and code. */
function spoolLabel(r: { manufacturer: string; productName: string; colorName: string | null; code: string }): string {
  return `${r.manufacturer} ${r.productName}${r.colorName ? ` · ${r.colorName}` : ""} (${r.code})`;
}

export function listSpoolChoices(db: DBX = getDb()): { id: number; label: string }[] {
  return db
    .select({
      id: schema.spools.id,
      code: schema.spools.code,
      manufacturer: schema.materialProfiles.manufacturer,
      productName: schema.materialProfiles.productName,
      colorName: schema.materialProfiles.colorName,
    })
    .from(schema.spools)
    .innerJoin(schema.materialProfiles, eq(schema.spools.profileId, schema.materialProfiles.id))
    .where(not(inArray(schema.spools.status, ["empty", "discarded"])))
    .orderBy(schema.materialProfiles.manufacturer, schema.materialProfiles.productName, schema.spools.code)
    .all()
    .map((r) => ({ id: r.id, label: spoolLabel(r) }));
}

/** One print's own facts, for its edit page (Q4); null when there is no such print. */
export function loadPrint(
  id: number,
  db: DBX = getDb(),
): { id: number; name: string; note: string | null; failed: boolean; printerProfileId: number | null } | null {
  return (
    db
      .select({
        id: schema.prints.id,
        name: schema.prints.name,
        note: schema.prints.note,
        failed: schema.prints.failed,
        printerProfileId: schema.prints.printerProfileId,
      })
      .from(schema.prints)
      .where(eq(schema.prints.id, id))
      .get() ?? null
  );
}
