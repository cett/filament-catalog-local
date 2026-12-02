import { describe, expect, it } from "vitest";
import { AppError } from "@/i18n/errors";
import { decimal, emptyToNull, optionalDecimal } from "@/lib/parse";
import { formPositiveInt, formString } from "@/server/form-data";

describe("emptyToNull: an absent or empty field is null, the rest is kept", () => {
  it.each([undefined, null, "", " ", "\t\n  "])("%j is null", (v) => {
    expect(emptyToNull(v)).toBeNull();
  });

  it.each([["0"], [0], [false], ["a"], [" a "], [[]], [{}]])("%j is kept as the same value", (v) => {
    expect(emptyToNull(v)).toBe(v);
  });
});

describe("decimal: the number in a text with a decimal comma", () => {
  it.each([
    ["1.75", 1.75],
    ["1,75", 1.75],
    ["  1,75  ", 1.75],
    ["-0,5", -0.5],
    ["+2", 2],
    ["1e3", 1000],
    ["1000", 1000],
    ["0", 0],
    [",5", 0.5],
    ["5,", 5],
  ])("%j is %d", (text, expected) => {
    expect(decimal(text)).toBe(expected);
  });

  it.each(["", "   "])("an empty text %j is 0: the caller decides what empty means", (text) => {
    expect(decimal(text)).toBe(0);
  });

  it.each(["abc", "1,2,3", "1.2,3", "1,2.3", "1 000", "--1", "1,,5", "0x", "NaN-ish"])("%j is not a number", (text) => {
    expect(decimal(text)).toBeNaN();
  });

  it("only the first comma is the decimal mark", () => {
    expect(decimal("1,5")).toBe(1.5);
    expect(decimal("1,5,5")).toBeNaN(); // "1.5,5"
  });
});

describe("optionalDecimal: an optional number from a form value", () => {
  it.each([undefined, null, "", "  "])("%j is null", (v) => {
    expect(optionalDecimal(v)).toBeNull();
  });

  it("a text goes through the decimal comma", () => {
    expect(optionalDecimal("2,5")).toBe(2.5);
    expect(optionalDecimal(" 3 ")).toBe(3);
  });

  it("a text that is not a number gives NaN, for the schema behind it to refuse", () => {
    expect(optionalDecimal("abc")).toBeNaN();
  });

  it("a value that is already a number is kept, 0 included", () => {
    expect(optionalDecimal(0)).toBe(0);
    expect(optionalDecimal(4.5)).toBe(4.5);
  });

  it("a value of another type is passed on untouched", () => {
    const list: unknown[] = [];
    expect(optionalDecimal(list)).toBe(list);
    expect(optionalDecimal(true)).toBe(true);
  });
});

describe("formString and formPositiveInt: the readers of a server action's FormData", () => {
  const form = (entries: Record<string, string | Blob>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(entries)) fd.append(k, v);
    return fd;
  };

  it("formString reads the text of a field, as it was sent", () => {
    expect(formString(form({ a: " x " }), "a")).toBe(" x ");
    expect(formString(form({ a: "" }), "a")).toBe("");
  });

  it("formString reads a missing field and a file as the empty text", () => {
    expect(formString(form({}), "a")).toBe("");
    expect(formString(form({ a: new File(["x"], "a.txt") }), "a")).toBe("");
  });

  it("formPositiveInt reads a whole number above zero", () => {
    expect(formPositiveInt(form({ id: "7" }), "id")).toBe(7);
    expect(formPositiveInt(form({ id: " 12 " }), "id")).toBe(12);
  });

  it.each(["0", "-3", "1.5", "abc", "", "1e500"])("formPositiveInt refuses %j with the invalid id error", (value) => {
    expect(() => formPositiveInt(form({ id: value }), "id")).toThrow(AppError);
    expect(() => formPositiveInt(form({ id: value }), "id")).toThrow(expect.objectContaining({ message: "error.invalidId" }));
  });

  it("formPositiveInt refuses a missing field and a file", () => {
    expect(() => formPositiveInt(form({}), "id")).toThrow(AppError);
    expect(() => formPositiveInt(form({ id: new File(["1"], "id.txt") }), "id")).toThrow(AppError);
  });
});
