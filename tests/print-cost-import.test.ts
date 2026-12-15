import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { listPrints, printCost } from "@/server/prints";
import { profile } from "./helpers";

// A JSON restore into an empty database: the imported prints take the price in force at the import, the same way a print recorded
// before its price was known does (fillUnknownCosts runs after the spools and their events are written). The export has no cost keys
// yet, so every imported print_use starts with an unknown cost and is filled here.

const db = () => getDb();

const emptyDb = () => {
  const sqlite = getSqlite();
  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite.exec(
      [
        "spool_events",
        "spools",
        "purchase_items",
        "purchases",
        "technical_specs",
        "sources",
        "field_provenance",
        "notes",
        "print_profiles",
        "prints",
        "documents",
        "imports",
        "audit_events",
        "material_profiles",
      ]
        .map((t) => `DELETE FROM ${t};`)
        .join(" "),
    );
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
};

beforeEach(() => {
  emptyDb();
});

describe("a restored print takes the price in force at the import", () => {
  it("the printed cost after a restore equals the cost before it", () => {
    const profileId = createProfile(profile({ sku: "IMPORT-COST-1" }));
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
      items: [{ profileId, variant: null, quantity: 1, unitPrice: 6000, shippingShare: 0, discountShare: 0 }],
    });
    addSpoolEvent(r.spoolIds[0], {
      type: "print_use",
      at: "2026-08-01",
      usedG: "50",
      note: "restored",
      printFailed: false,
      remainingG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    } as never);
    const before = listPrints(db()).find((p) => p.name === "restored")?.cost;
    expect(before?.amount).toBeCloseTo(300, 6);

    const doc = JSON.parse(JSON.stringify(exportJson()));
    emptyDb();
    importJsonExport(doc);

    const after = listPrints(db()).find((p) => p.name === "restored")?.cost;
    expect(after).toEqual(before);
    const id = listPrints(db()).find((p) => p.name === "restored")?.id ?? 0;
    expect(printCost(id)?.amount).toBeCloseTo(300, 6);
    expect(
      db()
        .select()
        .from(schema.spoolEvents)
        .all()
        .every((e) => e.type !== "print_use" || e.costAmount !== null),
    ).toBe(true);
  });
});
