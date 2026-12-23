import { createHash } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";

// The idempotency of an agent's writes. A call that carries a `client_ref` is looked up first, for the token that makes it:
//   - the same reference with the same capability and the same input gives the STORED answer and writes nothing again;
//   - the same reference with another capability or another input is a `client_ref_conflict` (an error, never a silent overwrite);
//   - a new reference runs the write and stores its answer.
// The lookup, the write and the storing of the answer are ONE transaction. The write's own transactions inside it become savepoints
// (better-sqlite3 nests them), so a write that fails leaves no reference behind and the same call can be repeated, and two calls
// cannot both find the reference free: the whole section is synchronous, with no await between the lookup and the insert.

/** The longest reference, in characters. The table accepts up to 128 (a wider net than this limit, which the input enforces). */
export const CLIENT_REF_MAX = 64;

/**
 * The ONE rule of a reference, for the `client_ref` of the body (the input schema of MCP and REST), the `Idempotency-Key` header and
 * the OpenAPI description: 1 to CLIENT_REF_MAX characters from \x21 to \x7e (the visible ASCII range: no space, no control character,
 * nothing outside ASCII). A reference is a text an agent chooses; one rule keeps the body and the header the same reference.
 */
export const CLIENT_REF_PATTERN = "^[\\x21-\\x7e]+$";
export const CLIENT_REF_RE = new RegExp(CLIENT_REF_PATTERN);
/** Whether a text is a valid reference (the length and the characters). */
export const isClientRef = (v: string): boolean => v.length >= 1 && v.length <= CLIENT_REF_MAX && CLIENT_REF_RE.test(v);

/**
 * How long a stored answer is kept, in hours, counted from the moment it was stored. The same call after this long is a new write.
 * Expired rows are removed in the same transaction as the write, for every token (table upkeep, not a token operation).
 */
export const CLIENT_REF_TTL_HOURS = 24;

/** JSON with the keys sorted at every depth, so the same input in another key order is the same text. */
function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

/** The hash a stored reference keeps of its call: the capability and the input (without the reference and `confirm`). */
export const inputHashOf = (capability: string, input: unknown): string =>
  createHash("sha256")
    .update(`${capability}\n${canonical(input)}`)
    .digest("hex");

const isThenable = (v: unknown): boolean => typeof v === "object" && v !== null && typeof (v as { then?: unknown }).then === "function";

/**
 * Runs `run` once for a (token, reference) pair. `run` must be synchronous: a transaction cannot wait for a promise, so an async
 * write could be committed before it finished. Every write of the daily set is synchronous; an async one is refused with an error
 * (a fault of the code, not of the caller), and nothing is stored for it.
 */
export function runWithClientRef(opts: {
  tokenId: number;
  clientRef: string;
  capability: string;
  input: unknown;
  run: () => unknown;
  /** The clock of the expiry check. Defaults to the current time; a test passes its own. */
  now?: Date;
}): unknown {
  const inputHash = inputHashOf(opts.capability, opts.input);
  // created_at is UTC text in the form of toISOString(), so comparing the text compares the times
  const cutoff = new Date((opts.now ?? new Date()).getTime() - CLIENT_REF_TTL_HOURS * 3_600_000).toISOString();
  return getDb().transaction((tx) => {
    // the expired references go first, so an expired one is not an answer; a failed write rolls this removal back with it
    tx.delete(schema.apiClientRefs).where(lt(schema.apiClientRefs.createdAt, cutoff)).run();
    const found = tx
      .select()
      .from(schema.apiClientRefs)
      .where(and(eq(schema.apiClientRefs.tokenId, opts.tokenId), eq(schema.apiClientRefs.clientRef, opts.clientRef)))
      .get();
    if (found) {
      if (found.capability !== opts.capability || found.inputHash !== inputHash) throw new AppError("clientRef.error.conflict");
      return JSON.parse(found.resultJson) as unknown;
    }
    const value = opts.run();
    if (isThenable(value)) throw new Error(`the capability ${opts.capability} is asynchronous and cannot take a client_ref`);
    tx.insert(schema.apiClientRefs)
      .values({
        tokenId: opts.tokenId,
        clientRef: opts.clientRef,
        capability: opts.capability,
        inputHash,
        resultJson: JSON.stringify(value ?? null),
      })
      .run();
    return value;
  });
}
