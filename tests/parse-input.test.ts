import { describe, expect, it } from "vitest";
import { z } from "zod";
import { documentIdSchema, EXPORT_FORMATS, exportFormatSchema, parseInput } from "@/lib/parse-input";

describe("parseInput: a discriminated result, never a response", () => {
  it("returns the parsed value of a valid input", () => {
    expect(parseInput(z.string(), "x")).toEqual({ ok: true, data: "x" });
  });

  it("returns the schema's OUTPUT: a default and a transform are applied", () => {
    expect(parseInput(z.string().default("fallback"), undefined)).toEqual({ ok: true, data: "fallback" });
    expect(
      parseInput(
        z.string().transform((s) => s.length),
        "four",
      ),
    ).toEqual({ ok: true, data: 4 });
  });

  it("returns the zod error of an invalid input instead of throwing", () => {
    const r = parseInput(z.enum(["a", "b"]), "c");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(z.ZodError);
      expect(r.error.issues.length).toBe(1);
    }
  });

  it("an input of the wrong type is a failure too, including null and undefined without a default", () => {
    for (const bad of [null, undefined, 5, {}, []]) expect(parseInput(z.string(), bad).ok).toBe(false);
  });
});

// The routes had these checks by hand. Each schema is compared with that expression, copied verbatim, over one table.

describe("exportFormatSchema equals the format check GET /api/export had by hand", () => {
  // what the route did: format = searchParams.get("format") ?? "json", then three exact matches, anything else a 400
  const legacy = (raw: string | null): string | null => {
    const format = raw ?? "json";
    if (format === "csv-profiles" || format === "csv-spools" || format === "json") return format;
    return null;
  };
  const table: (string | null)[] = [
    null,
    "",
    " ",
    "json",
    "JSON",
    "Json",
    "csv-profiles",
    "csv-spools",
    "csv",
    "csv-profiles ",
    " json",
    "xml",
    "json,csv-spools",
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
  ];
  it.each(table.map((v) => [JSON.stringify(v), v] as const))("format %s", (_label, raw) => {
    const r = parseInput(exportFormatSchema, raw ?? undefined);
    const old = legacy(raw);
    expect(r.ok).toBe(old !== null);
    if (r.ok) expect(r.data).toBe(old);
  });

  it("lists exactly the three formats the route answers", () => {
    expect([...EXPORT_FORMATS]).toEqual(["json", "csv-profiles", "csv-spools"]);
  });
});

describe("documentIdSchema equals the id check GET /api/files/[id] had by hand", () => {
  // what the route did: n = Number(id); a document is looked up only when Number.isInteger(n) && n > 0, else a 404
  const legacy = (id: string): number | null => {
    const n = Number(id);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const table = [
    "1",
    "42",
    "007",
    "+5",
    " 5 ",
    "1e3",
    "0x10",
    "0b11",
    "0",
    "-0",
    "-3",
    "1.5",
    "1.0",
    "",
    " ",
    "abc",
    "5abc",
    "Infinity",
    "-Infinity",
    "NaN",
    "1e21",
    "9007199254740991",
    "9007199254740993",
    "٣",
  ];
  it.each(table.map((v) => [JSON.stringify(v), v] as const))("id %s", (_label, id) => {
    const r = parseInput(documentIdSchema, id);
    const old = legacy(id);
    expect(r.ok).toBe(old !== null);
    if (r.ok) expect(r.data).toBe(old);
  });

  it("is not a safe-integer test: an id above 2^53 is accepted by both, as before", () => {
    expect(parseInput(documentIdSchema, "9007199254740993").ok).toBe(true);
  });

  it("only takes text: a number in the place of the text is a failure, as the address segment is always text", () => {
    expect(parseInput(documentIdSchema, 5).ok).toBe(false);
  });
});
