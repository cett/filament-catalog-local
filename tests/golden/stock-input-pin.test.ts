// Third pin of src/server/stock.ts, added on the code BEFORE it is split. It closes the holes the mutants of the input helpers
// (optText, optNum, optDate) showed in the first two pins: surrounding blanks are trimmed (text and date), and the date length limit
// of 40 characters is exact (40 accepted, 41 refused, counted AFTER the trim). Direct cells on the public input schemas
// (purchaseInput, spoolInput); no database, no golden file.
// The limits of the spool and the spool event schemas (and the public names spoolEventInput and purchaseItemInput, which no other
// file imports) are pinned in the last describe: one step above each limit is refused, the limit is accepted.
// Equivalent mutant (named): dropping `.finite()` in optNum. zod 4 already refuses Infinity and NaN for `z.number()`, so no input
// shows a difference.
import { describe, expect, it } from "vitest";
import { purchaseInput, purchaseItemInput, spoolEventInput, spoolInput } from "@/server/stock";

const item = { profileId: 1, quantity: 1 };
const purchase = (over: Record<string, unknown>) => purchaseInput.safeParse({ items: [item], ...over });
/** 2026-01-02T03:04:05.000...Z cut to exactly `n` characters (the fraction digits stretch it; Date.parse accepts them). */
const isoOfLength = (n: number) => "2026-01-02T03:04:05." + "0".repeat(n - "2026-01-02T03:04:05.".length - 1) + "Z";

describe("stock input helpers: trim and the date length", () => {
  it("trims the surrounding blanks of an optional text", () => {
    const r = purchase({ seller: "  Shop  ", orderReference: "\tR-1\n", notes: "  n  " });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ seller: "Shop", orderReference: "R-1", notes: "n" });
    const s = spoolInput.safeParse({ location: "  Shelf  ", storageMethod: " box ", moistureState: " dry ", notes: " x " });
    expect(s.data).toMatchObject({ location: "Shelf", storageMethod: "box", moistureState: "dry", notes: "x" });
  });

  it("an optional text of only blanks becomes null", () => {
    expect(purchase({ seller: "   " }).data).toMatchObject({ seller: null });
  });

  it("trims the surrounding blanks of a date, and keeps the value otherwise", () => {
    const r = purchase({ purchasedAt: "  2026-01-02  ", receivedAt: " 2026-01-03T04:05:06Z " });
    expect(r.data).toMatchObject({ purchasedAt: "2026-01-02", receivedAt: "2026-01-03T04:05:06Z" });
    const s = spoolInput.safeParse({ receivedAt: "  2026-02-03 ", openedAt: " 2026-02-04 " });
    expect(s.data).toMatchObject({ receivedAt: "2026-02-03", openedAt: "2026-02-04" });
  });

  it("a date of exactly 40 characters is accepted and one of 41 is refused, counted after the trim", () => {
    const ok = isoOfLength(40);
    const long = isoOfLength(41);
    expect(ok).toHaveLength(40);
    expect(purchase({ purchasedAt: ok }).success).toBe(true);
    expect(purchase({ purchasedAt: `  ${ok}  ` }).data).toMatchObject({ purchasedAt: ok }); // 44 raw characters, 40 after the trim
    const bad = purchase({ purchasedAt: long });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map((i) => [i.code, i.path.join(".")])).toEqual([["too_big", "purchasedAt"]]);
    expect(spoolInput.safeParse({ receivedAt: long }).success).toBe(false);
    expect(spoolInput.safeParse({ openedAt: ok }).success).toBe(true);
  });
});

describe("stock input schemas: the limits of the spool and the spool event", () => {
  const accepts = (r: { success: boolean }) => r.success;
  it("the spool fields refuse one step above their limit and accept the limit itself", () => {
    const text = (n: number) => "x".repeat(n);
    for (const [field, limit] of [
      ["location", 200],
      ["storageMethod", 200],
      ["moistureState", 200],
      ["notes", 4000],
    ] as const) {
      expect(accepts(spoolInput.safeParse({ [field]: text(limit) }))).toBe(true);
      expect(accepts(spoolInput.safeParse({ [field]: text(limit + 1) }))).toBe(false);
    }
    expect(accepts(spoolInput.safeParse({ initialWeightG: 20000 }))).toBe(true);
    expect(accepts(spoolInput.safeParse({ initialWeightG: 20001 }))).toBe(false);
    expect(accepts(spoolInput.safeParse({ initialWeightG: 0 }))).toBe(true);
    expect(accepts(spoolInput.safeParse({ initialWeightG: -1 }))).toBe(false);
  });

  it("the spool event refuses one step above its limits and accepts the limit itself", () => {
    const ev = (over: Record<string, unknown>) => spoolEventInput.safeParse({ type: "note", at: "2026-01-02", ...over });
    expect(accepts(ev({ at: isoOfLength(40) }))).toBe(true);
    expect(accepts(ev({ at: isoOfLength(41) }))).toBe(false);
    expect(accepts(ev({ dryTempC: 200 }))).toBe(true);
    expect(accepts(ev({ dryTempC: 201 }))).toBe(false);
    expect(accepts(ev({ dryTempC: 20 }))).toBe(true);
    expect(accepts(ev({ dryTempC: 19 }))).toBe(false);
    expect(accepts(ev({ dryHours: 96 }))).toBe(true);
    expect(accepts(ev({ dryHours: 97 }))).toBe(false);
    expect(accepts(ev({ note: "x".repeat(2000) }))).toBe(true);
    expect(accepts(ev({ note: "x".repeat(2001) }))).toBe(false);
  });

  it("the purchase item input is part of the module and bounds the quantity", () => {
    expect(accepts(purchaseItemInput.safeParse({ profileId: 1, quantity: 200 }))).toBe(true);
    expect(accepts(purchaseItemInput.safeParse({ profileId: 1, quantity: 201 }))).toBe(false);
    expect(accepts(purchaseItemInput.safeParse({ profileId: 1, quantity: 0 }))).toBe(false);
  });
});

describe("stock input schemas: the limits of the purchase and its items", () => {
  const ok = (r: { success: boolean }) => r.success;
  const full = (over: Record<string, unknown>) => purchaseInput.safeParse({ items: [{ profileId: 1, quantity: 1 }], ...over });
  const withItem = (over: Record<string, unknown>) => purchaseInput.safeParse({ items: [{ profileId: 1, quantity: 1, ...over }] });

  it("the item fields accept their limit and refuse one step above it", () => {
    expect(ok(withItem({ variant: "x".repeat(200) }))).toBe(true);
    expect(ok(withItem({ variant: "x".repeat(201) }))).toBe(false);
    for (const field of ["unitPrice", "shippingShare", "discountShare"]) {
      expect(ok(withItem({ [field]: 1e9 }))).toBe(true);
      expect(ok(withItem({ [field]: 1e9 + 1 }))).toBe(false);
      expect(ok(withItem({ [field]: 0 }))).toBe(true);
      expect(ok(withItem({ [field]: -1 }))).toBe(false);
    }
    expect(ok(withItem({ quantity: "200" }))).toBe(true); // a form sends the number as text
    expect(ok(withItem({ quantity: 1.5 }))).toBe(false);
    expect(ok(withItem({ profileId: 0 }))).toBe(false);
    expect(ok(withItem({ profileId: 1.5 }))).toBe(false);
  });

  it("the purchase fields accept their limit and refuse one step above it", () => {
    for (const [field, limit] of [
      ["seller", 200],
      ["orderReference", 200],
      ["sourceReference", 500],
      ["notes", 4000],
      ["location", 200],
    ] as const) {
      expect(ok(full({ [field]: "x".repeat(limit) }))).toBe(true);
      expect(ok(full({ [field]: "x".repeat(limit + 1) }))).toBe(false);
    }
    for (const field of ["shippingTotal", "discountTotal", "orderTotal"]) {
      expect(ok(full({ [field]: 1e9 }))).toBe(true);
      expect(ok(full({ [field]: 1e9 + 1 }))).toBe(false);
    }
  });

  it("the currency is an upper-cased three-letter code, HUF by default; the source kind is one of three", () => {
    expect(full({}).data).toMatchObject({ currency: "HUF", sourceKind: "manual" });
    expect(full({ currency: "eur" }).data).toMatchObject({ currency: "EUR" });
    for (const bad of ["EU", "EURO", "E1R", "", "€"]) expect(ok(full({ currency: bad }))).toBe(false);
    for (const kind of ["manual", "purchase_email", "web"]) expect(full({ sourceKind: kind }).data).toMatchObject({ sourceKind: kind });
    expect(ok(full({ sourceKind: "other" }))).toBe(false);
  });

  it("a purchase needs between 1 and 100 items", () => {
    const items = (n: number) => Array.from({ length: n }, () => ({ profileId: 1, quantity: 1 }));
    expect(ok(purchaseInput.safeParse({ items: items(1) }))).toBe(true);
    expect(ok(purchaseInput.safeParse({ items: items(100) }))).toBe(true);
    expect(ok(purchaseInput.safeParse({ items: items(101) }))).toBe(false);
    const none = purchaseInput.safeParse({ items: [] });
    expect(none.success).toBe(false);
    expect(none.error?.issues.map((i) => i.path.join("."))).toEqual(["items"]);
  });
});
