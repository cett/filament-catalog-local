import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { newProfile } from "./capabilities-helpers";

// The waste of costs_summary and the discarded spools of costs_stock, as the capabilities answer them. A database of its own.
// Two 1000 g spools at 10 HUF per gram:
//   spool A: print 1, 100 g in March, 20 g wasted; print 2, 50 g in April, failed (clog)
//   spool B: print 3, 30 g in April, failed (no reason); thrown away in May with 970 g left

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };

async function okOf(name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await execute(getCapability(name)!, input, ctx);
  if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}

const window = { from: "2020-03-01", to: "2020-04-30" };
const wasteOf = async (input: object = {}) => ((await okOf("costs_summary", { ...window, ...input })).summary as { waste: unknown }).waste;

beforeAll(async () => {
  setSetting("language", "en");
  const bought = createPurchase({
    purchasedAt: "2020-02-01",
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
    items: [{ profileId: newProfile(), variant: null, quantity: 2, unitPrice: 10000, shippingShare: 0, discountShare: 0 }],
  });
  const [a, b] = bought.spoolIds.map(
    (id) => getDb().select({ code: schema.spools.code }).from(schema.spools).where(eq(schema.spools.id, id)).get()!.code,
  );
  for (const p of [
    { name: "Bolt", at: "2020-03-10", failed: false, waste_g: 20, lines: [{ spool_code: a, used_g: 100 }] },
    { name: "Hinge", at: "2020-04-11", failed: true, fail_reason: "clog", lines: [{ spool_code: a, used_g: 50 }] },
    { name: "Clip", at: "2020-04-12", failed: true, lines: [{ spool_code: b, used_g: 30 }] },
  ]) {
    await okOf("print_add", p);
  }
  addSpoolEvent(bought.spoolIds[1], {
    type: "status",
    at: "2020-05-02",
    newStatus: "discarded",
    remainingG: null,
    usedG: null,
    isEstimate: false,
    dryTempC: null,
    dryHours: null,
    note: null,
  } as never);
});

describe("costs_summary: the waste", () => {
  it("is in the totals, and follows the window and the filters", async () => {
    expect(await wasteOf()).toEqual({ grams: 100, costAmount: 1000, costShare: 1000 / 1800, unknownPrintCount: 0 });
    expect(await wasteOf({ from: "2020-04-01" })).toEqual({ grams: 80, costAmount: 800, costShare: 1, unknownPrintCount: 0 });
    expect(await wasteOf({ outcome: "ok" })).toEqual({ grams: 20, costAmount: 200, costShare: 0.2, unknownPrintCount: 0 });
  });

  it("cuts the failed prints by reason and gives the successful ones their own line", async () => {
    const v = await okOf("costs_summary", window);
    expect(v.byReason).toEqual([
      { reason: "clog", printCount: 1, grams: 50, costAmount: 500, unknownPrintCount: 0 },
      { reason: null, printCount: 1, grams: 30, costAmount: 300, unknownPrintCount: 0 },
    ]);
    expect(v.successfulWaste).toEqual({ grams: 20, costAmount: 200, unknownPrintCount: 0 });
  });

  it("has no reason line when only the successful prints are asked for", async () => {
    expect((await okOf("costs_summary", { ...window, outcome: "ok" })).byReason).toEqual([]);
  });

  it("gives the reasons whole, whatever the paging of the lines", async () => {
    const v = await okOf("costs_summary", { ...window, limit: 1, offset: 5, maker_limit: 1, maker_offset: 5 });
    expect(v.byReason).toHaveLength(2);
  });
});

describe("costs_stock: the discarded spools", () => {
  it("gives the loss by the month of the discard, next to the total", async () => {
    const stock = ((await okOf("costs_stock")).stock as { stock: { discarded: unknown; discardedByMonth: unknown } }).stock;
    expect(stock.discarded).toEqual({ spools: 1, value: 9700, unknownSpools: 0 });
    expect(stock.discardedByMonth).toEqual([{ month: "2020-05", spools: 1, grams: 970, value: 9700, unknownSpools: 0 }]);
  });

  it("has no line for another material", async () => {
    const stock = ((await okOf("costs_stock", { material: "NONE" })).stock as { stock: { discardedByMonth: unknown } }).stock;
    expect(stock.discardedByMonth).toEqual([]);
  });
});
