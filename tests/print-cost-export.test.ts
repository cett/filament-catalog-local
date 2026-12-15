import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { listPrints, printCost } from "@/server/prints";
import { profile } from "./helpers";

// The stored print cost crosses the backup (issue #39, slice 2). The export writes the cost of each print_use event exactly as it is
// stored; the import keeps a file's cost and does not fill it from the price at the restore. The key test: a print recorded at one
// price, the purchase then re-priced, the backup restored into an empty database: the print keeps the recorded cost, not the cost at
// the restore price.

const db = () => getDb();
const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

let skuNo = 0;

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

/** One purchase of one line at `unitPrice`, 1000 g; returns the spool id and the purchase id. */
function bought(unitPrice: number | null): { spoolId: number; purchaseId: number } {
  skuNo += 1;
  const profileId = createProfile(profile({ sku: `EXP-${skuNo}` }));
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

/** The export as the file holds it, read back through JSON. */
const exported = () => JSON.parse(JSON.stringify(exportJson()));

/** The spools of the export, with their events. */
type ExportEvent = Record<string, unknown> & { type: string };
const eventsOf = (doc: ReturnType<typeof exported>): ExportEvent[] => doc.spools.flatMap((s: { events: ExportEvent[] }) => s.events);

/** The stored amount of the print with this name: null when the print exists and its cost is unknown. */
function costOfPrint(name: string): number | null {
  const p = listPrints(db()).find((row) => row.name === name);
  if (!p) throw new Error(`no print named ${name}`);
  return p.cost?.amount ?? null;
}

/** Re-prices the purchase line of a purchase, the way an edit of its price does (the stored cost must not move with it). */
function reprice(purchaseId: number, unitPrice: number): void {
  db().update(schema.purchaseItems).set({ unitPrice }).where(eq(schema.purchaseItems.purchaseId, purchaseId)).run();
}

describe("the stored print cost through the JSON backup", () => {
  it("a print keeps its recorded cost after a re-price and a restore, and does not take the restore-time price", () => {
    const { spoolId, purchaseId } = bought(6000);
    print(spoolId, "frozen", 100);
    expect(costOfPrint("frozen")).toBeCloseTo(600, 6);

    reprice(purchaseId, 9000);
    const doc = exported();
    emptyDb();
    importJsonExport(doc);

    // 600 is the recorded cost; a fill at the restore price (9000) would have given 900
    expect(costOfPrint("frozen")).toBeCloseTo(600, 6);
  });

  it("the export carries the cost of each print_use event, exact as stored, and no cost key on the other types", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "exact", 100);
    addSpoolEvent(spoolId, {
      ...noEv,
      type: "measure",
      at: "2026-08-02",
      remainingG: "500",
      usedG: null,
      isEstimate: false,
    } as never);
    const doc = exported();
    const events = eventsOf(doc);
    const printed = events.find((e) => e.type === "print_use")!;
    const measured = events.find((e) => e.type === "measure")!;
    expect(printed.cost_amount).toBe(600);
    expect(printed.cost_currency).toBe("HUF");
    expect("cost_amount" in measured).toBe(false);
    expect("cost_currency" in measured).toBe(false);
  });

  it("an unknown cost exports as null and null, and comes back unknown", () => {
    const { spoolId } = bought(null);
    print(spoolId, "unpriced", 50);
    const doc = exported();
    const printed = eventsOf(doc).find((e) => e.type === "print_use")!;
    expect(printed.cost_amount).toBeNull();
    expect(printed.cost_currency).toBeNull();

    emptyDb();
    importJsonExport(doc);
    expect(costOfPrint("unpriced")).toBeNull();
  });

  it("an older export with no cost keys restores the cost from the imported purchase price", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "legacy", 100);
    const doc = exported();
    for (const e of eventsOf(doc)) {
      delete e.cost_amount;
      delete e.cost_currency;
    }

    emptyDb();
    importJsonExport(doc);
    expect(costOfPrint("legacy")).toBeCloseTo(600, 6);
  });

  it("a second import into the same database adds nothing and does not change a stored cost", () => {
    const { spoolId, purchaseId } = bought(6000);
    print(spoolId, "again", 100);
    const doc = exported();
    emptyDb();
    importJsonExport(doc);
    const first = costOfPrint("again");
    reprice(purchaseId, 9000);

    importJsonExport(doc);
    expect(costOfPrint("again")).toBe(first);
    expect(listPrints(db()).filter((p) => p.name === "again")).toHaveLength(1);
  });

  it("an invalid cost key refuses the file: a negative amount, a missing currency, a currency without an amount", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "bad", 100);
    const good = exported();
    const cases: Array<Partial<ExportEvent>> = [
      { cost_amount: -1, cost_currency: "HUF" },
      { cost_amount: 600, cost_currency: null },
      { cost_amount: null, cost_currency: "HUF" },
      { cost_amount: Number.NaN as never, cost_currency: "HUF" },
    ];
    for (const patch of cases) {
      const doc = JSON.parse(JSON.stringify(good));
      const printed = eventsOf(doc).find((e) => e.type === "print_use")!;
      Object.assign(printed, patch);
      emptyDb();
      const r = importJsonExport(doc);
      expect(r.created).toBe(0);
      expect(listPrints(db())).toHaveLength(0);
    }
  });

  it("printCost reads the stored value of an imported print without recomputing it", () => {
    const { spoolId, purchaseId } = bought(6000);
    print(spoolId, "stored", 100);
    const doc = exported();
    reprice(purchaseId, 1);
    emptyDb();
    importJsonExport(doc);
    const id = listPrints(db()).find((p) => p.name === "stored")?.id ?? 0;
    expect(printCost(id)?.amount).toBeCloseTo(600, 6);
  });

  it("a print of a purchase in a currency that is not the system one keeps its cost and currency through the backup", () => {
    // a purchase in GBP while the system currency is HUF: the purchase import writes such a purchase as it is, the cost follows it
    const { spoolId, purchaseId } = bought(6000);
    db().update(schema.purchases).set({ currency: "GBP" }).where(eq(schema.purchases.id, purchaseId)).run();
    print(spoolId, "gbp", 100);
    expect(costOfPrint("gbp")).toBeCloseTo(600, 6);

    const doc = exported();
    const printed = eventsOf(doc).find((e) => e.type === "print_use")!;
    expect(printed.cost_amount).toBe(600);
    expect(printed.cost_currency).toBe("GBP");

    emptyDb();
    const report = importJsonExport(doc);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    expect(costOfPrint("gbp")).toBeCloseTo(600, 6);
    const stored = db()
      .select()
      .from(schema.spoolEvents)
      .all()
      .find((e) => e.type === "print_use")!;
    expect(stored.costAmount).toBeCloseTo(600, 6);
    expect(stored.costCurrency).toBe("GBP");
  });

  it("a print of a purchase with an empty currency code restores without an error and keeps its cost", () => {
    // a hand-edited file or a purchase whose currency was saved empty: the import takes the empty code as it is (no refusal)
    const { spoolId, purchaseId } = bought(6000);
    db().update(schema.purchases).set({ currency: "" }).where(eq(schema.purchases.id, purchaseId)).run();
    print(spoolId, "empty currency", 100);
    expect(costOfPrint("empty currency")).toBeCloseTo(600, 6);

    const doc = exported();
    emptyDb();
    const report = importJsonExport(doc);
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(1);
    expect(costOfPrint("empty currency")).toBeCloseTo(600, 6);
  });

  it("a cost key on a non-print event of an import file is ignored: that event's cost stays empty", () => {
    const { spoolId } = bought(6000);
    print(spoolId, "print next to a measure", 100);
    addSpoolEvent(spoolId, { ...noEv, type: "measure", at: "2026-08-02", remainingG: "500", usedG: null, isEstimate: false } as never);
    const doc = exported();
    const measured = eventsOf(doc).find((e) => e.type === "measure")!;
    measured.cost_amount = 5;
    measured.cost_currency = "HUF";

    emptyDb();
    const report = importJsonExport(doc);
    expect(report.errors).toEqual([]);
    const stored = db()
      .select()
      .from(schema.spoolEvents)
      .all()
      .find((e) => e.type === "measure")!;
    expect(stored.costAmount).toBeNull();
    expect(stored.costCurrency).toBeNull();
    expect(costOfPrint("print next to a measure")).toBeCloseTo(600, 6);
  });
});
