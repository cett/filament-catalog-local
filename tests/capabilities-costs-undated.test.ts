import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { newProfile } from "./capabilities-helpers";

// costs_summary with a print whose date does not read: the row is not a month, it is in `undated`, and it is in the summary too.
// A database of its own. One 1000 g spool at 10 HUF per gram:
//   a print on 2020-03-10, 100 g; a print whose only event carries the date "not-a-date", 40 g (an imported row)

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

async function okOf(name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await execute(getCapability(name)!, input, ctx);
  if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}

beforeAll(() => {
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
    items: [{ profileId: newProfile(), variant: null, quantity: 1, unitPrice: 10000, shippingShare: 0, discountShare: 0 }],
  });
  const spoolId = bought.spoolIds[0];
  addSpoolEvent(spoolId, {
    remainingG: null,
    usedG: "100",
    isEstimate: false,
    dryTempC: null,
    dryHours: null,
    newStatus: null,
    note: "Dated part",
    type: "print_use",
    at: "2020-03-10",
  } as never);
  const printId = getDb()
    .insert(schema.prints)
    .values({ name: "Imported with a bad date", failed: false })
    .returning({ id: schema.prints.id })
    .get()!.id;
  getDb().insert(schema.spoolEvents).values({ spoolId, type: "print_use", at: "not-a-date", deltaG: -40, printId }).run();
});

describe("costs_summary: a date that is no month", () => {
  it("answers the row in `undated`, keeps it in the summary, and the months hold no junk key", async () => {
    const out = await okOf("costs_summary", { period: "all" });
    const months = out.months as { month: string; summary: { grams: number } }[];
    expect(months.every((m) => MONTH_KEY.test(m.month))).toBe(true);
    const undated = out.undated as { grams: number } | null;
    expect(undated?.grams).toBe(40);
    const summary = out.summary as { grams: number };
    expect(summary.grams).toBe(140);
    const monthGrams = months.reduce((a, m) => a + m.summary.grams, 0);
    expect(monthGrams + (undated?.grams ?? 0)).toBe(summary.grams);
  });
});
