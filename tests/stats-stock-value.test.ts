import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import {
  REPLACEMENT_PURCHASES,
  loadStockRows,
  priceByProfile,
  pricePerG,
  replacementPrices,
  stockValue,
  unassignedUse,
  type StockRow,
} from "@/server/stats/stock-value";
import { profile } from "./helpers";

// The stock side of the cost statistics. The pure functions are pinned with hand-computed fixtures (the arithmetic is written
// next to each expected number); the reader with real purchases and events in the test database. No real names anywhere.

const HUF = "HUF";
let spoolNo = 0;

/** One sealed 1000 g spool bought for 6000 (6 per gram) on 2026-12-01, unless the test says otherwise. */
const spool = (over: Partial<StockRow> = {}): StockRow => {
  spoolNo += 1;
  return {
    spoolId: spoolNo,
    profileId: 1,
    materialFamily: "PLA",
    profileLabel: "Brand PLA Black",
    status: "sealed",
    discardedAt: null,
    isDemo: false,
    initialWeightG: 1000,
    stockG: 1000,
    stockBasis: "nominal",
    remainingG: null,
    remainingOrigin: null,
    usedG: 0,
    purchaseId: 1,
    purchasedAt: "2026-12-01",
    currency: HUF,
    price: 6000,
    ...over,
  };
};

describe("pricePerG", () => {
  it("is the price over the initial weight; unknown when either is unknown or the weight is not positive", () => {
    expect(pricePerG({ price: 6000, initialWeightG: 1000 })).toBe(6);
    expect(pricePerG({ price: null, initialWeightG: 1000 })).toBeNull();
    expect(pricePerG({ price: 6000, initialWeightG: null })).toBeNull();
    expect(pricePerG({ price: 6000, initialWeightG: 0 })).toBeNull();
    expect(pricePerG({ price: 0, initialWeightG: 1000 })).toBe(0);
  });
});

describe("stockValue: what the shelf is worth", () => {
  it("a sealed spool is worth what it cost, an open one what is left of it", () => {
    // sealed 1000 g at 6/g = 6000; open, 400 g weighed, at 6/g = 2400
    const r = stockValue(
      [spool(), spool({ status: "open", stockG: 400, stockBasis: "measured", remainingG: 400, remainingOrigin: "measured" })],
      HUF,
    );
    expect(r.activeSpools).toBe(2);
    expect(r.value).toBeCloseTo(8400, 9);
    expect(r.valuedSpools).toBe(2);
    expect(r.estimatedValue).toBe(0);
    expect(r.byMaterial).toHaveLength(1);
    expect(r.byMaterial[0]).toMatchObject({ materialFamily: "PLA", spools: 2, grams: 1400, valuedGrams: 1400 });
    expect(r.byMaterial[0]?.value).toBeCloseTo(8400, 9);
  });

  it("each material counts the spools its value rests on: unknown grams, no price and another currency are not among them", () => {
    const r = stockValue(
      [
        spool(),
        spool({ price: null }),
        spool({ stockG: null, stockBasis: "unknown" }),
        spool({ currency: "EUR" }),
        // a priced spool that is empty on the scale is a KNOWN zero: it is counted, its value is 0
        spool({ status: "open", stockG: 0, stockBasis: "measured", remainingG: 0, remainingOrigin: "measured" }),
        spool({ materialFamily: "PETG", profileId: 2, price: null }),
      ],
      HUF,
    );
    const pla = r.byMaterial.find((m) => m.materialFamily === "PLA");
    const petg = r.byMaterial.find((m) => m.materialFamily === "PETG");
    expect(pla?.spools).toBe(5);
    expect(pla?.valuedSpools).toBe(2);
    expect(pla?.value).toBeCloseTo(6000, 9);
    // a material with no priced spool has none: its value is unknown, not zero
    expect(petg?.valuedSpools).toBe(0);
    expect(r.valuedSpools).toBe(2);
  });

  it("the part that rests on an estimated remainder is named", () => {
    // an open spool, 500 g estimated, bought at 8/g: 4000, all of it an estimate
    const r = stockValue([spool(), spool({ status: "open", stockG: 500, stockBasis: "estimate", price: 8000 })], HUF);
    expect(r.value).toBeCloseTo(6000 + 4000, 9);
    expect(r.estimatedValue).toBeCloseTo(4000, 9);
    expect(r.estimatedSpools).toBe(1);
    expect(r.byMaterial[0]?.estimatedValue).toBeCloseTo(4000, 9);
  });

  it("an unknown stock is counted and left out, never valued as zero or as the full spool", () => {
    const r = stockValue([spool(), spool({ status: "open", stockG: null, stockBasis: "unknown" })], HUF);
    expect(r.unknownStockSpools).toBe(1);
    expect(r.value).toBeCloseTo(6000, 9);
    // the unknown one is not "valued at zero": it is not among the valued spools, and not among those with an unknown price
    expect(r.valuedSpools).toBe(1);
    expect(r.unknownPriceSpools).toBe(0);
    expect(r.activeSpools).toBe(2);
    expect(r.byMaterial[0]?.spools).toBe(2);
    expect(r.byMaterial[0]?.grams).toBe(1000);
  });

  it("an unknown price is counted with its grams and left out of the value", () => {
    const r = stockValue([spool(), spool({ price: null, stockG: 700, status: "open", stockBasis: "measured" })], HUF);
    expect(r.unknownPriceSpools).toBe(1);
    expect(r.unknownPriceGrams).toBe(700);
    expect(r.value).toBeCloseTo(6000, 9);
    // a spool with no initial weight has no price per gram either
    const noWeight = stockValue([spool({ initialWeightG: null })], HUF);
    expect(noWeight.unknownPriceSpools).toBe(1);
    expect(noWeight.value).toBe(0);
  });

  it("a spool bought in another currency is counted, not converted and not added", () => {
    const r = stockValue([spool(), spool({ currency: "EUR", price: 20 })], HUF);
    expect(r.otherCurrencySpools).toBe(1);
    expect(r.value).toBeCloseTo(6000, 9);
    const eur = stockValue([spool(), spool({ currency: "EUR", price: 20 })], "EUR");
    expect(eur.value).toBeCloseTo(20, 9);
    expect(eur.otherCurrencySpools).toBe(1);
  });

  it("a discarded spool is a loss on its own line and not stock; an empty one is neither", () => {
    // discarded: 300 g left at 6/g = 1800
    const r = stockValue(
      [
        spool(),
        spool({ status: "discarded", remainingG: 300, stockG: 0 }),
        spool({ status: "discarded", remainingG: null, stockG: 0 }),
        spool({ status: "empty", remainingG: 0, stockG: 0 }),
      ],
      HUF,
    );
    expect(r.activeSpools).toBe(1);
    expect(r.value).toBeCloseTo(6000, 9);
    expect(r.discarded.spools).toBe(2);
    expect(r.discarded.value).toBeCloseTo(1800, 9);
    expect(r.discarded.unknownSpools).toBe(1);
  });

  it("a discarded spool in another currency is not valued", () => {
    const r = stockValue([spool({ status: "discarded", remainingG: 300, currency: "EUR", price: 20 })], HUF);
    expect(r.discarded.value).toBe(0);
    expect(r.discarded.unknownSpools).toBe(1);
  });

  it("demo spools are left out and counted when a real spool exists; shown when there is only demo", () => {
    const real = spool();
    const demo = spool({ isDemo: true, price: 9999 });
    const mixed = stockValue([real, demo], HUF);
    expect(mixed.excludedDemoSpools).toBe(1);
    expect(mixed.activeSpools).toBe(1);
    expect(mixed.value).toBeCloseTo(6000, 9);
    const only = stockValue([demo], HUF);
    expect(only.excludedDemoSpools).toBe(0);
    expect(only.activeSpools).toBe(1);
  });

  it("the materials are listed in name order, each with its own value", () => {
    const r = stockValue(
      [spool({ materialFamily: "PETG", price: 8000 }), spool({ materialFamily: "ABS" }), spool({ materialFamily: "PLA" })],
      HUF,
    );
    expect(r.byMaterial.map((m) => m.materialFamily)).toEqual(["ABS", "PETG", "PLA"]);
    expect(r.byMaterial.find((m) => m.materialFamily === "PETG")?.value).toBeCloseTo(8000, 9);
  });

  it("an empty list is an empty answer", () => {
    const r = stockValue([], HUF);
    expect(r.activeSpools).toBe(0);
    expect(r.value).toBe(0);
    expect(r.byMaterial).toEqual([]);
  });
});

describe("unassignedUse: the use no print explains", () => {
  it("is initial weight - print grams - weighed remainder, and its value at the spool's price per gram", () => {
    // 1000 - 700 - 250 = 50 g, at 6/g = 300
    const r = unassignedUse([spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured", status: "open" })], HUF);
    expect(r.spoolsChecked).toBe(1);
    expect(r.lostGrams).toBeCloseTo(50, 9);
    expect(r.lostValue).toBeCloseTo(300, 9);
    expect(r.lostValuedSpools).toBe(1);
    expect(r.spools[0]?.grams).toBeCloseTo(50, 9);
    expect(r.negative).toEqual([]);
  });

  it("an estimated remainder, an unknown remainder and an unknown initial weight are skipped and counted", () => {
    const r = unassignedUse(
      [
        spool({ usedG: 300, remainingG: 700, remainingOrigin: "estimate" }),
        spool({ usedG: 300, remainingG: null, remainingOrigin: null }),
        spool({ initialWeightG: null, usedG: 300, remainingG: 100, remainingOrigin: "measured" }),
        spool({ initialWeightG: 0, usedG: 0, remainingG: 0, remainingOrigin: "measured" }),
      ],
      HUF,
    );
    expect(r.spoolsChecked).toBe(0);
    expect(r.spoolsSkipped).toBe(4);
    expect(r.lostGrams).toBe(0);
  });

  it("a negative result is listed and never netted against the positive ones", () => {
    // +50 g and -100 g: the lost grams stay 50, the negative one is a finding of its own
    const r = unassignedUse(
      [
        spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured" }),
        spool({ usedG: 900, remainingG: 200, remainingOrigin: "measured" }),
      ],
      HUF,
    );
    expect(r.lostGrams).toBeCloseTo(50, 9);
    expect(r.negative).toHaveLength(1);
    expect(r.negative[0]?.grams).toBeCloseTo(-100, 9);
    expect(r.spoolsChecked).toBe(2);
  });

  it("a spool that adds up exactly, or only to rounding noise, is checked and not a finding", () => {
    const r = unassignedUse(
      [
        spool({ usedG: 750, remainingG: 250, remainingOrigin: "measured" }),
        // 1 - 0.7 - 0.3 is 5.55e-17 in binary floats, not 0: a difference of that size is noise, not a lost gram
        spool({ initialWeightG: 1, usedG: 0.7, remainingG: 0.3, remainingOrigin: "measured" }),
      ],
      HUF,
    );
    expect(r.spoolsChecked).toBe(2);
    expect(r.spools).toEqual([]);
    expect(r.negative).toEqual([]);
  });

  it("without a known price (or in another currency) the grams count and the value stays unknown", () => {
    const r = unassignedUse(
      [
        spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured", price: null }),
        spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured", currency: "EUR", price: 20 }),
      ],
      HUF,
    );
    expect(r.lostGrams).toBeCloseTo(100, 9);
    expect(r.lostValue).toBe(0);
    expect(r.lostValuedSpools).toBe(0);
    expect(r.spools.every((s) => s.value === null)).toBe(true);
  });

  it("lists the biggest loss first", () => {
    const r = unassignedUse(
      [
        spool({ usedG: 900, remainingG: 90, remainingOrigin: "measured" }),
        spool({ usedG: 500, remainingG: 300, remainingOrigin: "measured" }),
        spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured" }),
      ],
      HUF,
    );
    expect(r.spools.map((s) => Math.round(s.grams))).toEqual([200, 50, 10]);
  });

  it("leaves demo spools out and counts them when a real spool exists", () => {
    const r = unassignedUse(
      [
        spool({ usedG: 700, remainingG: 250, remainingOrigin: "measured" }),
        spool({ isDemo: true, usedG: 0, remainingG: 100, remainingOrigin: "measured" }),
      ],
      HUF,
    );
    expect(r.excludedDemoSpools).toBe(1);
    expect(r.spoolsChecked).toBe(1);
  });
});

describe("priceByProfile: the purchase price per gram of a profile", () => {
  const p = (purchasedAt: string | null, price: number | null, weight: number, over: Partial<StockRow> = {}) =>
    spool({ purchasedAt, price, initialWeightG: weight, stockG: weight, ...over });

  it("gives the smallest, the latest and the weighted average, which is not the mean of the prices per gram", () => {
    // 6000/1000 = 6 (October), 4000/500 = 8 (November), 9000/1000 = 9 (December)
    // weighted: (6000 + 4000 + 9000) / (1000 + 500 + 1000) = 7.6; the mean of 6, 8, 9 would be 7.667
    const r = priceByProfile(
      [
        p("2026-10-01", 6000, 1000, { purchaseId: 1 }),
        p("2026-11-01", 4000, 500, { purchaseId: 2 }),
        p("2026-12-01", 9000, 1000, { purchaseId: 3 }),
      ],
      HUF,
    );
    expect(r.profiles).toHaveLength(1);
    const row = r.profiles[0]!;
    expect(row.min).toBe(6);
    expect(row.max).toBe(9);
    expect(row.latest).toBe(9);
    expect(row.average).toBeCloseTo(7.6, 9);
    expect(row.pricedSpools).toBe(3);
    expect(row.spools).toBe(3);
  });

  it("the latest is by the purchase date, not the order the spools came in", () => {
    const r = priceByProfile([p("2026-12-01", 9000, 1000, { purchaseId: 3 }), p("2026-10-01", 6000, 1000, { purchaseId: 1 })], HUF);
    expect(r.profiles[0]?.latest).toBe(9);
  });

  it("on one date the later purchase is the latest; an undated purchase is the oldest", () => {
    const same = priceByProfile([p("2026-12-01", 6000, 1000, { purchaseId: 1 }), p("2026-12-01", 7000, 1000, { purchaseId: 2 })], HUF);
    expect(same.profiles[0]?.latest).toBe(7);
    const undated = priceByProfile([p(null, 9000, 1000, { purchaseId: 9 }), p("2026-01-01", 5000, 1000, { purchaseId: 1 })], HUF);
    expect(undated.profiles[0]?.latest).toBe(5);
  });

  it("an unpriced spool is in the count but not in the figures; a profile with none priced has no row", () => {
    const r = priceByProfile(
      [p("2026-12-01", 6000, 1000), p("2026-12-02", null, 1000), p("2026-12-02", 5000, 1000, { profileId: 2 })],
      HUF,
    );
    expect(r.profiles.find((x) => x.profileId === 1)).toMatchObject({ pricedSpools: 1, spools: 2, average: 6 });
    const none = priceByProfile([p("2026-12-01", null, 1000)], HUF);
    expect(none.profiles).toEqual([]);
  });

  it("another currency is counted and kept out of every figure", () => {
    const r = priceByProfile([p("2026-12-01", 6000, 1000), p("2026-12-02", 20, 1000, { currency: "EUR" })], HUF);
    expect(r.otherCurrencySpools).toBe(1);
    expect(r.profiles[0]).toMatchObject({ min: 6, max: 6, average: 6, pricedSpools: 1 });
  });

  it("each profile has its own row, in label order", () => {
    const r = priceByProfile(
      [
        p("2026-12-01", 6000, 1000, { profileId: 2, profileLabel: "Zed PLA" }),
        p("2026-12-01", 5000, 1000, { profileId: 1, profileLabel: "Alpha PLA" }),
      ],
      HUF,
    );
    expect(r.profiles.map((x) => x.profileLabel)).toEqual(["Alpha PLA", "Zed PLA"]);
  });
});

describe("replacementPrices: what a replacement costs now", () => {
  const p = (purchaseId: number, purchasedAt: string | null, price: number | null, over: Partial<StockRow> = {}) =>
    spool({ purchaseId, purchasedAt, price, ...over });

  it("is the weighted price per gram of the last three purchases, not of everything on the shelf", () => {
    expect(REPLACEMENT_PURCHASES).toBe(3);
    // purchases: 5000 (Sep, out), 6000 (Oct), 7000 (Nov), and December with two spools at 8000 each
    // the last three: 6000 + 7000 + 16000 = 29000 over 1000 + 1000 + 2000 = 4000 g -> 7.25
    const r = replacementPrices(
      [p(1, "2026-09-01", 5000), p(2, "2026-10-01", 6000), p(3, "2026-11-01", 7000), p(4, "2026-12-01", 8000), p(4, "2026-12-01", 8000)],
      HUF,
    );
    const pla = r.get("PLA")!;
    expect(pla.perG).toBeCloseTo(7.25, 9);
    expect(pla.purchases).toBe(3);
    expect(pla.spools).toBe(4);
  });

  it("a purchase with no known price is skipped and the one before it is used instead", () => {
    const r = replacementPrices([p(1, "2026-10-01", 6000), p(2, "2026-11-01", 7000), p(3, "2026-12-01", null)], HUF);
    expect(r.get("PLA")).toMatchObject({ perG: 6.5, purchases: 2, spools: 2 });
  });

  it("with fewer than three purchases it uses what there is", () => {
    const r = replacementPrices([p(1, "2026-12-01", 6000)], HUF);
    expect(r.get("PLA")).toMatchObject({ perG: 6, purchases: 1 });
  });

  it("an undated purchase is the oldest, so a dated one always beats it", () => {
    const r = replacementPrices([p(1, null, 1000), p(2, "2026-01-01", 5000), p(3, "2026-02-01", 6000), p(4, "2026-03-01", 7000)], HUF);
    // the last three are the dated ones: (5000 + 6000 + 7000) / 3000 = 6
    expect(r.get("PLA")?.perG).toBeCloseTo(6, 9);
  });

  it("each material has its own price; another currency and spools bought outside the system are left out", () => {
    const r = replacementPrices(
      [
        p(1, "2026-12-01", 6000),
        p(2, "2026-12-01", 8000, { materialFamily: "PETG" }),
        p(3, "2026-12-02", 20, { currency: "EUR", materialFamily: "PETG" }),
        p(4, "2026-12-03", 5000, { materialFamily: "ASA", purchaseId: null }),
      ],
      HUF,
    );
    expect(r.get("PLA")?.perG).toBe(6);
    expect(r.get("PETG")?.perG).toBe(8);
    expect(r.has("ASA")).toBe(false);
  });

  it("demo spools do not set a price when real ones exist", () => {
    const r = replacementPrices([p(1, "2026-12-01", 6000), p(2, "2026-12-02", 1, { isDemo: true })], HUF);
    expect(r.get("PLA")?.perG).toBe(6);
  });
});

describe("loadStockRows: the model over real purchases and events", () => {
  const db = () => getDb();
  const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
  let sku = 0;

  const buy = (unitPrice: number | null, quantity = 1, over: Record<string, unknown> = {}, family = "PLA") => {
    sku += 1;
    const profileId = createProfile(profile({ sku: `SV-${sku}`, materialFamily: family }));
    return createPurchase({
      purchasedAt: "2026-12-01",
      seller: null,
      orderReference: null,
      currency: HUF,
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId, variant: null, quantity, unitPrice, shippingShare: null, discountShare: null }],
      ...over,
    } as never);
  };
  const use = (spoolId: number, at: string, usedG: number) =>
    addSpoolEvent(spoolId, { ...noEv, type: "print_use", at, usedG: String(usedG), note: "Part", printFailed: false } as never);
  const weigh = (spoolId: number, at: string, remainingG: number) =>
    addSpoolEvent(spoolId, { ...noEv, type: "measure", at, remainingG: String(remainingG) } as never);

  beforeEach(() => {
    db().delete(schema.spoolEvents).run();
    db().delete(schema.spools).run();
    db().delete(schema.prints).run();
    db().delete(schema.purchaseItems).run();
    db().delete(schema.purchases).run();
  });

  it("the price of a spool carries its share of the shipping, by the app-wide rule", () => {
    // 2 spools at 6000, shipping 1000 for the order: 6500 each
    const r = buy(6000, 2, { shippingTotal: 1000 });
    const rows = loadStockRows(db());
    expect(rows).toHaveLength(2);
    expect(rows.every((x) => x.price === 6500 && x.currency === HUF && x.purchasedAt === "2026-12-01")).toBe(true);
    expect(rows.map((x) => x.spoolId).sort()).toEqual([...r.spoolIds].sort());
    const v = stockValue(rows, HUF);
    expect(v.value).toBeCloseTo(13000, 6);
  });

  it("a sealed spool is on the shelf at its nominal weight, an open one by what was weighed", () => {
    const r = buy(6000, 2);
    const [a, b] = r.spoolIds as [number, number];
    use(a, "2026-12-05", 300);
    weigh(a, "2026-12-06", 650);
    const rows = loadStockRows(db());
    const ra = rows.find((x) => x.spoolId === a)!;
    const rb = rows.find((x) => x.spoolId === b)!;
    expect(rb).toMatchObject({ status: "sealed", stockG: 1000, stockBasis: "nominal" });
    expect(ra).toMatchObject({ stockG: 650, stockBasis: "measured", usedG: 300, remainingOrigin: "measured" });
    // 650 g at 6/g + 1000 g at 6/g
    expect(stockValue(rows, HUF).value).toBeCloseTo(3900 + 6000, 6);
  });

  it("the use no print explains comes out of the events: 1000 - 300 - 650 = 50 g", () => {
    const r = buy(6000);
    const a = r.spoolIds[0] as number;
    use(a, "2026-12-05", 300);
    weigh(a, "2026-12-06", 650);
    const u = unassignedUse(loadStockRows(db()), HUF);
    expect(u.spoolsChecked).toBe(1);
    expect(u.lostGrams).toBeCloseTo(50, 6);
    expect(u.lostValue).toBeCloseTo(300, 6);
  });

  it("an edited purchase shows at once: the value is live, nothing is stored", () => {
    buy(6000);
    expect(stockValue(loadStockRows(db()), HUF).value).toBeCloseTo(6000, 6);
    db().update(schema.purchaseItems).set({ unitPrice: 7000 }).run();
    expect(stockValue(loadStockRows(db()), HUF).value).toBeCloseTo(7000, 6);
  });

  it("a spool with no purchase has no price, and a demo spool is left out beside real ones", () => {
    buy(6000);
    const profileId = createProfile(profile({ sku: "SV-ORPHAN" }));
    db().insert(schema.spools).values({ code: "ORPHAN-1", profileId, status: "sealed", initialWeightG: 1000, isDemo: false }).run();
    const rows = loadStockRows(db());
    const orphan = rows.find((x) => x.profileId === profileId)!;
    expect(orphan.price).toBeNull();
    expect(orphan.purchaseId).toBeNull();
    expect(stockValue(rows, HUF).unknownPriceSpools).toBe(1);
    db().update(schema.spools).set({ isDemo: true }).run();
    // every spool is demo now: shown, since there is nothing else
    expect(stockValue(loadStockRows(db()), HUF).excludedDemoSpools).toBe(0);
  });

  it("the replacement price reads the latest purchases of the material from the database", () => {
    buy(5000, 1, { purchasedAt: "2026-09-01" });
    buy(6000, 1, { purchasedAt: "2026-10-01" });
    buy(7000, 1, { purchasedAt: "2026-11-01" });
    buy(8000, 1, { purchasedAt: "2026-12-01" });
    const r = replacementPrices(loadStockRows(db()), HUF);
    // the last three: (6000 + 7000 + 8000) / 3000 = 7
    expect(r.get("PLA")?.perG).toBeCloseTo(7, 9);
  });

  it("an empty database gives empty answers", () => {
    const rows = loadStockRows(db());
    expect(rows).toEqual([]);
    expect(stockValue(rows, HUF).activeSpools).toBe(0);
    expect(priceByProfile(rows, HUF).profiles).toEqual([]);
    expect(replacementPrices(rows, HUF).size).toBe(0);
  });
});
