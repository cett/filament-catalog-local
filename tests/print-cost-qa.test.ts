import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb, schema } from "@/db/client";
import { PRINT_COST_BACKFILL_KEY } from "@/db/print-cost-backfill";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, applySpoolEventChange, createPurchase, planSpoolEventChange, type SpoolEventChange } from "@/server/stock";
import { eventCost } from "@/server/stock/cost";
import { fillUnknownCosts } from "@/server/stock/fill-costs";
import { printCost } from "@/server/prints";
import { profile } from "./helpers";

// The gaps a review of the stored print cost found (issue #39, the mutant list of the PR 87 QA). Each has its own test, and its
// mutant is red: a zero initial weight is unknown, the fill touches only print_use events, a backfill at the opening of a file
// database fills the rows, a zero-gram legacy event does not divide by zero, and the two cost writers set only the cost columns.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
});

function bought(unitPrice: number | null): { spoolId: number; purchaseId: number } {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `QA-${skuNo}` }));
  const r = createPurchase({
    purchasedAt: "2026-08-01",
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
  return { spoolId: r.spoolIds[0], purchaseId: r.purchaseId };
}

function print(spoolId: number, name: string, usedG: number): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never);
}

const eventOf = (spoolId: number, type: string) =>
  db()
    .select()
    .from(schema.spoolEvents)
    .where(eq(schema.spoolEvents.spoolId, spoolId))
    .all()
    .find((e) => e.type === type)!;

describe("the stored print cost: the review's gaps", () => {
  it("a zero initial weight makes the cost unknown, not infinite", () => {
    const { spoolId } = bought(6000);
    db().update(schema.spools).set({ initialWeightG: 0 }).where(eq(schema.spools.id, spoolId)).run();
    expect(eventCost(db(), spoolId, 50)).toBeNull();
  });

  it("the fill touches only print_use events: a measure event with no cost stays without one", () => {
    const { spoolId, purchaseId } = bought(null);
    print(spoolId, "unpriced", 50);
    addSpoolEvent(spoolId, {
      ...noEv,
      type: "measure",
      at: "2026-08-02",
      remainingG: "400",
      usedG: null,
      isEstimate: false,
    } as never);
    // the price arrives: the purchase line gets it, then the fill runs as the purchase edit runs it
    db().update(schema.purchaseItems).set({ unitPrice: 6000 }).where(eq(schema.purchaseItems.purchaseId, purchaseId)).run();
    fillUnknownCosts(db(), [spoolId]);
    expect(eventOf(spoolId, "print_use").costAmount).toBeCloseTo(300, 6);
    expect(eventOf(spoolId, "measure").costAmount).toBeNull();
    expect(eventOf(spoolId, "measure").costCurrency).toBeNull();
  });

  it("a legacy event with zero grams takes a gram edit without dividing by zero", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "zero", 100);
    // a legacy row: zero grams with a known cost, which only an older writer could have stored
    db()
      .update(schema.spoolEvents)
      .set({ deltaG: 0, costAmount: 5, costCurrency: "HUF" })
      .where(eq(schema.spoolEvents.spoolId, spoolId))
      .run();
    const id = eventOf(spoolId, "print_use").id;
    const change: SpoolEventChange = {
      kind: "edit",
      eventId: id,
      input: {
        type: "print_use",
        at: "2026-08-01",
        remainingG: "",
        usedG: "50",
        isEstimate: false,
        dryTempC: "",
        dryHours: "",
        newStatus: "",
        note: "zero",
      } as never,
    };
    applySpoolEventChange(spoolId, change, planSpoolEventChange(spoolId, change).fingerprint);
    const amount = eventOf(spoolId, "print_use").costAmount;
    expect(Number.isFinite(amount)).toBe(true);
    // zero old grams: the price in force now, 6000 for 1000 g, 50 g
    expect(amount).toBeCloseTo(300, 6);
  });

  it("the writers set only the cost columns of a print_use event", () => {
    const here = path.resolve(__dirname, "..", "src");
    for (const rel of ["db/print-cost-backfill.ts", "server/stock/fill-costs.ts", "server/stock/print-recalc.ts"]) {
      const src = fs.readFileSync(path.join(here, rel), "utf8");
      const sets = [...src.matchAll(/\.set\(\{([^}]*)\}\)/g)].map((m) => m[1]);
      const keys = sets.flatMap((body) => [...body.matchAll(/(\w+)\s*:/g)].map((m) => m[1]));
      for (const key of keys) expect(["costAmount", "costCurrency"]).toContain(key);
    }
  });
});

describe("the backfill at the opening of a file database", () => {
  const original = process.env.DATABASE_URL;
  let dir = "";

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "print-cost-qa-"));
    process.env.DATABASE_URL = `file:${path.join(dir, "legacy.db")}`;
    closeDb();
  });

  afterEach(() => {
    closeDb();
    process.env.DATABASE_URL = original;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("opening a legacy file fills the print_use cost that is missing", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "legacy file", 100);
    // a database from before the stored cost: the cost is cleared, the backfill record is removed
    db().update(schema.spoolEvents).set({ costAmount: null, costCurrency: null }).run();
    db().delete(schema.settings).where(eq(schema.settings.key, PRINT_COST_BACKFILL_KEY)).run();
    closeDb();

    // the next open runs the backfill
    const id = db().select({ id: schema.prints.id }).from(schema.prints).get()!.id;
    expect(printCost(id)?.amount).toBeCloseTo(600, 6);
    expect(eventOf(spoolId, "print_use").costAmount).toBeCloseTo(600, 6);
  });
});
