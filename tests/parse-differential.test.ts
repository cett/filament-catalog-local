import { describe, expect, it } from "vitest";
import { decimal, emptyToNull, optionalDecimal } from "@/lib/parse";

// Differential table: every expression the shared helpers replaced is copied here VERBATIM (as it stood before the
// helpers existed) and compared with the helper over one fixed input table. A site may only use a helper if this shows
// the two give the same result, so moving the site over cannot change what a person's input means.

// the old per-module copy of the empty-field rule (it was duplicated in server/equipment.ts, server/profiles.ts, server/stock.ts)
const legacyEmptyToNull = (v: unknown) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v);

const OBJECT = { a: 1 };
const ARRAY = [1, 5];
const ALL: unknown[] = [
  "",
  " ",
  "1,5",
  "1.5",
  " 1,5 ",
  "1,5,2",
  "abc",
  "-0",
  "1e3",
  "0x10",
  "Infinity",
  "NaN",
  null,
  undefined,
  0,
  -0,
  1.5,
  NaN,
  Infinity,
  OBJECT,
  ARRAY,
  true,
  // more texts around the edges: a lone comma, a trailing or leading mark, tabs and line breaks, a no-break space, a sign
  ",",
  "1,",
  ",5",
  "-1,5",
  "+1,5",
  "1 ,5",
  "1, 5",
  "\t1,5\n",
  " 1,5 ",
  "1,5e1",
  "1.5,5",
  "0b11",
  "0,0",
  ".5",
  "5.",
  "٣",
];
const STRINGS = ALL.filter((v): v is string => typeof v === "string");

/** Same result: NaN equals NaN, 0 and -0 differ, an object must be the same instance. */
const same = (a: unknown, b: unknown) => expect(Object.is(a, b)).toBe(true);
const label = (v: unknown) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));

describe("emptyToNull equals the copy it replaced", () => {
  it.each(ALL.map((v) => [label(v), v] as const))("input %s", (_l, v) => same(emptyToNull(v), legacyEmptyToNull(v)));
});

describe("decimal equals the inline expressions it replaced (text in, number out)", () => {
  // components/purchase-form.tsx (after its own empty check)
  const purchaseForm = (s: string) => Number(s.replace(",", "."));
  // server/catalog.ts num(), server/profiles.ts parseSettingsText()
  const catalogAndSettings = (v: string) => Number(v.replace(",", "."));
  // server/profiles.ts addSpec() for a text value, and the nozzle field (which stringified first)
  const addSpec = (value: unknown) => Number(String(value).replace(",", "."));
  // server/profiles.ts fieldSchema() number field, after its typeof string check
  const fieldNumber = (v: string) => Number(v.trim().replace(",", "."));

  it.each(STRINGS.map((v) => [label(v), v] as const))("text %s", (_l, s) => {
    same(decimal(s), purchaseForm(s));
    same(decimal(s), catalogAndSettings(s));
    same(decimal(s), addSpec(s));
    same(decimal(s), fieldNumber(s));
  });

  it("decimal(String(v)) equals the stringifying sites for every input, including null, undefined and objects", () => {
    for (const v of ALL) same(decimal(String(v)), addSpec(v));
  });
});

describe("optionalDecimal equals the preprocess callbacks it replaced (any input in, null / number / the value out)", () => {
  // server/equipment.ts and server/stock.ts, identical in both
  const equipmentAndStock = (v: unknown) =>
    legacyEmptyToNull(v) === null ? null : typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
  it.each(ALL.map((v) => [label(v), v] as const))("input %s", (_l, v) => same(optionalDecimal(v), equipmentAndStock(v)));
});

describe("the two sites that must NOT use optionalDecimal keep a different meaning, and the helpers agree with them", () => {
  // server/profiles.ts fieldSchema(): no empty rule, a text is always converted ("" is 0), other values pass untouched
  const profileField = (v: unknown) => (typeof v === "string" ? Number(v.trim().replace(",", ".")) : v);
  const profileFieldNew = (v: unknown) => (typeof v === "string" ? decimal(v) : v);
  // server/profiles.ts nozzleDiameterMm: empty is null, everything else is STRINGIFIED (a number 1.5 and the text "1.5" agree, an object is NaN)
  const nozzleOld = (v: unknown) => (legacyEmptyToNull(v) === null ? null : Number(String(v).replace(",", ".")));
  const nozzleNew = (v: unknown) => (emptyToNull(v) === null ? null : decimal(String(v)));

  it.each(ALL.map((v) => [label(v), v] as const))("input %s", (_l, v) => {
    same(profileFieldNew(v), profileField(v));
    same(nozzleNew(v), nozzleOld(v));
  });

  it("they really differ from optionalDecimal where the old code differed (so a blind merge would have changed behavior)", () => {
    // the profile field turns "" into 0, optionalDecimal turns it into null
    same(profileField(""), 0);
    same(optionalDecimal(""), null);
    // the nozzle field turns an object into NaN, optionalDecimal keeps the object for the schema to refuse
    same(nozzleOld(OBJECT), NaN);
    expect(optionalDecimal(OBJECT)).toBe(OBJECT);
    // and the nozzle turns a boolean into NaN while optionalDecimal keeps it
    same(nozzleOld(true), NaN);
    expect(optionalDecimal(true)).toBe(true);
  });
});
