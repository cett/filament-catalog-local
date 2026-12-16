import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { monthlySeries, summarise, usageRows } from "@/server/stats/usage";
import { profile } from "./helpers";

// The read model against a real database: the rows come from the stock writers, so the stored cost is the one a print
// really records. Every purchase here is 1000 g at 1000 Ft, so 100 g of use costs 100 Ft.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
  db().delete(schema.materialProfiles).run();
  db().delete(schema.auditEvents).run();
});

/** One purchase of one 1000 g spool at `unitPrice` (null = price unknown); returns the spool id. */
function bought(unitPrice: number | null, family = "PLA"): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `ST-${skuNo}`, materialFamily: family }));
  const r = createPurchase({
    purchasedAt: "2026-06-01",
    seller: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
  });
  return r.spoolIds[0];
}

/** One print_use of `usedG` grams on `at`, on a new print named `name`. */
function use(spoolId: number, at: string, usedG: number, name: string, printFailed = false): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: name, printFailed } as never);
}

describe("usageRows: the rows and their stored cost", () => {
  it("returns one row per print_use with the grams, the month and the stored cost", () => {
    const s = bought(1000);
    use(s, "2026-08-14", 100, "Bracket");
    const rows = usageRows({}, db());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      at: "2026-08-14",
      month: "2026-08",
      grams: 100,
      costAmount: 100,
      costCurrency: "HUF",
      materialFamily: "PLA",
      printFailed: false,
    });
  });

  it("keeps a row whose cost is unknown, with null cost and its grams", () => {
    const s = bought(null);
    use(s, "2026-08-14", 40, "Clip");
    const [r] = usageRows({}, db());
    expect(r.grams).toBe(40);
    expect(r.costAmount).toBeNull();
    expect(r.costCurrency).toBeNull();
  });

  it("does not recompute the cost from today's price: a later purchase edit leaves the recorded cost alone", () => {
    const s = bought(1000);
    use(s, "2026-08-14", 100, "Bracket");
    db().update(schema.purchaseItems).set({ unitPrice: 5000 }).run();
    const [r] = usageRows({}, db());
    expect(r.costAmount).toBe(100);
  });
});

describe("usageRows: the filter", () => {
  beforeEach(() => {
    const a = bought(1000, "PLA");
    const b = bought(1000, "PETG");
    use(a, "2026-07-31", 10, "Old");
    use(a, "2026-08-01", 20, "First of August");
    use(b, "2026-08-31", 30, "Last of August", true);
    use(b, "2026-09-01", 40, "September");
  });

  it("takes the first and last date inclusively, so the month boundary falls on the right side", () => {
    const aug = usageRows({ from: "2026-08-01", to: "2026-08-31" }, db());
    expect(aug.map((r) => r.grams).sort((x, y) => x - y)).toEqual([20, 30]);
  });

  it("filters by material family", () => {
    const petg = usageRows({ materialFamily: "PETG" }, db());
    expect(petg.map((r) => r.grams)).toEqual([30, 40]);
  });

  it("filters the outcome: failed prints only, or the others only", () => {
    expect(usageRows({ outcome: "failed" }, db()).map((r) => r.grams)).toEqual([30]);
    expect(
      usageRows({ outcome: "ok" }, db())
        .map((r) => r.grams)
        .sort((x, y) => x - y),
    ).toEqual([10, 20, 40]);
  });
});

describe("usageRows: an event stored with a time keeps its day", () => {
  it("falls on its day in the filter and reports the day, not the timestamp", () => {
    const s = bought(1000);
    use(s, "2026-12-15", 100, "Timed");
    db().update(schema.spoolEvents).set({ at: "2026-12-15T10:00:00Z" }).run();
    const inDay = usageRows({ from: "2026-12-15", to: "2026-12-15" }, db());
    expect(inDay).toHaveLength(1);
    expect(inDay[0]).toMatchObject({ at: "2026-12-15", month: "2026-12" });
    expect(usageRows({ to: "2026-12-14" }, db())).toHaveLength(0);
    expect(usageRows({ from: "2026-12-16" }, db())).toHaveLength(0);
  });
});

describe("usageRows: demo data", () => {
  it("leaves demo spools out once the database holds real use, and shows them alone when it does not", () => {
    const real = bought(1000, "PLA");
    const demo = bought(1000, "PLA");
    db().update(schema.spools).set({ isDemo: true }).where(eq(schema.spools.id, demo)).run();
    use(real, "2026-08-14", 100, "Real");
    use(demo, "2026-08-15", 999, "Demo");
    expect(usageRows({}, db()).map((r) => r.grams)).toEqual([100]);

    db().delete(schema.spoolEvents).run();
    use(demo, "2026-08-15", 999, "Demo");
    expect(usageRows({}, db()).map((r) => r.grams)).toEqual([999]);
  });
});

describe("the breakdowns agree with each other on a real database", () => {
  it("the monthly costs, the summary and the stored costs of the events all add up to the same amount", () => {
    const a = bought(1000);
    const b = bought(null);
    use(a, "2026-07-31", 100, "P1");
    use(a, "2026-08-01", 50, "P2");
    use(b, "2026-08-02", 70, "P3");
    use(a, "2026-09-05", 200, "P4", true);
    const rows = usageRows({}, db());
    const s = summarise(rows, "HUF");
    const series = monthlySeries(rows, "HUF");
    const stored = db()
      .select({ c: schema.spoolEvents.costAmount })
      .from(schema.spoolEvents)
      .all()
      .reduce((acc, r) => acc + (r.c ?? 0), 0);
    expect(s.costAmount).toBe(100 + 50 + 200);
    expect(series.map((p) => p.month)).toEqual(["2026-07", "2026-08", "2026-09"]);
    expect(series.reduce((acc, p) => acc + p.costAmount, 0)).toBe(s.costAmount);
    expect(stored).toBe(s.costAmount);
    expect(s.unknownRows).toBe(1);
    expect(s.unknownGrams).toBe(70);
    expect(s.failed.printCount).toBe(1);
  });
});
