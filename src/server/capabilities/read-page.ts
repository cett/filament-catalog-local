import { z } from "zod";

// The one page window of the list reads: `limit` (1 to 200, default 50) and `offset` (rows to skip, default 0) in the input, and the
// answer carries the total, the window and whether there is more. A list read is never unbounded. The rows themselves come from
// the domain functions of the pages (their filters and their sorts); this only cuts the window.

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

/** The `limit` and `offset` fields of a list input, to spread into its z.object. */
export const pageInput = {
  limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`rows to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
  offset: z.number().int().min(0).optional().describe("rows to skip; default 0"),
};

export type PageInput = { limit?: number; offset?: number };

/** One window of an already filtered and sorted list: the rows (mapped by `view`), the total and the window. */
export function pageOf<T, V>(rows: readonly T[], a: PageInput, view: (row: T) => V) {
  const limit = a.limit ?? DEFAULT_LIMIT;
  const offset = a.offset ?? 0;
  const items = rows.slice(offset, offset + limit).map(view);
  return { total: rows.length, offset, limit, has_more: offset + items.length < rows.length, items };
}
