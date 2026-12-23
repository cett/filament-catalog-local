import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { listPrints, printLabels } from "@/server/prints";
import { profile } from "./helpers";

// The print list's cost=unknown filter, which the cost statistics link to, and the labels the statistics page names prints by.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  db().delete(schema.purchaseItems).run();
  db().delete(schema.purchases).run();
  db().delete(schema.auditEvents).run();
});

/** One spool bought at `unitPrice` (null = price unknown). */
function bought(unitPrice: number | null): number {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `CL-${skuNo}` }));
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

function use(spoolId: number, at: string, usedG: number, name: string): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: name, printFailed: false } as never);
}

describe("the print list: cost=unknown", () => {
  it("lists only the prints whose cost is unknown, and every print when the filter is off", () => {
    const known = bought(1000);
    const unknown = bought(null);
    use(known, "2026-08-01", 100, "Costed");
    use(unknown, "2026-08-02", 40, "Uncosted");
    expect(listPrints(db(), { costUnknown: true }).map((r) => r.label)).toEqual(["Uncosted"]);
    expect(
      listPrints(db())
        .map((r) => r.label)
        .sort(),
    ).toEqual(["Costed", "Uncosted"]);
  });
});

describe("printLabels", () => {
  it("names a print as the list does, and leaves out the ids that do not exist", () => {
    const s = bought(1000);
    use(s, "2026-08-01", 10, "Named print");
    const named = listPrints(db())[0];
    const labels = printLabels([named.id, 999999], db());
    expect(labels.get(named.id)).toEqual({ label: "Named print", unnamed: false });
    expect(labels.has(999999)).toBe(false);
  });

  it("returns an empty map for no ids", () => {
    expect(printLabels([], db()).size).toBe(0);
  });
});
