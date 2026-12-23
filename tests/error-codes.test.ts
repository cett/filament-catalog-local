import fs from "node:fs";
import path from "node:path";
import { ZodError, z } from "zod";
import { describe, expect, it } from "vitest";
import { AppError, appMsg } from "@/i18n/errors";
import { ERROR_CODE_BY_KEY, ERROR_CODES, errorCodeOf, httpStatusOf } from "@/server/error-codes";

// The error-code table against the source: every i18n key that can reach a user as an error has a code, and a code without a key
// is refused. The scan reads the real files under src, so a new `throw new AppError("x.y")` fails here until the table has a row.

const ROOT = path.resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(d.name) ? [p] : [];
  });
}
const FILES = sourceFiles(path.join(ROOT, "src")).map((f) => ({
  rel: path.relative(ROOT, f).split(path.sep).join("/"),
  text: fs.readFileSync(f, "utf8"),
}));

/** Keys given as a string literal to the two ways an error is raised. */
const LITERAL = /(?:new AppError|appMsg)\(\s*"([^"]+)"/g;

/**
 * The keys that reach the two raisers through a variable (so no literal sits at the call), with where their VALUES are written:
 * `fail("key")` in the profile value parsers (profiles.ts raises them with `appMsg(r.key, ...)`) and `errorKey: "key"` in the
 * advanced-settings field list (app-settings.ts raises them with `new AppError(f.errorKey, ...)`).
 */
const INDIRECT_VALUES: { file: string; re: RegExp }[] = [
  { file: "src/lib/profile-values.ts", re: /\bfail\(\s*"([^"]+)"/g },
  { file: "src/lib/app-settings.ts", re: /errorKey:\s*"([^"]+)"/g },
];

/** The call sites whose first argument is not a literal. This list is exact: a new such site must be added here ON PURPOSE. */
const NON_LITERAL_SITES: Record<string, number> = {
  "src/server/app-settings.ts": 1, // new AppError(f.errorKey, ...): the four keys of ADVANCED_FIELDS
  "src/server/profiles.ts": 1, // appMsg(r.key, ...): the keys of the profile value parsers
};

const keysIn = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1]);

function sourceKeys(): Set<string> {
  const keys = new Set<string>();
  for (const f of FILES) for (const k of keysIn(f.text, LITERAL)) keys.add(k);
  for (const { file, re } of INDIRECT_VALUES) {
    const f = FILES.find((x) => x.rel === file);
    if (!f) throw new Error(`${file} is gone: update INDIRECT_VALUES`);
    for (const k of keysIn(f.text, re)) keys.add(k);
  }
  return keys;
}

describe("the error-code table follows the source", () => {
  it("every key the source can raise has a code", () => {
    const missing = [...sourceKeys()].filter((k) => !(k in ERROR_CODE_BY_KEY)).sort();
    expect(missing).toEqual([]);
  });

  it("no row of the table is a key nobody raises any more", () => {
    const keys = sourceKeys();
    const stale = Object.keys(ERROR_CODE_BY_KEY)
      .filter((k) => !keys.has(k))
      .sort();
    expect(stale).toEqual([]);
  });

  it("the indirect value lists were found (a renamed helper would otherwise empty the scan silently)", () => {
    const keys = sourceKeys();
    for (const k of ["validation.hexList", "validation.country", "settings.advanced.uploadMax.invalid"]) expect(keys.has(k)).toBe(true);
    expect(keys.size).toBeGreaterThan(50);
  });

  it("the non-literal call sites are exactly the listed ones", () => {
    const found: Record<string, number> = {};
    for (const f of FILES) {
      const n = [...f.text.matchAll(/(?:new AppError|\bappMsg)\(\s*(?!")(?=[A-Za-z_$])/g)].length;
      if (n > 0) found[f.rel] = n;
    }
    expect(found).toEqual(NON_LITERAL_SITES);
  });

  it("the scan itself: a literal and a non-literal call are told apart", () => {
    expect(keysIn('throw new AppError("a.b", { x: 1 }); appMsg( "c.d" )', LITERAL)).toEqual(["a.b", "c.d"]);
    expect("new AppError(key)".match(/(?:new AppError|\bappMsg)\(\s*(?!")(?=[A-Za-z_$])/g)).toHaveLength(1);
    expect('new AppError("k")'.match(/(?:new AppError|\bappMsg)\(\s*(?!")(?=[A-Za-z_$])/g)).toBeNull();
  });
});

describe("the codes", () => {
  it("every row maps to a defined code, and every code has an HTTP status", () => {
    for (const code of Object.values(ERROR_CODE_BY_KEY)) expect(code in ERROR_CODES).toBe(true);
    for (const [code, status] of Object.entries(ERROR_CODES)) {
      expect(Number.isInteger(status)).toBe(true);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(httpStatusOf(code as keyof typeof ERROR_CODES)).toBe(status);
    }
  });

  it("every code an agent endpoint answers with at the transport level is in the table, with its HTTP status", () => {
    // the MCP endpoint says these words in `{ error: code }`, the REST endpoint in `{ error: { code } }`; a client reads the same table
    const transport = {
      unauthorized: 401,
      forbidden_origin: 403,
      not_found: 404,
      method_not_allowed: 405,
      payload_too_large: 413,
      internal: 500,
    } as const;
    for (const [code, status] of Object.entries(transport)) expect(ERROR_CODES[code as keyof typeof ERROR_CODES], code).toBe(status);
  });

  it("the table and the status list are pinned: a code or a row changes only on purpose", () => {
    const file = path.join(ROOT, "tests/golden/error-codes.json");
    const actual = { codes: ERROR_CODES, keys: ERROR_CODE_BY_KEY };
    if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(file, JSON.stringify(actual, null, 2) + "\n");
    expect(actual).toEqual(JSON.parse(fs.readFileSync(file, "utf8")));
  });
});

describe("errorCodeOf", () => {
  it("an AppError gets the code of its key", () => {
    expect(errorCodeOf(new AppError("stock.error.spoolNotFound"))).toBe("not_found");
    expect(errorCodeOf(new AppError("stock.error.eventBackdated"))).toBe("preview_required");
    expect(errorCodeOf(new AppError("stock.error.planChanged"))).toBe("preview_stale");
    expect(errorCodeOf(new AppError("system_currency.locked"))).toBe("conflict");
    expect(errorCodeOf(new AppError("prints.recalc.blocked"))).toBe("rule_violation");
    expect(errorCodeOf(new AppError("upload.error.tooLarge"))).toBe("payload_too_large");
  });

  it("an AppError with a key that is not in the table is internal, not a guess", () => {
    expect(errorCodeOf(new AppError("not.in.the.table"))).toBe("internal");
  });

  it("a ZodError is a bad input, with or without an appMsg message", () => {
    const e = z.object({ n: z.number() }).safeParse({ n: "x" }).error as ZodError;
    expect(errorCodeOf(e)).toBe("invalid_input");
    expect(errorCodeOf(new ZodError([{ code: "custom", message: appMsg("validation.needUsed"), path: ["usedG"] }]))).toBe("invalid_input");
  });

  it("anything else is internal", () => {
    for (const v of [new Error("boom"), "text", null, undefined, 42]) expect(errorCodeOf(v)).toBe("internal");
  });
});
