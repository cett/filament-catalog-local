import { eq, inArray, not, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { norm } from "@/lib/normalize";
import { storedT } from "./settings";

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
}

export interface PrintListOptions {
  /** a search over the names: case and accent blind, a part of a name is enough. Unnamed prints are not matched by it. */
  q?: string;
  /** only the failed prints */
  failedOnly?: boolean;
  /** recent (the default: latest date first), name (A to Z) or used (most grams first) */
  sort?: PrintSort;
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
    })
    .from(schema.prints)
    .innerJoin(schema.spoolEvents, eq(schema.spoolEvents.printId, schema.prints.id))
    .groupBy(schema.prints.id)
    .all();

  // The search reads the name two ways: normalised (accent and case blind, a part of the name is enough), and literally, for the
  // characters the normalisation drops (a query of only "%" or "_" must find the name that holds it, not every print).
  const needle = norm(opts.q);
  const literal = (opts.q ?? "").trim().toLowerCase();
  const listed: PrintListRow[] = rows
    .map((r) => {
      const unnamed = r.name.trim() === "";
      return { ...r, unnamed, label: unnamed ? t("prints.unnamed") : r.name };
    })
    .filter((r) => !literal || (!r.unnamed && ((needle !== "" && norm(r.name).includes(needle)) || r.name.toLowerCase().includes(literal))))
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
    .map((r) => ({
      id: r.id,
      label: `${r.manufacturer} ${r.productName}${r.colorName ? ` · ${r.colorName}` : ""} (${r.code})`,
    }));
}

/** One print's own facts, for its edit page (Q4); null when there is no such print. */
export function loadPrint(id: number, db: DBX = getDb()): { id: number; name: string; note: string | null; failed: boolean } | null {
  return (
    db
      .select({ id: schema.prints.id, name: schema.prints.name, note: schema.prints.note, failed: schema.prints.failed })
      .from(schema.prints)
      .where(eq(schema.prints.id, id))
      .get() ?? null
  );
}
