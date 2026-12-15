import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase, planSpoolEventChange, applySpoolEventChange, type SpoolEventChange } from "@/server/stock";
import { mergePrints } from "@/server/stock/spools";
import { printCost } from "@/server/prints";
import { profile } from "./helpers";

// The stored print cost follows the event changes the way the rules say (issue #39, slice 1): a gram edit scales the frozen amount,
// a type change to and from print_use takes or drops the cost, a merge sums, a delete subtracts, and two currencies make it unknown.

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

/** A spool bought at `unitPrice` in `currency`, 1000 g. */
function boughtIn(currency: string, unitPrice: number): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `EV-${skuNo}` }));
  return createPurchase({
    purchasedAt: "2026-08-01",
    seller: null,
    orderReference: null,
    currency,
    shippingTotal: null,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
  }).spoolIds[0];
}

/** A print_use on the spool; `printId` joins an existing print (the multi-spool case). Returns the print id. */
function use(spoolId: number, name: string, usedG: number, printId: number | null = null): number {
  addSpoolEvent(
    spoolId,
    { ...noEv, type: "print_use", at: "2026-08-01", usedG: String(usedG), note: name, printFailed: false } as never,
    db(),
    printId,
  );
  return (
    db()
      .select({ printId: schema.spoolEvents.printId })
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, spoolId))
      .all()
      .at(-1)?.printId ?? 0
  );
}

function eventOf(spoolId: number) {
  return db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).get()!;
}

function run(spoolId: number, change: SpoolEventChange) {
  applySpoolEventChange(spoolId, change, planSpoolEventChange(spoolId, change).fingerprint);
}

const evIn = (over: Record<string, unknown>) => ({
  type: "print_use",
  at: "2026-08-01",
  remainingG: "",
  usedG: "",
  isEstimate: false,
  dryTempC: "",
  dryHours: "",
  newStatus: "",
  note: "",
  ...over,
});

describe("the stored print cost through event changes", () => {
  it("a gram edit scales the frozen amount by the new grams over the old ones", () => {
    const s = boughtIn("HUF", 6000);
    use(s, "grams", 100);
    const id = eventOf(s).id;
    expect(eventOf(s).costAmount).toBeCloseTo(600, 6);
    // the price moves before the edit: a proportional edit keeps the frozen Ft/g, a re-price at today's price would not
    db().update(schema.purchaseItems).set({ unitPrice: 9000 }).run();

    run(s, { kind: "edit", eventId: id, input: evIn({ usedG: "50", note: "grams" }) as never });
    expect(eventOf(s).costAmount).toBeCloseTo(300, 6);
    expect(eventOf(s).costCurrency).toBe("HUF");
  });

  it("a print_use turned into a note loses its cost; turned back, it takes the price in force", () => {
    const s = boughtIn("HUF", 6000);
    use(s, "flip", 100);
    const id = eventOf(s).id;

    run(s, { kind: "edit", eventId: id, input: evIn({ type: "note", usedG: "", note: "not a print" }) as never });
    expect(eventOf(s)).toMatchObject({ costAmount: null, costCurrency: null });

    run(s, { kind: "edit", eventId: id, input: evIn({ usedG: "100", note: "flip" }) as never });
    expect(eventOf(s).costAmount).toBeCloseTo(600, 6);
    expect(eventOf(s).costCurrency).toBe("HUF");
  });

  it("a merge sums the stored costs of the two prints", () => {
    const a = boughtIn("HUF", 6000);
    const b = boughtIn("HUF", 2000);
    const first = use(a, "first", 100);
    const second = use(b, "second", 50);
    expect(printCost(first)?.amount).toBeCloseTo(600, 6);
    expect(printCost(second)?.amount).toBeCloseTo(100, 6);

    mergePrints(db(), first, [second]);
    expect(printCost(first)?.amount).toBeCloseTo(700, 6);
  });

  it("deleting one spool's event subtracts its stored cost from the print", () => {
    const a = boughtIn("HUF", 6000);
    const b = boughtIn("HUF", 2000);
    const p = use(a, "shared", 100);
    use(b, "shared", 50, p);
    expect(printCost(p)?.amount).toBeCloseTo(700, 6);

    const bEvent = eventOf(b).id;
    run(b, { kind: "delete", eventId: bEvent });
    expect(printCost(p)?.amount).toBeCloseTo(600, 6);
  });

  it("two currencies make a print unknown, with no partial sum", () => {
    // the system currency refuses a second currency at purchase time: the mixed state is made directly, as an old database may hold it
    const a = boughtIn("HUF", 6000);
    const b = boughtIn("HUF", 20);
    const newest = db().select({ id: schema.purchases.id }).from(schema.purchases).all().at(-1)!.id;
    db().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.id, newest)).run();
    const p = use(a, "mixed", 100);
    use(b, "mixed", 50, p);
    expect(printCost(p)).toBeNull();
  });
});
