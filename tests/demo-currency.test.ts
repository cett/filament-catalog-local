import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { loadDemo, removeDemo } from "@/server/demo";
import { setSystemCurrency } from "@/server/system-currency";

// The demo purchases follow the system currency (#58, slice 1b, second fix): each currency has its own amounts, and the EUR and
// USD values are the same purchases at the prices of that currency. Nothing is converted.

beforeEach(() => removeDemo());

// the unit price of the ASA item of the second demo purchase: the same product in each currency
const ASA_UNIT_PRICE = { HUF: 9990, EUR: 24.9, USD: 26.9 } as const;

describe("the demo purchases in each system currency", () => {
  for (const currency of ["HUF", "EUR", "USD"] as const) {
    it(`are all in ${currency}, with the amounts of ${currency}`, () => {
      setSystemCurrency(currency); // no purchase yet, so the switch is allowed
      expect(loadDemo()).not.toBeNull();

      const demo = getDb().select().from(schema.purchases).where(eq(schema.purchases.isDemo, true)).all();
      expect(demo).toHaveLength(3);
      expect(new Set(demo.map((p) => p.currency))).toEqual(new Set([currency]));

      const unitPrices = getDb()
        .select()
        .from(schema.purchaseItems)
        .all()
        .filter((i) => demo.some((p) => p.id === i.purchaseId))
        .map((i) => i.unitPrice);
      expect(unitPrices).toContain(ASA_UNIT_PRICE[currency]);
    });
  }
});
