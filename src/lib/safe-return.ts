// Where a spool form may send the user back to after a write. The address comes from the form, so it is matched against this
// list and nothing else: the catalog with its filter parameters, and the page of one scanned spool. Both are paths of this
// app only (no scheme, no host, no dot segment).

export const SAFE_RETURN = /^(\/catalog(\?[A-Za-z0-9_=&%.,+-]*)?|\/s\/[A-Za-z0-9-]+)$/;
