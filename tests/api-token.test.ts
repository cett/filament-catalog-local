import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOKEN_PREFIX, generateToken, hashToken, parseBearer, redact, verifyToken } from "@/server/api-tokens/token";

// The token core (src/server/api-tokens/token.ts): pure, no database and no environment. Cells: a known vector, the shape of a
// generated token, the constant-time check, the bearer parse, and the redaction.

const ROOT = path.resolve(__dirname, "..");

// a well-formed token: "fcm_" and 43 characters of the base64url alphabet
const VALID = "fcm_" + "Ab3_-".repeat(8) + "Ab3";
// the SHA-256 of VALID, computed outside the code under test: printf '%s' <token> | shasum -a 256
const VALID_HASH = "e00bf39a6d7147d7e1bd5f7f28d688f63b96a11810b418b135a5ff37a3982ca7";

describe("the known vector", () => {
  it("a fixed token gives a fixed hash (SHA-256 of the token text)", () => {
    expect(VALID).toHaveLength(47);
    expect(hashToken(VALID)).toBe(VALID_HASH);
    expect(verifyToken(VALID, VALID_HASH)).toBe(true);
  });
});

describe("generateToken", () => {
  it("makes a token of the shape fcm_ + 43 characters, a 12-character prefix and the hash of the token", () => {
    const g = generateToken();
    expect(g.token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    expect(g.prefix).toBe(g.token.slice(0, 12));
    expect(g.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(g.hash).toBe(hashToken(g.token));
  });

  it("the tokens are unique (1000 of them)", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(generateToken().token);
    expect(seen.size).toBe(1000);
  });

  it("the generated token passes its own check, and parseBearer accepts it", () => {
    const g = generateToken();
    expect(verifyToken(g.token, g.hash)).toBe(true);
    expect(parseBearer(`Bearer ${g.token}`)).toBe(g.token);
  });
});

describe("the prefix fcm_", () => {
  const body = "Ab3_-".repeat(8) + "Ab3";
  it("is the one prefix of the shape: a token of fcm_ and 43 characters is read, in a bearer header and in a log line", () => {
    expect(TOKEN_PREFIX).toBe("fcm_");
    expect(parseBearer(`Bearer fcm_${body}`)).toBe(`fcm_${body}`);
    expect(redact(`fcm_${body}`)).toBe("fcm_Ab3_-Ab3...");
  });

  it("a token of the old prefix, of another case, or of a wrong length is no token: not read, not shown", () => {
    for (const v of [
      `fil_${body}`,
      `FCM_${body}`,
      `Fcm_${body}`,
      `fcm${body}`,
      `fcm-${body}`,
      `fcm_${body.slice(1)}`,
      `fcm_${body}A`,
      body,
    ]) {
      expect(parseBearer(`Bearer ${v}`), v).toBeNull();
      expect(redact(v), v).toBe("[redacted]");
    }
  });

  it("a generated token never starts with the old prefix", () => {
    for (let i = 0; i < 200; i++) expect(generateToken().token.startsWith("fil_")).toBe(false);
  });
});

describe("verifyToken", () => {
  it("a wrong token, or a token with one character changed, is refused", () => {
    expect(verifyToken(VALID.slice(0, -1) + "x", VALID_HASH)).toBe(false);
    expect(verifyToken(VALID + "x", VALID_HASH)).toBe(false);
    expect(verifyToken("fcm_" + "x".repeat(43), VALID_HASH)).toBe(false);
  });

  it("a value of the wrong type, an empty value or a stored hash of the wrong shape is false, and nothing throws", () => {
    for (const presented of ["", "fcm_", 42, null, undefined, {}, [VALID]]) expect(verifyToken(presented, VALID_HASH)).toBe(false);
    for (const stored of ["", "abc", VALID_HASH.toUpperCase(), VALID_HASH + "0", "g".repeat(64), 7, null]) {
      expect(() => verifyToken(VALID, stored)).not.toThrow();
      expect(verifyToken(VALID, stored)).toBe(false);
    }
  });

  it("the comparison is timingSafeEqual (a source scan: a === would be a timing leak that a test cannot see)", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/server/api-tokens/token.ts"), "utf8");
    const body = src.slice(src.indexOf("export function verifyToken"));
    const fn = body.slice(0, body.indexOf("\n}\n") + 2);
    expect(fn).toMatch(/timingSafeEqual\(/);
    // the type guards compare with !==; the digests are compared by timingSafeEqual only
    expect(fn.replace(/typeof \w+ !== "string"/g, "")).not.toMatch(/===|!==|==|!=/);
  });
});

describe("parseBearer", () => {
  it("accepts exactly 'Bearer <token>', with the scheme in any case", () => {
    expect(parseBearer(`Bearer ${VALID}`)).toBe(VALID);
    expect(parseBearer(`bearer ${VALID}`)).toBe(VALID);
    expect(parseBearer(`BEARER ${VALID}`)).toBe(VALID);
  });

  it("refuses everything else with null", () => {
    const bad: unknown[] = [
      undefined,
      null,
      42,
      "",
      "Bearer",
      "Bearer ",
      VALID,
      `Basic ${VALID}`,
      `Bearer  ${VALID}`,
      `Bearer\t${VALID}`,
      ` Bearer ${VALID}`,
      `Bearer ${VALID} extra`,
      `Bearer ${VALID.slice(0, -1)}`,
      `Bearer ${VALID}0`,
      `Bearer fik_${VALID.slice(4)}`,
      `Bearer FIL_${VALID.slice(4)}`,
      `Bearer ${VALID.replace("_", "+")}`,
      `Bearer ${VALID.replace("-", "=")}`,
      `Bearer ${VALID.replace("Ab3", "A b")}`,
    ];
    for (const h of bad) expect(parseBearer(h)).toBeNull();
  });
});

describe("redact", () => {
  it("shows the prefix and an ellipsis, not the whole token", () => {
    const out = redact(VALID);
    expect(out).toBe("fcm_Ab3_-Ab3...");
    expect(out).not.toContain(VALID);
    expect(out).not.toContain(VALID.slice(12));
  });

  it("a value of another shape is '[redacted]', with no part of it", () => {
    for (const v of ["fcm_short", "not a token at all", 42, undefined, VALID + "tail"]) {
      const out = redact(v);
      expect(out).toBe("[redacted]");
    }
  });
});
