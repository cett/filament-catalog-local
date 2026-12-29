import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { getLowStockG } from "@/server/app-settings";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { costReadCapabilities } from "@/server/capabilities/costs-read";
import { isFlatInput } from "@/server/capabilities/json-schema";
import { buildCostsView, makerLine, TOP_PRINTS } from "@/server/costs/view";
import { buildForecastView, buildStockHistory, buildStockView } from "@/server/costs/stock-view";
import { loadHistorySpools, noHistoryExcluded } from "@/server/stats/stock-history";
import { buildSpendView } from "@/server/costs/spend-view";
import { buildSupplierView } from "@/server/costs/supplier-view";
import { loadSpendOrders } from "@/server/stats/spend";
import { loadStockRows } from "@/server/stats/stock-value";
import { loadSupplierOrders } from "@/server/stats/suppliers";
import { usageRows } from "@/server/stats/usage";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { getMoneyScope } from "@/server/system-currency";
import { todayIso } from "@/lib/format";
import { newProfile } from "./capabilities-helpers";

// The cost reads: each one is the page's domain view with the page's window and filters, and none of them writes. The numbers are
// pinned against the same domain functions the page calls (parity), the window and filters against seeded prints, and the DB is
// compared before and after the calls: a read that writes (an audit row, a counter, a lazy migration) changes the snapshot.
// Seeds use dates in 2020 (far outside any window that runs to today) and one priced spool, so the counts are exact.

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const read = (name: string, input: unknown = {}) =>
  execute(
    costReadCapabilities.find((c) => c.name === name)!,
    input,
    ctx,
  );

/** The value of a call that must succeed. */
async function okOf(name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await read(name, input);
  if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}
/** The code of a call that must be refused. */
async function codeOf(name: string, input: unknown): Promise<string> {
  const r = await read(name, input);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

/** Every table of the database, as JSON: the state the reads must leave alone. */
function dump(): string {
  const db = getDb();
  const names = db
    .all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`)
    .map((r) => r.name);
  return JSON.stringify(names.map((n) => [n, db.all(sql.raw(`select * from "${n}"`))]));
}

/** The summary numbers the tests compare, from a costs_summary value. */
type Summary = { summary: { printCount: number; grams: number; rowCount: number } };
const summaryOf = (v: Record<string, unknown>) => (v as Summary).summary;

// The seeded data: one priced spool (a purchase at 10000 HUF per spool), two prints on it in 2020, one of them failed.
let seededProfileId = 0;
beforeAll(async () => {
  setSetting("language", "en");
  seededProfileId = newProfile();
  const bought = createPurchase({
    purchasedAt: "2020-02-01",
    seller: "Seller A",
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
    items: [{ profileId: seededProfileId, variant: null, quantity: 1, unitPrice: 10000, shippingShare: 0, discountShare: 0 }],
  });
  // more sellers for the supplier list: three named ones with different spend (B the biggest, then C, then A) and one with no seller
  const order = (seller: string | null, purchasedAt: string, unitPrice: number) =>
    createPurchase({
      purchasedAt,
      seller,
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
      items: [{ profileId: seededProfileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
    });
  order("Seller B", "2024-06-01", 30000);
  order("Seller C", "2024-07-01", 20000);
  order(null, "2024-08-01", 1000);
  const code = getDb().select({ code: schema.spools.code }).from(schema.spools).where(eq(schema.spools.id, bought.spoolIds[0])).get()!.code;
  const add = getCapability("print_add")!;
  for (const p of [
    { name: "Bolt", at: "2020-03-10", failed: false, used_g: 100 },
    { name: "Hinge", at: "2020-03-11", failed: true, used_g: 50 },
  ]) {
    const r = await execute(add, { name: p.name, at: p.at, failed: p.failed, lines: [{ spool_code: code, used_g: p.used_g }] }, ctx);
    if (!r.ok) throw new Error(`seed refused: ${JSON.stringify(r.error)}`);
  }
});

describe("the cost reads are registered as reads, with flat inputs", () => {
  it("five reads, each GET with a flat input and no write", () => {
    expect(costReadCapabilities.map((c) => c.name)).toEqual([
      "costs_summary",
      "costs_projects",
      "costs_stock",
      "costs_spend",
      "costs_suppliers",
    ]);
    for (const c of costReadCapabilities) {
      expect(c.kind).toBe("read");
      expect(c.method).toBe("GET");
      expect(c.annotations.readOnlyHint).toBe(true);
      expect(isFlatInput(c.input)).toBe(true);
    }
  });
});

describe("the window and the filters", () => {
  it("the outcome splits the seeded prints: all two, failed one, ok one", async () => {
    const window = { from: "2020-03-01", to: "2020-03-31" };
    expect(summaryOf(await okOf("costs_summary", { ...window, outcome: "all" }))).toMatchObject({ printCount: 2, grams: 150 });
    expect(summaryOf(await okOf("costs_summary", { ...window, outcome: "failed" }))).toMatchObject({ printCount: 1, grams: 50 });
    expect(summaryOf(await okOf("costs_summary", { ...window, outcome: "ok" }))).toMatchObject({ printCount: 1, grams: 100 });
  });

  it("the period of 12 months leaves out 2020, all time takes it in", async () => {
    const twelve = summaryOf(await okOf("costs_summary", { period: "12" }));
    const all = summaryOf(await okOf("costs_summary", { period: "all" }));
    expect(all.grams - twelve.grams).toBe(150);
    expect(all.printCount - twelve.printCount).toBe(2);
  });

  it("an explicit window wins over the period", async () => {
    const v = summaryOf(await okOf("costs_summary", { period: "3", from: "2020-03-10", to: "2020-03-10" }));
    expect(v).toMatchObject({ printCount: 1, grams: 100 });
  });

  it("a window starts in the month of its first day and ends in the month of its last, both months inclusive", async () => {
    // mid-month ends on both sides: the months are June, July and August, not July alone
    const months = (v: Record<string, unknown>) => (v.months as { month: string }[]).map((m) => m.month);
    const spend = await okOf("costs_spend", { from: "2024-06-20", to: "2024-08-05" });
    expect(months(spend)).toEqual(["2024-06", "2024-07", "2024-08"]);
    expect(spend).toMatchObject({ from: "2024-06", to: "2024-08" });
    const summary = await okOf("costs_summary", { from: "2020-02-20", to: "2020-04-05" });
    expect(months(summary)).toEqual(["2020-02", "2020-03", "2020-04"]);
    // one day is one month, and the month before and after it are not in
    expect(months(await okOf("costs_spend", { from: "2024-07-31", to: "2024-07-31" }))).toEqual(["2024-07"]);
    expect(months(await okOf("costs_summary", { from: "2020-03-01", to: "2020-03-31" }))).toEqual(["2020-03"]);
    // the first and the last month carry their own orders, not an empty cell: June (seller B) at the start, August (no seller) at the end
    const row = (month: string) => (spend.months as { month: string; orders: number; spend: number }[]).find((m) => m.month === month);
    expect(row("2024-06")).toMatchObject({ orders: 1, spend: 30000 });
    expect(row("2024-07")).toMatchObject({ orders: 1, spend: 20000 });
    expect(row("2024-08")).toMatchObject({ orders: 1, spend: 1000 });
    // and a window that ends in July leaves August out, one that starts in July leaves June out
    expect(months(await okOf("costs_spend", { from: "2024-06-20", to: "2024-07-05" }))).toEqual(["2024-06", "2024-07"]);
    expect(months(await okOf("costs_spend", { from: "2024-07-05", to: "2024-08-05" }))).toEqual(["2024-07", "2024-08"]);
  });

  it("a material, a maker or a colour that matches nothing gives no rows; the profile filter keeps the seeded profile", async () => {
    const window = { from: "2020-03-01", to: "2020-03-31" };
    expect(summaryOf(await okOf("costs_summary", { ...window, material: "NoSuchMaterial" })).rowCount).toBe(0);
    expect(summaryOf(await okOf("costs_summary", { ...window, maker: "NoSuchMaker" })).rowCount).toBe(0);
    expect(summaryOf(await okOf("costs_summary", { ...window, color: "NoSuchColor" })).rowCount).toBe(0);
    expect(summaryOf(await okOf("costs_summary", { ...window, profile_id: seededProfileId })).printCount).toBe(2);
    expect(summaryOf(await okOf("costs_summary", { ...window, profile_id: seededProfileId + 100000 })).printCount).toBe(0);
  });

  it("the stock of a material that does not exist has no spools in scope", async () => {
    const v = await okOf("costs_stock", { material: "NoSuchMaterial" });
    expect(v.forecast).toBeNull();
    expect((v.stock as { hasSpools: boolean }).hasSpools).toBe(false);
  });
});

describe("the numbers are the page's own", () => {
  it("costs_summary is the cost view the page builds, with the same rows", async () => {
    const today = todayIso();
    const currency = getMoneyScope().currency;
    const expected = buildCostsView(usageRows({}), currency, { startMonth: null, endMonth: today.slice(0, 7) });
    const v = await okOf("costs_summary", { period: "all" });
    expect(expected.years.length).toBeGreaterThan(0);
    expect(v).toMatchObject({
      currency,
      summary: expected.summary,
      families: expected.families,
      months: expected.months,
      years: expected.years,
      byMaterial: { total: expected.byMaterial.length, items: expected.byMaterial },
      byMaker: { total: expected.byMaker.length, items: expected.byMaker.map(makerLine) },
      byColor: expected.byColor,
      failed: expected.failed,
    });
  });

  it("costs_summary pages the material lines, and keeps the top prints at the view's cap of 10", async () => {
    const window = { from: "2020-03-01", to: "2020-03-31" };
    const expected = buildCostsView(usageRows({}), getMoneyScope().currency, { startMonth: "2020-03", endMonth: "2020-03" });
    const v = await okOf("costs_summary", { ...window, limit: 1 });
    const byMaterial = v.byMaterial as { total: number; limit: number; offset: number; has_more: boolean; items: unknown[] };
    expect(byMaterial).toMatchObject({ total: expected.byMaterial.length, limit: 1, offset: 0 });
    expect(byMaterial.items).toEqual(expected.byMaterial.slice(0, 1));
    expect(byMaterial.has_more).toBe(expected.byMaterial.length > 1);
    expect(v.topPrints as unknown[]).toHaveLength(expected.topPrints.length);
    expect(expected.topPrints.length).toBeLessThanOrEqual(TOP_PRINTS);
    expect(TOP_PRINTS).toBe(10);
  });

  it("a window that ends before it starts is invalid_input on every window read", async () => {
    const swapped = { from: "2020-05-01", to: "2020-04-01" };
    expect(await codeOf("costs_summary", swapped)).toBe("invalid_input");
    expect(await codeOf("costs_spend", swapped)).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", swapped)).toBe("invalid_input");
    // the same day at both ends, and a single end, are windows
    expect(await okOf("costs_spend", { from: "2020-04-01", to: "2020-04-01" })).toBeDefined();
    expect(await okOf("costs_spend", { from: "2020-04-01" })).toBeDefined();
  });

  it("costs_spend and costs_suppliers are the spend and supplier views of the page", async () => {
    const today = todayIso();
    const now = today.slice(0, 7);
    const currency = getMoneyScope().currency;
    expect(await okOf("costs_spend", { period: "all" })).toEqual(
      buildSpendView(loadSpendOrders(), usageRows({}), currency, now, { startMonth: null, endMonth: now }),
    );
  });

  it("costs_suppliers lists the sellers in the page's order and pages them: the ranked, then the few, then the unknown", async () => {
    const currency = getMoneyScope().currency;
    const view = buildSupplierView(loadSupplierOrders(), currency, { from: null, to: null });
    const expected = [
      ...view.ranked.map((s) => ({ group: "ranked", ...s })),
      ...view.few.map((s) => ({ group: "few", ...s })),
      ...(view.unknown ? [{ group: "unknown", ...view.unknown }] : []),
    ];
    const v = await okOf("costs_suppliers", { period: "all" });
    const sellers = v.sellers as { total: number; limit: number; offset: number; has_more: boolean; items: unknown[] };
    expect(sellers).toMatchObject({ total: expected.length, limit: 50, offset: 0, has_more: false });
    expect(sellers.items).toEqual(expected);
    // the seeded order: B (biggest), C, A, then the unknown seller
    expect((sellers.items as { name: string | null }[]).map((s) => s.name)).toEqual(["Seller B", "Seller C", "Seller A", null]);
    expect(v.comparison).toMatchObject({ total: view.comparison.length, has_more: false, items: view.comparison });
  });

  it("costs_suppliers pages the sellers: a page of two, the rest, and an offset past the end", async () => {
    const first = (await okOf("costs_suppliers", { period: "all", limit: 2 })).sellers as Record<string, unknown>;
    expect(first).toMatchObject({ total: 4, limit: 2, offset: 0, has_more: true });
    expect((first.items as { name: string | null }[]).map((s) => s.name)).toEqual(["Seller B", "Seller C"]);
    const last = (await okOf("costs_suppliers", { period: "all", limit: 2, offset: 2 })).sellers as Record<string, unknown>;
    expect(last).toMatchObject({ total: 4, has_more: false });
    expect((last.items as { name: string | null }[]).map((s) => s.name)).toEqual(["Seller A", null]);
    const past = (await okOf("costs_suppliers", { period: "all", offset: 99 })).sellers as Record<string, unknown>;
    expect(past).toMatchObject({ total: 4, has_more: false, items: [] });
  });

  it("costs_suppliers pages the comparison the same way, with its own limit and offset", async () => {
    const view = buildSupplierView(loadSupplierOrders(), getMoneyScope().currency, { from: null, to: null });
    const v = await okOf("costs_suppliers", { period: "all", comparison_limit: 1, comparison_offset: 0 });
    const cmp = v.comparison as { total: number; limit: number; has_more: boolean; items: unknown[] };
    expect(cmp.total).toBe(view.comparison.length);
    expect(cmp.limit).toBe(1);
    expect(cmp.items).toEqual(view.comparison.slice(0, 1));
    expect(cmp.has_more).toBe(view.comparison.length > 1);
  });

  it("the supplier window is the page's window: the sellers of 2024 only, the same as the view with those days", async () => {
    const currency = getMoneyScope().currency;
    const v = await okOf("costs_suppliers", { from: "2024-01-01", to: "2024-12-31" });
    const view = buildSupplierView(loadSupplierOrders(), currency, { from: "2024-01-01", to: "2024-12-31" });
    const names = (v.sellers as { items: { name: string | null }[] }).items.map((s) => s.name);
    const viewNames = [...view.ranked, ...view.few, ...(view.unknown ? [view.unknown] : [])].map((s) => s.name);
    expect(names).toEqual(["Seller B", "Seller C", null]);
    expect(names).toEqual(viewNames);
    expect((v.sellers as { total: number }).total).toBe(3);
    expect(v).toMatchObject({ from: "2024-01-01", to: "2024-12-31" });
  });

  it("costs_stock tells the history of the shelf: the page's own, adding up to the value now", async () => {
    const now = todayIso().slice(0, 7);
    const currency = getMoneyScope().currency;
    const v = await okOf("costs_stock", {});
    const expected = buildStockHistory(loadHistorySpools(loadStockRows()), currency, now, "");
    expect(v.history).toEqual(expected.history);
    expect(v.historyExcluded).toEqual(expected.historyExcluded);
    // the four seeded spools are explained by their events; the first was bought in February 2020 and printed in March
    const history = v.history as { month: string; value: number; grams: number }[];
    expect(history[0]).toMatchObject({ month: "2020-02", value: 10000, grams: expect.any(Number) });
    expect(history.find((m) => m.month === "2020-03")).toMatchObject({ value: 8500 });
    const shelf = v.stock as { stock: { value: number; byMaterial: { grams: number }[] } };
    expect(history.at(-1)).toMatchObject({
      month: now,
      value: shelf.stock.value,
      grams: shelf.stock.byMaterial.reduce((a, m) => a + m.grams, 0),
    });
    const excluded = Object.values(v.historyExcluded as Record<string, { spools: number; grams: number }>);
    expect(excluded.map((x) => [x.spools, x.grams])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it("costs_stock with no spool in scope has an empty history and nothing left out", async () => {
    const v = await okOf("costs_stock", { material: "NoSuchMaterial" });
    expect(v.history).toEqual([]);
    expect(v.historyExcluded).toEqual(noHistoryExcluded());
  });

  it("costs_stock is the shelf and the forecast of the page, the replacement prices as a plain object", async () => {
    const today = todayIso();
    const now = today.slice(0, 7);
    const currency = getMoneyScope().currency;
    const stockRows = loadStockRows();
    const allUse = usageRows({});
    const v = await okOf("costs_stock", {});
    expect(v.stock).toEqual(buildStockView(stockRows, allUse, currency, now, getLowStockG(), ""));
    const forecast = buildForecastView(stockRows, allUse, currency, now, "");
    expect(v.forecast).not.toBeNull();
    expect((v.forecast as { forecast: unknown }).forecast).toEqual(forecast.forecast);
    const replacement = (v.forecast as { replacement: unknown }).replacement;
    expect(Object.getPrototypeOf(replacement)).toBe(Object.prototype);
    expect(replacement).toEqual(Object.fromEntries(forecast.replacement));
  });
});

describe("a bad input is refused, not ignored", () => {
  it("a date that is not a calendar day, a period that is not offered, an unknown key, a zero id", async () => {
    expect(await codeOf("costs_summary", { from: "2026-02-31" })).toBe("invalid_input");
    expect(await codeOf("costs_summary", { to: "2026/01/01" })).toBe("invalid_input");
    expect(await codeOf("costs_spend", { period: "7" })).toBe("invalid_input");
    expect(await codeOf("costs_summary", { outcome: "some" })).toBe("invalid_input");
    expect(await codeOf("costs_summary", { printer_profile_id: 0 })).toBe("invalid_input");
    expect(await codeOf("costs_summary", { bogus: 1 })).toBe("invalid_input");
    expect(await codeOf("costs_stock", { bogus: 1 })).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", { from: "2026-13-01" })).toBe("invalid_input");
  });

  it("the seller list has a limit: above 200, below 1 and a negative offset are refused; the cap itself is allowed", async () => {
    expect(await codeOf("costs_suppliers", { limit: 201 })).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", { limit: 0 })).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", { offset: -1 })).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", { comparison_limit: 201 })).toBe("invalid_input");
    expect(await codeOf("costs_suppliers", { comparison_offset: -1 })).toBe("invalid_input");
    expect(((await okOf("costs_suppliers", { limit: 200 })).sellers as { limit: number }).limit).toBe(200);
  });
});

describe("the reads write nothing", () => {
  it("the whole database is the same after every read, with every input the tests use", async () => {
    const before = dump();
    const calls: [string, unknown][] = [
      ["costs_summary", {}],
      ["costs_summary", { period: "all", outcome: "failed", material: "PLA" }],
      ["costs_stock", {}],
      ["costs_spend", { period: "all" }],
      ["costs_suppliers", { from: "2020-01-01", to: "2020-12-31" }],
      ["costs_projects", { period: "all" }],
    ];
    for (const [name, input] of calls) await read(name, input);
    expect(dump()).toBe(before);
  });
});

describe("the values are plain JSON", () => {
  it("each read survives a JSON round trip unchanged", async () => {
    for (const name of ["costs_summary", "costs_projects", "costs_stock", "costs_spend", "costs_suppliers"]) {
      const v = await okOf(name, name === "costs_stock" ? {} : { period: "all" });
      expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    }
  });
});
