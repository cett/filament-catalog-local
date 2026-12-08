// The server side of the "Fill from the catalogue" section of the New filament page: reads the query, asks the catalogue (only when
// the person actually searched or picked an entry), decides for every result row whether the product is already in the app (the
// "already there" rule), and turns a picked entry into the pre-fill of the form. Nothing here renders; the page and the section
// component only show what this returns.
//
// Two rules that matter:
//  - opening the page downloads NOTHING: `load()` is called only for a query of at least MIN_QUERY_LENGTH characters or for a picked
//    entry (`catalog`). A switched-off catalogue (empty address) is known from the setting alone, with no `load()` at all.
//  - a product the app already has cannot be picked: every result row goes through `matchAgainst` (one read of the profile table
//    for the whole page), and the save checks again (see ./save.ts).
import { getDb, type DBX, schema } from "@/db/client";
import { spoolmanDbUrl } from "@/config/env";
import { norm } from "@/lib/normalize";
import { matchAgainst } from "@/server/match";
import { storedT } from "@/server/settings";
import { identityOf } from "./identity";
import { getCatalog } from "./index";
import { mapEntry, type CatalogPrefill } from "./map";
import { MIN_QUERY_LENGTH, findById, searchCatalog } from "./search";
import type { CatalogStatus } from "./state";
import type { CatalogEntry } from "./validate";

/** What the section reads from the address of the page. Every value is plain text; nothing is trusted. */
export interface CatalogQuery {
  q: string;
  manufacturer: string;
  family: string;
  page: number;
  /** The id of the picked catalogue entry, "" when none. */
  catalog: string;
  /** The "refresh now" button: skips the freshness check and the wait after a failure. */
  refresh: boolean;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (raw: Raw, key: string): string => {
  const v = raw[key];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};
/** The longest text a query field may carry; longer input is cut (the address of a page is not a place for a book). */
const MAX_FIELD = 200;

export function parseCatalogQuery(raw: Raw): CatalogQuery {
  const page = Number.parseInt(one(raw, "page"), 10);
  return {
    q: one(raw, "q").slice(0, MAX_FIELD).trim(),
    manufacturer: one(raw, "manufacturer").slice(0, MAX_FIELD).trim(),
    family: one(raw, "family").slice(0, MAX_FIELD).trim(),
    page: Number.isFinite(page) && page > 0 ? page : 1,
    catalog: one(raw, "catalog").slice(0, MAX_FIELD).trim(),
    refresh: one(raw, "refresh") === "1",
  };
}

/** A profile the app has, as a link target of a result row. */
export interface ExistingProfile {
  id: number;
  label: string;
}

/** What the person may do with a result row. */
export type RowDecision =
  | { kind: "new" }
  /** The product is already in the app: not selectable, with a link to the profile. */
  | { kind: "match"; profile: ExistingProfile }
  /** A similar profile exists: selectable, with a warning that names the candidates. */
  | { kind: "review"; candidates: ExistingProfile[] };

export interface CatalogRow {
  entry: CatalogEntry;
  decision: RowDecision;
}

export interface CatalogResults {
  total: number;
  page: number;
  pages: number;
  rows: CatalogRow[];
}

/** The picked entry: its pre-fill, or the news that the id is not in the list any more. */
export type CatalogPick = { found: true; prefill: CatalogPrefill } | { found: false };

export type CatalogSection =
  /** The catalogue is switched off (empty address): the section does not appear at all. */
  | { kind: "off" }
  | {
      kind: "on";
      query: CatalogQuery;
      /** null while nothing was asked (the page was just opened or the query is too short): no download happened. */
      status: CatalogStatus | null;
      fetchedAt: number | null;
      /** A query was given but is shorter than MIN_QUERY_LENGTH. */
      tooShort: boolean;
      /** The manufacturers of the loaded list (empty until the list was loaded). */
      manufacturers: string[];
      results: CatalogResults | null;
      pick: CatalogPick | null;
    };

const profileLabel = (p: schema.MaterialProfile): string =>
  [p.manufacturer, p.productName, p.colorName, p.netWeightG ? `${p.netWeightG} g` : null].filter(Boolean).join(" · ");

/** The decision for each entry, with one read of the profile table for all of them. */
export function decideRows(entries: CatalogEntry[], db: DBX): CatalogRow[] {
  if (entries.length === 0) return [];
  const all = db.select().from(schema.materialProfiles).all();
  const byId = new Map(all.map((p) => [p.id, p]));
  const st = storedT(db);
  return entries.map((entry) => {
    const d = matchAgainst(identityOf(mapEntry(entry).values), all, st);
    if (d.kind === "match") {
      const p = byId.get(d.profileId)!;
      return { entry, decision: { kind: "match", profile: { id: p.id, label: profileLabel(p) } } };
    }
    if (d.kind === "review")
      return { entry, decision: { kind: "review", candidates: d.candidates.map((c) => ({ id: c.profile_id, label: c.label })) } };
    return { entry, decision: { kind: "new" } };
  });
}

/** True when the address setting switches the catalogue on. Read from the setting alone: no download, no disk. */
export const catalogOn = (): boolean => spoolmanDbUrl().trim() !== "";

export async function loadCatalogSection(query: CatalogQuery, db: DBX = getDb()): Promise<CatalogSection> {
  if (!catalogOn()) return { kind: "off" };

  const wantsSearch = norm(query.q).length >= MIN_QUERY_LENGTH;
  const tooShort = query.q !== "" && !wantsSearch;
  const picked = query.catalog !== "";
  // the page was only opened (or the query is too short): nothing is loaded, nothing is downloaded
  if (!wantsSearch && !picked && !query.refresh)
    return { kind: "on", query, status: null, fetchedAt: null, tooShort, manufacturers: [], results: null, pick: null };

  const state = await getCatalog().load({ refresh: query.refresh });
  const pick: CatalogPick | null = picked
    ? (() => {
        const entry = findById(state.index, query.catalog);
        return entry ? { found: true, prefill: mapEntry(entry, state.fetchedAt) } : { found: false };
      })()
    : null;

  let results: CatalogResults | null = null;
  // a found pick shows the form pre-filled, not the list; a missing one shows the list again so the person can search anew
  if (wantsSearch && !(pick && pick.found)) {
    const r = searchCatalog(state.index, {
      query: query.q,
      manufacturer: query.manufacturer || null,
      family: query.family || null,
      page: query.page,
    });
    results = { total: r.total, page: r.page, pages: r.pages, rows: decideRows(r.items, db) };
  }

  return {
    kind: "on",
    query,
    status: state.status,
    fetchedAt: state.fetchedAt,
    tooShort,
    manufacturers: [...state.index.manufacturers],
    results,
    pick,
  };
}

/** The form pre-fill of a picked entry: the `initial` values (every value text), the origins (all secondary) and the spec rows. */
export function prefillForForm(prefill: CatalogPrefill): {
  initial: Record<string, string>;
  origins: Record<string, string>;
  specs: { key: string; label: string; value: string; unit: string; testMethod: string; origin: string }[];
} {
  const initial: Record<string, string> = {};
  const origins: Record<string, string> = {};
  for (const [key, v] of Object.entries(prefill.values)) {
    // a tristate field is "yes" / "no" in the form; the catalogue only ever says yes
    initial[key] = v === true ? "yes" : String(v);
    origins[key] = "secondary";
  }
  const specs = prefill.specs.map((s) => ({
    key: s.key,
    label: s.label,
    value: String(s.value),
    unit: s.unit ?? "",
    testMethod: s.testMethod ?? "",
    origin: s.origin ?? "",
  }));
  return { initial, origins, specs };
}
