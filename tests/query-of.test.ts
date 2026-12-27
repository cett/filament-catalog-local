import { describe, expect, it } from "vitest";
import { queryOf } from "@/lib/query";

describe("queryOf: the query string of a page's searchParams", () => {
  it("keeps the order of the entries, writes an array value one entry per item, and leaves out an undefined value", () => {
    expect(queryOf({ material: "PLA", maker: undefined, color: ["red", "blue"], q: "" })).toBe("material=PLA&color=red&color=blue&q=");
  });

  it("is the string a GET form writes for the same fields, so the form can match its own submit against it", () => {
    const fromForm = new URLSearchParams([
      ["material", "PLA & PETG"],
      ["q", "a+b"],
    ]).toString();
    expect(queryOf({ material: "PLA & PETG", q: "a+b" })).toBe(fromForm);
  });

  it("is empty for a page with no parameters", () => {
    expect(queryOf({})).toBe("");
  });
});
