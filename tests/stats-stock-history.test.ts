import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { buildStockHistory } from "@/server/costs/stock-view";
import { createProfile } from "@/server/profiles";
import { HISTORY_MONTHS, historyByYear, loadHistorySpools, stockHistory, type HistorySpool } from "@/server/stats/stock-history";
import { loadStockRows, stockValue } from "@/server/stats/stock-value";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { patchSpool, type SpoolPatch } from "@/server/stock/spools";
import type { EventFacts } from "@/server/stock/spool-state";
import { profile } from "./helpers";

// The history of the stock value, on plain rows: each rule of the count back pinned by a figure. A fixture spool is bought for
// 6000 and weighs 1000 g, so a gram is worth 6 and the values read as grams times six.

const NOW = "2026-12";
let no = 0;

const spool = (over: Partial<HistorySpool> = {}): HistorySpool => {
  no += 1;
  return {
    spoolId: no,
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
    purchasedAt: "2026-09-10",
    currency: "HUF",
    price: 6000,
    receivedAt: null,
    events: [],
    ...over,
  };
};

let eventNo = 0;
const event = (type: EventFacts["type"], at: string, over: Partial<EventFacts> = {}): EventFacts => {
  eventNo += 1;
  return {
    id: eventNo,
    type,
    at,
    remainingG: null,
    usedG: null,
    isEstimate: false,
    newStatus: null,
    dryTempC: null,
    dryHours: null,
    ...over,
  };
};
const print = (at: string, usedG: number) => event("print_use", at, { usedG, isEstimate: true });
const measure = (at: string, remainingG: number) => event("measure", at, { remainingG });
const status = (at: string, newStatus: EventFacts["newStatus"]) => event("status", at, { newStatus });

/** A spool that was printed from: open, with the estimate that is left. */
const printed = (remainingG: number, events: EventFacts[], over: Partial<HistorySpool> = {}) =>
  spool({ status: "open", stockG: remainingG, remainingG, remainingOrigin: "estimate", stockBasis: "estimate", events, ...over });

const run = (rows: HistorySpool[]) => stockHistory(rows, "HUF", NOW);
const values = (rows: HistorySpool[]) => run(rows).history.map((m) => [m.month, m.value]);
const excludedCounts = (rows: HistorySpool[]) =>
  Object.fromEntries(Object.entries(run(rows).historyExcluded).map(([k, v]) => [k, v.spools]));
const NONE = { noPrice: 0, otherCurrency: 0, noDate: 0, unexplained: 0 };

describe("where a spool starts", () => {
  it("at its purchase month, and every month to the running one is there", () => {
    expect(values([spool()])).toEqual([
      ["2026-09", 6000],
      ["2026-10", 6000],
      ["2026-11", 6000],
      ["2026-12", 6000],
    ]);
  });

  it("at the receipt date when there is no purchase date, or the text is no date", () => {
    for (const purchasedAt of [null, "last spring", "2026-13-01"]) {
      expect(values([spool({ purchasedAt, receivedAt: "2026-11-02" })])[0]).toEqual(["2026-11", 6000]);
    }
    // the purchase date wins over the receipt date
    expect(values([spool({ purchasedAt: "2026-10-30", receivedAt: "2026-11-02" })])[0]).toEqual(["2026-10", 6000]);
  });

  it("at the first event when that is before the purchase", () => {
    const rows = [printed(900, [print("2026-07-05", 100)])];
    expect(values(rows)[0]).toEqual(["2026-07", 5400]);
    expect(values(rows)).toHaveLength(6);
  });

  it("nowhere without a purchase and a receipt date, even with events: counted with its current value", () => {
    const rows = [printed(900, [print("2026-10-05", 100)], { purchasedAt: null, receivedAt: "soon" })];
    expect(run(rows)).toMatchObject({ history: [], historyExcluded: { noDate: { spools: 1, value: 5400, grams: 900 } } });
    expect(excludedCounts(rows)).toEqual({ ...NONE, noDate: 1 });
  });

  it("a date ahead of today starts in the running month", () => {
    expect(values([spool({ purchasedAt: "2027-03-01" })])).toEqual([["2026-12", 6000]]);
  });

  it("another spool is not there before its own start", () => {
    expect(values([spool({ purchasedAt: "2026-11-01" }), spool({ purchasedAt: "2026-12-01" })])).toEqual([
      ["2026-11", 6000],
      ["2026-12", 12000],
    ]);
  });
});

describe("the month ends", () => {
  it("two prints split the months: each month holds what was left at its end", () => {
    const rows = [printed(600, [print("2026-10-31", 100), print("2026-11-01", 300)])];
    expect(values(rows)).toEqual([
      ["2026-09", 6000],
      ["2026-10", 5400],
      ["2026-11", 3600],
      ["2026-12", 3600],
    ]);
  });

  it("a back-dated measurement counts in its own month, whatever order it was recorded in", () => {
    const rows = [printed(400, [print("2026-11-20", 100), measure("2026-10-20", 500)])];
    expect(values(rows).slice(1)).toEqual([
      ["2026-10", 3000],
      ["2026-11", 2400],
      ["2026-12", 2400],
    ]);
  });

  it("a discard takes the spool off from its month on, and a reopened one comes back", () => {
    const gone = spool({
      status: "discarded",
      stockG: 0,
      stockBasis: "measured",
      events: [status("2026-10-04", "discarded")],
    });
    expect(values([gone]).map((m) => m[1])).toEqual([6000, 0, 0, 0]);
    const back = spool({ events: [status("2026-10-04", "discarded"), status("2026-11-04", "sealed")] });
    expect(values([back]).map((m) => m[1])).toEqual([6000, 0, 6000, 6000]);
  });

  it("an emptied spool is off the shelf from that month on", () => {
    const empty = spool({
      status: "empty",
      stockG: 0,
      remainingG: 0,
      remainingOrigin: "measured",
      stockBasis: "measured",
      events: [status("2026-11-04", "empty")],
    });
    expect(values([empty]).map((m) => m[1])).toEqual([6000, 6000, 0, 0]);
  });

  it("an event dated ahead, or with a date that is no date, counts in the running month only", () => {
    for (const at of ["2027-05-01", "not-a-date", "2026-02-30"]) {
      const rows = [printed(900, [print(at, 100)])];
      expect(
        values(rows).map((m) => m[1]),
        at,
      ).toEqual([6000, 6000, 6000, 5400]);
      expect(excludedCounts(rows), at).toEqual(NONE);
    }
  });

  it("a refused date that sorts between two real ones does not move the events after it", () => {
    // 2026-09-31 sorts as 1 October and counts in the running month; the print of November stays in November
    const rows = [printed(700, [print("2026-09-31", 100), print("2026-11-10", 200)])];
    expect(values(rows).map((m) => m[1])).toEqual([6000, 6000, 4800, 4200]);
    expect(excludedCounts(rows)).toEqual(NONE);
  });
});

describe("a spool the events do not explain", () => {
  it("a changed remaining, a status set by hand or grams with no event leave it out of the whole history", () => {
    const rows = [
      printed(800, [print("2026-10-01", 100)]),
      spool({ status: "discarded", stockG: 0, stockBasis: "measured" }),
      spool({ status: "open", stockG: 500, remainingG: 500, remainingOrigin: "measured", stockBasis: "measured" }),
    ];
    expect(run(rows)).toMatchObject({ history: [], historyExcluded: { unexplained: { spools: 3, value: 7800, grams: 1300 } } });
    expect(excludedCounts(rows)).toEqual({ ...NONE, unexplained: 3 });
  });

  it("a changed initial weight after a print breaks the agreement", () => {
    // the print left 900 g of 1000; the weight was then corrected to 750, so the replay gives 650
    const rows = [printed(900, [print("2026-10-01", 100)], { initialWeightG: 750 })];
    expect(excludedCounts(rows)).toEqual({ ...NONE, unexplained: 1 });
  });

  it("an opening date or a moisture text set by hand moves no value: the spool is counted", () => {
    // the history reads neither: the replay of a dried spool agrees on what is on the shelf
    const rows = [spool({ events: [event("dry", "2026-10-01", { dryTempC: 50, dryHours: 4 })] })];
    expect(excludedCounts(rows)).toEqual(NONE);
    expect(run(rows).history).toHaveLength(4);
  });

  it("rounding noise of the grams is no difference", () => {
    const rows = [printed(1000 - 0.1 - 0.2 + 1e-9, [print("2026-10-01", 0.1), print("2026-10-02", 0.2)])];
    expect(excludedCounts(rows)).toEqual(NONE);
  });
});

describe("unknown is not zero", () => {
  const unknown = (over: Partial<HistorySpool> = {}) =>
    spool({ status: "open", stockG: null, stockBasis: "unknown", events: [status("2026-11-02", "open")], ...over });

  it("a month with spools on the shelf and none of known grams has no value", () => {
    expect(run([unknown({ purchasedAt: "2026-11-01" })]).history).toEqual([
      { month: "2026-11", value: null, grams: null, valuedSpools: 0, unknownSpools: 1 },
      { month: "2026-12", value: null, grams: null, valuedSpools: 0, unknownSpools: 1 },
    ]);
  });

  it("a month with one known spool has its value and grams, and counts the unknown one", () => {
    expect(run([unknown(), spool()]).history.at(-1)).toEqual({
      month: "2026-12",
      value: 6000,
      grams: 1000,
      valuedSpools: 1,
      unknownSpools: 1,
    });
  });

  it("an empty shelf is 0, and the months between two purchases are filled", () => {
    const old = spool({
      purchasedAt: "2026-07-01",
      status: "discarded",
      stockG: 0,
      stockBasis: "measured",
      events: [status("2026-08-01", "discarded")],
    });
    expect(values([old, spool({ purchasedAt: "2026-11-01" })])).toEqual([
      ["2026-07", 6000],
      ["2026-08", 0],
      ["2026-09", 0],
      ["2026-10", 0],
      ["2026-11", 6000],
      ["2026-12", 6000],
    ]);
    // an empty shelf is a known zero in grams too
    expect(run([old, spool({ purchasedAt: "2026-11-01" })]).history.map((m) => m.grams)).toEqual([1000, 0, 0, 0, 1000, 1000]);
  });
});

describe("the grams of the spools that have no value", () => {
  const december = { purchasedAt: "2026-12-01" };

  it("a spool with no price or in another currency is in the grams, not in the value", () => {
    const rows = [spool(december), spool({ ...december, price: null }), spool({ ...december, currency: "EUR" })];
    expect(run(rows).history).toEqual([{ month: "2026-12", value: 6000, grams: 3000, valuedSpools: 1, unknownSpools: 0 }]);
    expect(run(rows).historyExcluded).toMatchObject({
      noPrice: { spools: 1, value: 0, grams: 0 },
      otherCurrency: { spools: 1, value: 0, grams: 0 },
    });
  });

  it("only unpriced spools on the shelf: the value is unknown, not 0, and the grams are known", () => {
    expect(run([spool({ ...december, price: null })]).history).toEqual([
      { month: "2026-12", value: null, grams: 1000, valuedSpools: 0, unknownSpools: 0 },
    ]);
  });

  it("an unpriced spool of unknown grams is counted as unknown", () => {
    const rows = [spool({ ...december, price: null, initialWeightG: null, stockG: null, stockBasis: "unknown" })];
    expect(run(rows).history).toEqual([{ month: "2026-12", value: null, grams: null, valuedSpools: 0, unknownSpools: 1 }]);
  });

  it("an unpriced spool with the earliest start opens the history", () => {
    const rows = [spool({ purchasedAt: "2026-10-01", price: null }), spool(december)];
    expect(run(rows).history.map((m) => [m.month, m.value, m.grams])).toEqual([
      ["2026-10", null, 1000],
      ["2026-11", null, 1000],
      ["2026-12", 6000, 2000],
    ]);
  });

  it("unexplained and no date come before no price and another currency: their grams are left out, their value unknown", () => {
    const hand = { status: "open", stockG: 250, remainingG: 250, remainingOrigin: "measured", stockBasis: "measured" } as const;
    for (const over of [{ price: null }, { currency: "EUR" }] as const) {
      const rows = [spool({ ...hand, ...over }), spool({ ...over, purchasedAt: null })];
      expect(run(rows)).toMatchObject({
        history: [],
        historyExcluded: {
          noPrice: { spools: 0 },
          otherCurrency: { spools: 0 },
          noDate: { spools: 1, value: null, grams: 1000, unvaluedSpools: 1 },
          unexplained: { spools: 1, value: null, grams: 250, unvaluedSpools: 1 },
        },
      });
    }
  });
});

describe("unknown grams of the spools left out are not 0", () => {
  const unweighed = { initialWeightG: null, stockG: null, stockBasis: "unknown" } as const;
  const noDate = (over: Partial<HistorySpool> = {}) => spool({ purchasedAt: null, ...over });
  const openedByHand = () => spool({ status: "open", stockG: null, stockBasis: "unknown" });
  const emptied = (over: Partial<HistorySpool> = {}) => spool({ status: "empty", stockG: 0, stockBasis: "measured", ...over });
  const left = (rows: HistorySpool[]) => run(rows).historyExcluded;

  it("a reason with spools on the shelf and none of known grams has no grams and no value", () => {
    const unknown = { spools: 1, value: null, grams: null, unvaluedSpools: 1 };
    expect(left([noDate(unweighed), openedByHand()])).toMatchObject({ noDate: unknown, unexplained: unknown });
    // a spool that holds nothing does not turn the unknown one into a 0
    expect(left([noDate(unweighed), emptied({ purchasedAt: null })]).noDate).toEqual({ ...unknown, spools: 2 });
  });

  it("with known spools too it gives the known sums, and counts the ones that are not in the value", () => {
    // known + unknown grams
    expect(left([noDate(unweighed), noDate(), noDate(unweighed)]).noDate).toEqual({
      spools: 3,
      value: 6000,
      grams: 1000,
      unvaluedSpools: 2,
    });
    // priced + unpriced: the value of the priced one, the grams of both
    expect(left([noDate(), noDate({ price: null })]).noDate).toEqual({ spools: 2, value: 6000, grams: 2000, unvaluedSpools: 1 });
  });

  it("a reason that keeps nothing off the shelf has 0 grams and 0 value", () => {
    // no date: an empty spool; unexplained: discarded with no event
    const nothing = { spools: 1, value: 0, grams: 0, unvaluedSpools: 0 };
    const rows = [emptied({ purchasedAt: null }), spool({ status: "discarded", stockG: 0, stockBasis: "measured" })];
    expect(left(rows)).toMatchObject({ noDate: nothing, unexplained: nothing });
  });
});

describe("the spools that are left out, and the sum that must hold", () => {
  const fixture = (): HistorySpool[] => [
    spool(),
    printed(700, [print("2026-10-01", 300)]),
    spool({ status: "empty", stockG: 0, remainingG: 0, remainingOrigin: "measured", events: [status("2026-10-01", "empty")] }),
    spool({ status: "discarded", stockG: 0, stockBasis: "measured", events: [status("2026-10-01", "discarded")] }),
    spool({ price: null }),
    spool({ initialWeightG: null, stockG: null, stockBasis: "unknown" }),
    spool({ currency: "EUR" }),
    spool({ purchasedAt: null }),
    spool({ status: "open", stockG: 250, remainingG: 250, remainingOrigin: "measured", stockBasis: "measured" }),
  ];

  it("every spool is counted or in one reason", () => {
    expect(excludedCounts(fixture())).toEqual({ noPrice: 2, otherCurrency: 1, noDate: 1, unexplained: 1 });
    expect(run(fixture()).historyExcluded).toMatchObject({
      noPrice: { value: 0, grams: 0 },
      otherCurrency: { value: 0, grams: 0 },
      noDate: { value: 6000, grams: 1000 },
      unexplained: { value: 1500, grams: 250 },
    });
  });

  it("the running month and the excluded grams add up to the grams on the shelf", () => {
    const rows = fixture();
    const { history, historyExcluded } = run(rows);
    const left = Object.values(historyExcluded).reduce((a, x) => a + (x.grams ?? 0), 0);
    const shelf = stockValue(rows, "HUF").byMaterial.reduce((a, m) => a + m.grams, 0);
    expect((history.at(-1)?.grams ?? 0) + left).toBe(shelf);
    expect(shelf).toBe(4950);
  });

  it("the running month and the excluded values add up to the value of the shelf", () => {
    const rows = fixture();
    const { history, historyExcluded } = run(rows);
    const left = Object.values(historyExcluded).reduce((a, x) => a + (x.value ?? 0), 0);
    expect((history.at(-1)?.value ?? 0) + left).toBe(stockValue(rows, "HUF").value);
    expect(stockValue(rows, "HUF").value).toBe(17700);
  });

  it("a spool with no currency is in the currency of the page", () => {
    expect(values([spool({ currency: null, purchasedAt: "2026-12-01" })])).toEqual([["2026-12", 6000]]);
  });
});

describe("the scope", () => {
  const rows = () => [
    spool({ purchasedAt: "2026-12-01" }),
    spool({ purchasedAt: "2026-12-01", isDemo: true }),
    spool({ purchasedAt: "2026-12-01", materialFamily: "PETG" }),
  ];
  const last = (list: HistorySpool[], material = "") => buildStockHistory(list, "HUF", NOW, material).history.at(-1)?.value;

  it("demo spools count only while there is no real one, anywhere", () => {
    expect(last(rows())).toBe(12000);
    expect(last(rows().filter((r) => r.isDemo))).toBe(6000);
    // a material that only has demo spools stays empty while another material has a real one
    expect(last([spool({ isDemo: true }), spool({ materialFamily: "PETG" })], "PLA")).toBeUndefined();
  });

  it("the material filter cuts the history", () => {
    expect(last(rows(), "PETG")).toBe(6000);
    expect(last(rows(), "ASA")).toBeUndefined();
    expect(buildStockHistory(rows(), "HUF", NOW, "").history.at(-1)?.grams).toBe(2000);
    expect(buildStockHistory(rows(), "HUF", NOW, "PETG").history.at(-1)?.grams).toBe(1000);
  });
});

describe("the reader", () => {
  it("reads the receipt date and the events in replay form, and leaves a status event with an unreadable note out", () => {
    const profileId = createProfile(profile({ sku: "HIST-1" }));
    const spoolId = createPurchase({
      purchasedAt: null,
      seller: null,
      orderReference: null,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: "2026-10-05",
      location: null,
      items: [{ profileId, variant: null, quantity: 1, unitPrice: 6000, shippingShare: 0, discountShare: 0 }],
    }).spoolIds[0] as number;
    const blank = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
    addSpoolEvent(spoolId, { ...blank, type: "print_use", at: "2026-10-06", usedG: "100", note: "Part" } as never);
    addSpoolEvent(spoolId, { ...blank, type: "status", at: "2026-10-07", newStatus: "open" } as never);
    getDb().insert(schema.spoolEvents).values({ spoolId, type: "status", at: "2026-10-08", note: "typed elsewhere" }).run();

    const read = loadHistorySpools(loadStockRows()).find((s) => s.spoolId === spoolId) as HistorySpool;
    expect(read.receivedAt).toBe("2026-10-05");
    expect(read.purchasedAt).toBeNull();
    expect(read.events.map((e) => [e.type, e.at, e.usedG, e.newStatus])).toEqual([
      ["print_use", "2026-10-06", 100, null],
      ["status", "2026-10-07", null, "open"],
    ]);
    expect(run([read]).history.map((m) => [m.month, m.value])).toEqual([
      ["2026-10", 5400],
      ["2026-11", 5400],
      ["2026-12", 5400],
    ]);
  });
});

// The advice the page gives for an unexplained spool, on the real writers: a spool changed by hand with the spool form's own
// update, then an event recorded on it. An event steps from the STORED spool, the history replays from the sealed base.
describe("what brings a spool changed by hand back into the history", () => {
  const blank = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
  const status = (spoolId: number, newStatus: string, at = "2026-10-07") =>
    addSpoolEvent(spoolId, { ...blank, type: "status", at, newStatus } as never);
  const measured = (spoolId: number, remainingG: string) =>
    addSpoolEvent(spoolId, { ...blank, type: "measure", at: "2026-10-08", remainingG } as never);

  let sku = 0;
  /** A bought, sealed spool of 1000 g that was then edited by hand. */
  function changedByHand(patch: SpoolPatch): number {
    sku += 1;
    const profileId = createProfile(profile({ sku: `HAND-${sku}` }));
    const spoolId = createPurchase({
      purchasedAt: "2026-10-05",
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
    }).spoolIds[0] as number;
    patchSpool(spoolId, patch);
    return spoolId;
  }
  const explained = (spoolId: number) =>
    run([loadHistorySpools(loadStockRows()).find((s) => s.spoolId === spoolId) as HistorySpool]).historyExcluded.unexplained.spools === 0;

  it("grams typed by hand: a status event leaves the spool out, a measurement brings it in", () => {
    for (const hand of [{ status: "open", remainingG: 500 }, { remainingG: 500 }] as const) {
      const spoolId = changedByHand(hand);
      expect(explained(spoolId)).toBe(false);
      status(spoolId, "status" in hand ? "open" : "sealed");
      expect(explained(spoolId)).toBe(false);
      measured(spoolId, "500");
      expect(explained(spoolId)).toBe(true);
    }
  });

  it("emptied or discarded by hand: the status event brings it in, a measurement does not", () => {
    for (const newStatus of ["empty", "discarded"] as const) {
      const spoolId = changedByHand({ status: newStatus });
      expect(explained(spoolId), newStatus).toBe(false);
      measured(spoolId, "500");
      expect(explained(spoolId), newStatus).toBe(false);
      status(spoolId, newStatus, "2026-10-09");
      expect(explained(spoolId), newStatus).toBe(true);
    }
  });

  it("opened by hand with no grams: the status event brings it in", () => {
    const spoolId = changedByHand({ status: "open" });
    expect(explained(spoolId)).toBe(false);
    status(spoolId, "open");
    expect(explained(spoolId)).toBe(true);
  });
});

describe("the length and the years", () => {
  it("is at most 600 months, the latest ones", () => {
    const { history } = run([spool({ purchasedAt: "1900-01-01" })]);
    expect(HISTORY_MONTHS).toBe(600);
    expect(history).toHaveLength(600);
    expect(history[0]?.month).toBe("1977-01");
    expect(history.at(-1)).toMatchObject({ month: "2026-12", value: 6000 });
  });

  it("a year is its last month, never the sum, and the running year is now", () => {
    const rows = [printed(600, [print("2025-12-15", 100), print("2026-03-01", 300)], { purchasedAt: "2025-11-01" })];
    const years = historyByYear(run(rows).history);
    expect(years.map((y) => [y.year, y.month, y.value, y.grams])).toEqual([
      ["2025", "2025-12", 5400, 900],
      ["2026", "2026-12", 3600, 600],
    ]);
  });

  it("a year cut short is the last month given of it", () => {
    const { history } = run([spool({ purchasedAt: "2026-01-01" })]);
    expect(historyByYear(history.filter((m) => m.month <= "2026-05"))).toEqual([
      { year: "2026", month: "2026-05", value: 6000, grams: 1000, valuedSpools: 1, unknownSpools: 0 },
    ]);
    expect(historyByYear([])).toEqual([]);
  });
});
