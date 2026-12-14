import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import { setSystemCurrency } from "@/server/system-currency";
import { profile } from "./helpers";

// A purchase is written in the system currency only: the create and the update refuse another one (the import keeps it: import-json-currency.test.ts). Nothing
// is converted, and a refused purchase leaves no row behind.

let n = 0;
const profileId = () => createProfile(profile({ brand: `Cur${++n}`, manufacturer: `Cur${n}`, productName: `Cur ${n}`, sku: `CUR-${n}` }));

const input = (currency: string, pid: number) => ({
  purchasedAt: "2026-12-01",
  seller: "Shop A",
  orderReference: `CUR-ORDER-${++n}`,
  currency,
  shippingTotal: null,
  discountTotal: null,
  orderTotal: null,
  sourceKind: "manual" as const,
  sourceReference: null,
  notes: null,
  receivedAt: null,
  location: null,
  items: [{ profileId: pid, variant: "matte", quantity: 1, unitPrice: 10, shippingShare: null, discountShare: null }],
});

const purchaseCount = () => getDb().select().from(schema.purchases).all().length;

beforeEach(() => {
  getSqlite().prepare("delete from purchases").run();
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
});

describe("a purchase is written in the system currency only", () => {
  it("HUF, the default system currency, is written as HUF", () => {
    const pid = profileId();
    createPurchase(input("HUF", pid));
    expect(
      getDb()
        .select()
        .from(schema.purchases)
        .all()
        .map((p) => p.currency),
    ).toEqual(["HUF"]);
  });

  it("another currency is refused, and no purchase row is left behind", () => {
    const pid = profileId();
    expect(() => createPurchase(input("GBP", pid))).toThrow(AppError);
    expect(purchaseCount()).toBe(0);
  });

  it("with the stored currency EUR a HUF purchase is refused and an EUR one is written", () => {
    const pid = profileId();
    setSystemCurrency("EUR"); // no purchase yet, so the switch is allowed
    expect(() => createPurchase(input("HUF", pid))).toThrow(AppError);
    createPurchase(input("EUR", pid));
    expect(
      getDb()
        .select()
        .from(schema.purchases)
        .all()
        .map((p) => p.currency),
    ).toEqual(["EUR"]);
  });
});
