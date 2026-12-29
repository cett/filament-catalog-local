/**
 * The key of a spool list's selection: the same for the same list, a new one when the list on the screen changes (a page, a
 * filter, a place, a message back from an action). Parameters are sorted so their order does not matter, and an absent one is
 * left out. Not a client module: the server pages call it and pass the key on.
 */
export function selectionKeyOf(query: object): string {
  const entries = Object.entries(query as Record<string, unknown>)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}
