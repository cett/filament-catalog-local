// Third pin of src/server/stock.ts, added on the code BEFORE it is split. It closes the holes the mutants of the input helpers
// (optText, optNum, optDate) showed in the first two pins: surrounding blanks are trimmed (text and date), and the date length limit
// of 40 characters is exact (40 accepted, 41 refused, counted AFTER the trim). Direct cells on the public input schemas
// (purchaseInput, spoolInput); no database, no golden file.
// Equivalent mutant (named): dropping `.finite()` in optNum. zod 4 already refuses Infinity and NaN for `z.number()`, so no input
// shows a difference.
import { describe, expect, it } from "vitest";
import { purchaseInput, spoolInput } from "@/server/stock";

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
