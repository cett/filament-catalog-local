export const PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 25;

export type PageSize = (typeof PAGE_SIZES)[number];

export interface Paging {
  page: number;
  size: PageSize;
  pages: number;
  /** 1-based first and last row on the page; 0 and 0 when there is no row */
  from: number;
  to: number;
  total: number;
}

const PLAIN_INTEGER = /^\d+$/;

function plainInteger(value: string | string[] | undefined): number | null {
  const first = Array.isArray(value) ? value[0] : value; // a repeated parameter counts its first value, as the catalogue does
  return first !== undefined && PLAIN_INTEGER.test(first) ? Number(first) : null;
}

export function parsePaging(sp: { page?: string | string[]; size?: string | string[] }, total: number): Paging {
  const requested = plainInteger(sp.size);
  const size = PAGE_SIZES.find((s) => s === requested) ?? DEFAULT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, plainInteger(sp.page) ?? 1), pages);
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = total === 0 ? 0 : Math.min(page * size, total);
  return { page, size, pages, from, to, total };
}

export function sliceOf<T>(rows: readonly T[], p: { page: number; size: number }): T[] {
  return rows.slice((p.page - 1) * p.size, p.page * p.size);
}

/** Writes the page and the size into a query, leaving out the defaults so the plain URL stays plain. */
export function setPaging(params: URLSearchParams, p: { page: number; size: number }): void {
  if (p.size !== DEFAULT_PAGE_SIZE) params.set("size", String(p.size));
  if (p.page > 1) params.set("page", String(p.page));
}
