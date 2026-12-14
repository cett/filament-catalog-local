import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { exportJson, importJsonExport, importSummary } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { getSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { resolveSystemCurrency, setSystemCurrency } from "@/server/system-currency";
import { profile } from "./helpers";

// The JSON import is also the restore of a backup, so the currency of a purchase never makes it drop the purchase or its spools,
// and nothing is converted:
//  - into a database without purchases whose system currency was never chosen, a file whose purchases are all in one supported
//    currency sets the system currency to it;
//  - otherwise a purchase in another currency is written as it is and counted in the report and the status line.

let n = 0;
const order = (pid: number) => ({
  purchasedAt: "2026-12-01",
  seller: "Shop",
  orderReference: `IMPCUR-${++n}`,
  currency: "HUF",
  shippingTotal: null,
  discountTotal: null,
  orderTotal: null,
  sourceKind: "manual" as const,
  sourceReference: null,
  notes: null,
  receivedAt: null,
  location: null,
  items: [{ profileId: pid, variant: null, quantity: 1, unitPrice: 10, shippingShare: null, discountShare: null }],
});

type Doc = { purchases: { currency: string }[] };

/** A backup with one purchase (and its spool) per currency given, then an empty stock: the profiles stay, they match exactly. */
function backupWith(currencies: string[]): Doc {
  for (let i = 0; i < currencies.length; i++) {
    const pid = createProfile(profile({ brand: `ImpCur${++n}`, manufacturer: `ImpCur${n}`, productName: `P ${n}`, sku: `IC-${n}` }));
    createPurchase(order(pid));
  }
  const doc = JSON.parse(JSON.stringify(exportJson())) as Doc;
  currencies.forEach((c, i) => (doc.purchases[i].currency = c));
  wipeStock();
  return doc;
}

function wipeStock(): void {
  for (const table of ["spool_events", "spools", "purchase_items", "purchases"]) getSqlite().prepare(`delete from ${table}`).run();
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
}

const purchases = () =>
  getDb()
    .select()
    .from(schema.purchases)
    .all()
    .map((p) => p.currency)
    .sort();
const spoolCount = () => getDb().select().from(schema.spools).all().length;

beforeEach(() => {
  wipeStock();
  getSqlite().prepare("delete from material_profiles").run();
});

describe("JSON import: the currency of the purchases", () => {
  it("an EUR backup restored into an empty database sets the system currency to EUR and keeps every purchase and spool", () => {
    const doc = backupWith(["EUR", "EUR"]);
    const r = importJsonExport(doc);
    expect(getSetting(SYSTEM_CURRENCY_KEY)).toBe("EUR");
    expect(resolveSystemCurrency().currency).toBe("EUR");
    expect(purchases()).toEqual(["EUR", "EUR"]);
    expect(spoolCount()).toBe(2);
    expect(r.purchases).toBe(2);
    expect(r.errors).toEqual([]);
    expect(r.otherCurrency).toBeUndefined();
  });

  it("a backup in the default currency stores nothing: the system currency stays a default", () => {
    const doc = backupWith(["HUF"]);
    importJsonExport(doc);
    expect(getSetting(SYSTEM_CURRENCY_KEY)).toBeNull();
    expect(purchases()).toEqual(["HUF"]);
  });

  it("an EUR purchase imported next to stored HUF ones is written as it is, with its spool, and counted", () => {
    const doc = backupWith(["EUR"]);
    const pid = createProfile(profile({ brand: "ImpCurHome", manufacturer: "ImpCurHome", productName: "Home", sku: "IC-HOME" }));
    createPurchase(order(pid)); // the system currency is HUF now (taken from the purchases)
    const r = importJsonExport(doc);
    expect(purchases()).toEqual(["EUR", "HUF"]);
    expect(spoolCount()).toBe(2);
    expect(r.errors).toEqual([]);
    expect(r.otherCurrency).toEqual({ count: 1, system: "HUF" });
    const line = importSummary({ ...r, spools: r.spools, purchases: r.purchases }, tFor("hu"));
    expect(line).toContain("1 vásárlás más pénznemben van");
    expect(line).toContain("HUF");
  });

  it("a mixed HUF and EUR backup into an empty database keeps both; nothing is chosen for the owner", () => {
    const doc = backupWith(["HUF", "EUR"]);
    const r = importJsonExport(doc);
    expect(getSetting(SYSTEM_CURRENCY_KEY)).toBeNull();
    expect(purchases()).toEqual(["EUR", "HUF"]);
    expect(spoolCount()).toBe(2);
    expect(r.otherCurrency).toEqual({ count: 1, system: "HUF" });
  });

  it("a stored system currency is never changed by an import", () => {
    const doc = backupWith(["EUR"]);
    setSystemCurrency("USD");
    const r = importJsonExport(doc);
    expect(getSetting(SYSTEM_CURRENCY_KEY)).toBe("USD");
    expect(purchases()).toEqual(["EUR"]);
    expect(r.otherCurrency).toEqual({ count: 1, system: "USD" });
  });

  it("a currency the app does not offer (GBP) is not adopted, but the purchase and its spool are kept", () => {
    const doc = backupWith(["GBP"]);
    const r = importJsonExport(doc);
    expect(getSetting(SYSTEM_CURRENCY_KEY)).toBeNull();
    expect(purchases()).toEqual(["GBP"]);
    expect(spoolCount()).toBe(1);
    expect(r.otherCurrency).toEqual({ count: 1, system: "HUF" });
  });

  it("the same file imported twice does not double the purchases of another currency", () => {
    const doc = backupWith(["EUR"]);
    const pid = createProfile(profile({ brand: "ImpCurTwice", manufacturer: "ImpCurTwice", productName: "T", sku: "IC-TWICE" }));
    createPurchase(order(pid));
    importJsonExport(doc);
    const second = importJsonExport(doc);
    expect(purchases()).toEqual(["EUR", "HUF"]);
    expect(second.purchases).toBe(0);
    expect(second.otherCurrency).toBeUndefined();
  });
});
