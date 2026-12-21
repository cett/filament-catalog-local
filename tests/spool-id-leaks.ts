// The one finder of a spool's database id in an answer, shared by the MCP sweep (mcp-no-spool-id.test.ts) and the REST one: an agent
// names a spool by its CODE, and the id of the row never leaves the server. It looks at the KEYS of the answer, not at a value: an id
// that happens to equal some other number would hide from a value check.

const SPOOL_KEYS = new Set(["spool", "spools"]);

/**
 * Paths where a spool object carries an `id` key, or where any key says spool id. An object is a spool when it sits under a `spool` or
 * `spools` key, or when its `code` is a spool code. The profile inside a spool is not one (its id is public: it is an input).
 */
export function spoolIdLeaks(value: unknown, path = "$", asSpool = false): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => spoolIdLeaks(v, `${path}[${i}]`, asSpool));
  if (value === null || typeof value !== "object") return [];
  const obj = value as Record<string, unknown>;
  const isSpool = asSpool || (typeof obj.code === "string" && /^FC-/.test(obj.code));
  const found: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if ((isSpool && k === "id") || k === "spoolId" || k === "spool_id") found.push(`${path}.${k}`);
    found.push(...spoolIdLeaks(v, `${path}.${k}`, SPOOL_KEYS.has(k)));
  }
  return found;
}
