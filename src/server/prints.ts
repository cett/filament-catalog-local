import { eq, inArray, isNotNull, not, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { norm } from "@/lib/normalize";
import { rowKeyOf } from "./costs/projects";
import { profileChoices } from "./costs/view";
import { storedT } from "./settings";
import { profileSkus, usageRows, type UsageFilter } from "./stats/usage";
import { cleanProject, foldKey } from "./stock/print-project";

// The print list: one row per print, with what its spool events add up to. Read-only: the writes are in stock/prints.ts.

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
  /** as stored (stock/print-waste.ts): the grams of a successful print that went to waste, why a failed one failed */
  wasteG: number | null;
  failReason: string | null;
  /** the project it belongs to, or null */
  project: string | null;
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
  /** only the prints of this project: case, accent and edge space blind, the whole text (stock/print-project.ts) */
  project?: string;
  /**
   * Only the prints of this group of the cost statistics (groupKeyOf): a project, or a print name without a project. It is
   * the drill-down of one cost line, so from, to, material, maker, printerProfileId, profileId, color and outcome then work
   * as on the costs page: the list holds the prints of the usage rows they leave (one logged use matches all of them, dated
   * by that use, demo spools left out as there), and the count is the line's count.
   */
  group?: string;
  /** recent (the default: latest date first), name (A to Z) or used (most grams first) */
  sort?: PrintSort;
  /** the date range, on the print's date (its latest event), both ends inclusive, YYYY-MM-DD; a value not in that form is ignored */
  from?: string;
  to?: string;
  /** a material family, a maker, a filament profile, a colour name or a spool: the print has at least one event on a spool of it */
  material?: string;
  maker?: string;
  profileId?: number;
  color?: string;
  spoolId?: number;
  /** only the prints made on this printer profile */
  printerProfileId?: number;
  /** all prints (the default), only the ones that were not failed, or only the failed ones */
  outcome?: UsageFilter["outcome"];
  /** only the prints whose material cost is unknown (see printCosts): the cost statistics link here */
  costUnknown?: boolean;
}

export interface PrintFilterChoices {
  materials: string[];
  makers: string[];
  /** the spools that have a print on them */
  spools: { id: number; label: string }[];
  /** the filament profiles of those spools as [profile id, label], labelled as on the costs page, and their colour names */
  profiles: [number, string][];
  colors: string[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

interface PrintDetail {
  spools: Map<number, { code: string; profileId: number }>;
  makers: Set<string>;
  materials: Set<string>;
  profiles: Map<number, { manufacturer: string; productName: string; colorName: string | null }>;
}

/** Per print: the spools its events are on, and their profiles, makers and material families. The filters read this. */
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
      productName: schema.materialProfiles.productName,
      colorName: schema.materialProfiles.colorName,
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
      d = { spools: new Map(), makers: new Set(), materials: new Set(), profiles: new Map() };
      map.set(r.printId, d);
    }
    d.spools.set(r.spoolId, { code: r.spoolCode, profileId: r.profileId });
    d.profiles.set(r.profileId, { manufacturer: r.maker, productName: r.productName, colorName: r.colorName });
    d.makers.add(r.maker);
    d.materials.add(r.material);
  }
  return map;
}

/**
 * The material cost of every print: the sum of its print_use events' stored costs, written when each event was (storedEventCost).
 * A print is unknown (null) when one of its events has no stored cost, or its events are in different currencies. There is no
 * partial sum. Nothing is recomputed here: a later purchase edit does not change a stored cost.
 */
function printCosts(db: DBX): Map<number, PrintCost | null> {
  const rows = db
    .select({
      printId: schema.spoolEvents.printId,
      amount: schema.spoolEvents.costAmount,
      currency: schema.spoolEvents.costCurrency,
    })
    .from(schema.spoolEvents)
    .where(isNotNull(schema.spoolEvents.printId))
    .all();
  const out = new Map<number, PrintCost | null>();
  for (const r of rows) {
    if (r.printId == null) continue;
    const cur = out.get(r.printId);
    if (cur === null) continue; // already unknown
    if (r.amount === null || r.currency === null || (cur !== undefined && cur.currency !== r.currency)) {
      out.set(r.printId, null);
      continue;
    }
    out.set(r.printId, { amount: (cur?.amount ?? 0) + r.amount, currency: r.currency });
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
  const profiles = new Map<number, { profileId: number; manufacturer: string; productName: string; colorName: string | null }>();
  for (const d of detail.values()) {
    d.materials.forEach((m) => materials.add(m));
    d.makers.forEach((m) => makers.add(m));
    d.spools.forEach((_spool, id) => spoolIds.add(id));
    d.profiles.forEach((p, id) => profiles.set(id, { profileId: id, ...p }));
  }
  const colors = new Set([...profiles.values()].map((p) => p.colorName).filter((c): c is string => c !== null && c !== ""));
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
    profiles: profileChoices([...profiles.values()], profileSkus(db)),
    colors: [...colors].sort((a, b) => a.localeCompare(b)),
  };
}

/** The prints of one cost line: those of the usage rows the filter leaves that fall in the group. */
function groupPrintIds(db: DBX, group: string, filter: UsageFilter): Set<number> {
  return new Set(
    usageRows(filter, db)
      .filter((r) => rowKeyOf(r) === group)
      .map((r) => r.printId),
  );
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
      wasteG: schema.prints.wasteG,
      failReason: schema.prints.failReason,
      project: schema.prints.project,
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
  const project = cleanProject(opts.project);
  const projectKey = project === null ? null : foldKey(project);
  const outcome = opts.outcome ?? "all";
  // With a group the dates, the filament, the printer and the outcome are read from the cost line's own rows (see PrintListOptions);
  // without one they are read from the print as the list shows it.
  const inGroup = opts.group
    ? groupPrintIds(db, opts.group, {
        from: from ?? undefined,
        to: to ?? undefined,
        materialFamily: opts.material || undefined,
        manufacturer: opts.maker || undefined,
        printerProfileId: opts.printerProfileId,
        profileId: opts.profileId,
        color: opts.color || undefined,
        outcome,
      })
    : null;
  const matches = (r: PrintListRow): boolean => {
    if (inGroup) return inGroup.has(r.id);
    const d = detail.get(r.id);
    return (
      (!from || r.at >= from) &&
      (!to || r.at <= to) &&
      (!opts.material || d?.materials.has(opts.material) === true) &&
      (!opts.maker || d?.makers.has(opts.maker) === true) &&
      (opts.printerProfileId == null || r.printerProfileId === opts.printerProfileId) &&
      (opts.profileId == null || d?.profiles.has(opts.profileId) === true) &&
      (!opts.color || [...(d?.profiles.values() ?? [])].some((p) => p.colorName === opts.color)) &&
      (outcome === "all" || r.failed === (outcome === "failed"))
    );
  };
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
    .filter(matches)
    .filter((r) => opts.spoolId == null || detail.get(r.id)?.spools.has(opts.spoolId) === true)
    .filter((r) => !opts.failedOnly || r.failed)
    .filter((r) => !opts.costUnknown || r.cost === null)
    .filter((r) => projectKey === null || (r.project !== null && foldKey(r.project) === projectKey));

  const sort = opts.sort ?? "recent";
  listed.sort((a, b) => {
    if (sort === "name") return a.label.localeCompare(b.label) || a.id - b.id;
    if (sort === "used") return b.usedG - a.usedG || b.id - a.id;
    return b.at.localeCompare(a.at) || b.id - a.id;
  });
  return listed;
}

/**
 * The projects of the listed prints, one per project whatever its case or accents, in the spelling of its newest print (latest
 * date, then highest id), sorted: the choices of the project inputs and of the list filter.
 */
export function listProjects(db: DBX = getDb()): string[] {
  const rows = db
    .select({
      id: schema.prints.id,
      project: schema.prints.project,
      at: sql<string>`substr(MAX(${schema.spoolEvents.at}), 1, 10)`,
    })
    .from(schema.prints)
    .innerJoin(schema.spoolEvents, eq(schema.spoolEvents.printId, schema.prints.id))
    .where(isNotNull(schema.prints.project))
    .groupBy(schema.prints.id)
    .all();
  rows.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
  const byKey = new Map<string, string>();
  for (const r of rows) {
    const project = cleanProject(r.project);
    if (project !== null && !byKey.has(foldKey(project))) byKey.set(foldKey(project), project);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** The labels of the given prints, as the list shows them (an unnamed print gets the fallback label). Ids not in the database are left out. */
export function printLabels(ids: number[], db: DBX = getDb()): Map<number, { label: string; unnamed: boolean }> {
  const out = new Map<number, { label: string; unnamed: boolean }>();
  if (ids.length === 0) return out;
  const t = storedT(db);
  const rows = db
    .select({ id: schema.prints.id, name: schema.prints.name })
    .from(schema.prints)
    .where(inArray(schema.prints.id, ids))
    .all();
  for (const r of rows) {
    const unnamed = r.name.trim() === "";
    out.set(r.id, { label: unnamed ? t("prints.unnamed") : r.name, unnamed });
  }
  return out;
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

/** One print's own facts, for its edit page; null when there is no such print. */
export function loadPrint(
  id: number,
  db: DBX = getDb(),
): Pick<
  typeof schema.prints.$inferSelect,
  "id" | "name" | "note" | "failed" | "wasteG" | "failReason" | "project" | "printerProfileId"
> | null {
  return (
    db
      .select({
        id: schema.prints.id,
        name: schema.prints.name,
        note: schema.prints.note,
        failed: schema.prints.failed,
        wasteG: schema.prints.wasteG,
        failReason: schema.prints.failReason,
        project: schema.prints.project,
        printerProfileId: schema.prints.printerProfileId,
      })
      .from(schema.prints)
      .where(eq(schema.prints.id, id))
      .get() ?? null
  );
}
