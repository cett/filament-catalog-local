import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// The API token, transport-free: the REST and the MCP endpoint both read a bearer token with parseBearer and check it with
// verifyToken. Nothing here touches the database, the environment or a log. The raw token is returned by generateToken ONLY;
// everything else keeps the hash, the prefix or the redacted form.
//
// A token is "fcm_" followed by 32 random bytes in base64url (43 characters). Its entropy is high, so a plain SHA-256 is the
// right hash: a slow key-derivation function would buy nothing here.
//
// The prefix was "fil_" until this change. The shape check below is the only place that reads it, so a token of the old shape is
// no bearer token any more: parseBearer says null and both endpoints answer their one 401, whatever the stored hash is.

export const TOKEN_PREFIX = "fcm_";

/** 32 random bytes in base64url without padding is 43 characters. */
const BODY = "[A-Za-z0-9_-]{43}";
const TOKEN = new RegExp(`^${TOKEN_PREFIX}${BODY}$`);
const BEARER = /^bearer (\S+)$/i;
const HASH = /^[0-9a-f]{64}$/;

/** The SHA-256 of a token, in hex. The only form of a token that is kept. */
export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** A new token: the raw value (to show once), its prefix for a list ("fcm_" and 8 characters) and its hash (to store). */
export function generateToken(): { token: string; prefix: string; hash: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, prefix: token.slice(0, TOKEN_PREFIX.length + 8), hash: hashToken(token) };
}

/**
 * Whether a presented token matches a stored hash. The hash of the presented value is compared with timingSafeEqual, so the
 * answer does not depend on how much of it is right. A value of the wrong type or a stored hash of the wrong shape is false
 * (never a throw).
 */
export function verifyToken(presented: unknown, storedHash: unknown): boolean {
  if (typeof presented !== "string" || typeof storedHash !== "string" || !HASH.test(storedHash)) return false;
  // both sides are 32 bytes here: a SHA-256 digest, and a stored hash that HASH has checked to be 64 hex characters
  return timingSafeEqual(Buffer.from(hashToken(presented), "hex"), Buffer.from(storedHash, "hex"));
}

/**
 * The token of an `Authorization` header: exactly "Bearer <token>", with the scheme in any case and one space between the two.
 * Anything else (another scheme, two spaces, a token of the wrong shape, extra text) is null.
 */
export function parseBearer(authorization: unknown): string | null {
  if (typeof authorization !== "string") return null;
  const m = BEARER.exec(authorization);
  if (!m) return null;
  const token = m[1]!;
  return TOKEN.test(token) ? token : null;
}

/** A token for a log line: the prefix and an ellipsis. A value of another shape is shown as "[redacted]", with no part of it. */
export function redact(token: unknown): string {
  if (typeof token !== "string" || !TOKEN.test(token)) return "[redacted]";
  return token.slice(0, TOKEN_PREFIX.length + 8) + "...";
}
