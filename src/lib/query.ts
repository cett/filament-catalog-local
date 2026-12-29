/**
 * The query string of a page's searchParams, the way the browser writes it for a GET form: the entries in their order, an array
 * value as one entry per item, an undefined value left out, an empty value kept. A server page passes the result to FilterForm
 * as `drawn`, so the form and the URL are compared in the same form. Not in a "use client" module: a server page calls it.
 */
export function queryOf(sp: Record<string, string | string[] | undefined>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) out.append(key, item);
  }
  return out.toString();
}
