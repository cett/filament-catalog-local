// Search over the validated catalogue, in memory (the measured 10 000 entries are searched in well under a millisecond, so there is
// no separate index structure: one pass over precomputed text). Pure functions, no I/O.
//
// What matches: every WORD of the query must appear as a substring of "manufacturer name material" (accent and case blind, through
// the same `norm()` the profile matching uses), so "prusa petg" and "petg prusa" give the same list. A query shorter than 3
// characters gives no result and a flag instead (a one or two letter query matches most of the file). The manufacturer and the
// material family narrow the result, they do not replace the query. The result order is fixed: manufacturer, name, material,
// weight, id; so a page never changes between two identical searches, and paging is stable.
import { MATERIAL_FAMILIES } from "@/lib/fields";
import { familyFromMaterial, norm } from "@/lib/normalize";
import type { CatalogEntry } from "./validate";

export const MIN_QUERY_LENGTH = 3;
export const PAGE_SIZE = 20;

interface Row {
  entry: CatalogEntry;
  /** the normalised "manufacturer name material" the words are looked up in */
  hay: string;
  /** the normalised manufacturer, for the manufacturer filter */
  mfr: string;
  family: string;
}

export interface CatalogIndex {
  /** The entries in the fixed result order. */
  readonly entries: readonly CatalogEntry[];
  /** The distinct manufacturer names (as written in the file), for the manufacturer chooser, in result order. */
  readonly manufacturers: readonly string[];
  /** The material families that occur, in the order of the app's family list. */
  readonly families: readonly string[];
  /** @internal precomputed rows, parallel to `entries` */
  readonly rows: readonly Row[];
  /** @internal */
  readonly byId: ReadonlyMap<string, CatalogEntry>;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Builds the index once per downloaded list. */
export function buildIndex(source: readonly CatalogEntry[]): CatalogIndex {
  const rows: (Row & { sort: [string, string, string, number, string] })[] = source.map((entry) => ({
    entry,
    hay: norm(`${entry.manufacturer ?? ""} ${entry.name ?? ""} ${entry.material ?? ""}`),
    mfr: norm(entry.manufacturer),
    family: familyFromMaterial(entry.material),
    sort: [norm(entry.manufacturer), norm(entry.name), norm(entry.material), entry.weight ?? Infinity, entry.id],
  }));
  rows.sort(
    (a, b) =>
      cmp(a.sort[0], b.sort[0]) ||
      cmp(a.sort[1], b.sort[1]) ||
      cmp(a.sort[2], b.sort[2]) ||
      (a.sort[3] === b.sort[3] ? 0 : a.sort[3] < b.sort[3] ? -1 : 1) ||
      cmp(a.sort[4], b.sort[4]),
  );
  const manufacturers: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const m = r.entry.manufacturer;
    if (m && !seen.has(r.mfr)) {
      seen.add(r.mfr);
      manufacturers.push(m);
    }
  }
  const present = new Set(rows.map((r) => r.family));
  return {
    entries: rows.map((r) => r.entry),
    manufacturers,
    families: MATERIAL_FAMILIES.filter((f) => present.has(f)),
    rows,
    byId: new Map(rows.map((r) => [r.entry.id, r.entry])),
  };
}

export const EMPTY_INDEX: CatalogIndex = buildIndex([]);

export interface SearchOptions {
  query: string;
  /** A manufacturer name (matched accent and case blind, whole name). */
  manufacturer?: string | null;
  /** A material family of the app (`MATERIAL_FAMILIES`). An unknown family matches nothing. */
  family?: string | null;
  /** 1-based. Anything below 1 or not a number is page 1; beyond the last page is the last page. */
  page?: number;
}

export interface SearchResult {
  /** True when the query is shorter than MIN_QUERY_LENGTH: nothing was searched. */
  tooShort: boolean;
  total: number;
  /** The page returned (after clamping). */
  page: number;
  /** The number of pages (0 when there is no result). */
  pages: number;
  items: CatalogEntry[];
}

export function searchCatalog(index: CatalogIndex, options: SearchOptions): SearchResult {
  const q = norm(options.query);
  if (q.length < MIN_QUERY_LENGTH) return { tooShort: true, total: 0, page: 1, pages: 0, items: [] };
  const words = q.split(" ");
  const mfr = options.manufacturer ? norm(options.manufacturer) : null;
  const family = options.family ?? null;

  const hits: CatalogEntry[] = [];
  for (const r of index.rows) {
    if (mfr !== null && r.mfr !== mfr) continue;
    if (family !== null && r.family !== family) continue;
    if (words.every((w) => r.hay.includes(w))) hits.push(r.entry);
  }

  const pages = Math.ceil(hits.length / PAGE_SIZE);
  const asked = Number.isFinite(options.page) ? Math.floor(options.page as number) : 1;
  const page = Math.min(Math.max(1, asked), Math.max(1, pages));
  return { tooShort: false, total: hits.length, page, pages, items: hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
}

/** The entry with this catalogue id, or null (the id of a list that has changed since the search is simply gone). */
export const findById = (index: CatalogIndex, id: string): CatalogEntry | null => index.byId.get(id) ?? null;
