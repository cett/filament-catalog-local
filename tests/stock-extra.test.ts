import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, createPurchase, listPurchases, updateSpool } from "@/server/stock";
import { profile } from "./helpers";

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

describe("updateSpool: the spool's own fields", () => {
  it("refuses a spool that does not exist", () => {
    expect(() => updateSpool(987654, { ...noSpool, status: "sealed" })).toThrow(AppError);
  });

  it("gives the origin 'estimate' to a remaining weight that has none, and clears the origin when there is no weight", () => {
    const pid = createProfile(profile());
    const s = addSpool(pid, { ...noSpool, remainingG: null });
    updateSpool(s.id, { ...noSpool, remainingG: 700, remainingOrigin: null });
    const row = getDb()
      .select()
      .from(schema.spools)
      .all()
      .find((x) => x.id === s.id)!;
    expect(row.remainingOrigin).toBe("estimate");
    updateSpool(s.id, { ...noSpool, remainingG: null });
    const cleared = getDb()
      .select()
      .from(schema.spools)
      .all()
      .find((x) => x.id === s.id)!;
    expect(cleared.remainingOrigin).toBeNull();
  });

  it("dates the opening on the day a sealed spool is first marked open", () => {
    const pid = createProfile(profile());
    const s = addSpool(pid, { ...noSpool });
    updateSpool(s.id, { ...noSpool, status: "open" });
    const row = getDb()
      .select()
      .from(schema.spools)
      .all()
      .find((x) => x.id === s.id)!;
    expect(row.openedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("addSpoolEvent: the fields each event kind needs", () => {
  it("refuses a print use without the grams used, and a status change without the new status", () => {
    const pid = createProfile(profile());
    const s = addSpool(pid, { ...noSpool });
    expect(() => addSpoolEvent(s.id, { ...noEv, type: "print_use", at: "2026-10-01" })).toThrow();
    expect(() => addSpoolEvent(s.id, { ...noEv, type: "status", at: "2026-10-01" })).toThrow();
  });
});

describe("listPurchases: the newest purchases with their items", () => {
  it("lists a purchase with its items, and the limit keeps the newest", () => {
    const pid = createProfile(profile());
    createPurchase({
      purchasedAt: "2026-09-01",
      seller: "Shop",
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
      items: [{ profileId: pid, variant: null, quantity: 1, unitPrice: 5000, shippingShare: null, discountShare: null }],
    });
    const all = listPurchases(100);
    const mine = all.find((p) => p.seller === "Shop");
    expect(mine?.items).toHaveLength(1);
    expect(listPurchases(1)).toHaveLength(1);
  });
});
