import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { newSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The maker lines of costs_summary: their numbers, their own paging next to the material lines, and the filters. A database of
// its own, with three makers and two materials, so the counts are exact.
//
// Maker A (PLA, 10 HUF/g):  print 1 100 g, print 2 (failed) 50 g
// Maker B (PETG, 20 HUF/g): print 1 10 g
// Maker C (PLA, no price):  print 3 30 g, in April

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const summary = () => getCapability("costs_summary")!;

async function okOf(input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await execute(summary(), input, ctx);
  if (!r.ok) throw new Error(`costs_summary refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}
async function codeOf(input: unknown): Promise<string> {
  const r = await execute(summary(), input, ctx);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

interface Page<T> {
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  items: T[];
}
interface MakerItem {
  maker: string;
  costAmount: number | null;
}
const window = { from: "2020-03-01", to: "2020-04-30" };
const makers = async (input: object = {}) => (await okOf({ ...window, ...input })).byMaker as Page<MakerItem>;
const materials = async (input: object = {}) => (await okOf({ ...window, ...input })).byMaterial as Page<{ label: string }>;
const names = (p: Page<MakerItem>) => p.items.map((x) => x.maker);

/** The code of a new spool of the maker's own profile; with a price it comes from a purchase of one 1000 g spool. */
function spoolOf(manufacturer: string, materialFamily: string, price: number | null): string {
  const profileId = createProfile(profile({ manufacturer, materialFamily, sku: `MK-${manufacturer}` }));
  if (price === null) return newSpool({}, profileId).code;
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
    items: [{ profileId, variant: null, quantity: 1, unitPrice: price, shippingShare: 0, discountShare: 0 }],
  });
  return getDb().select({ code: schema.spools.code }).from(schema.spools).where(eq(schema.spools.id, bought.spoolIds[0])).get()!.code;
}

beforeAll(async () => {
  setSetting("language", "en");
  const a = spoolOf("Maker A", "PLA", 10000);
  const b = spoolOf("Maker B", "PETG", 20000);
  const c = spoolOf("Maker C", "PLA", null);
  const add = getCapability("print_add")!;
  for (const p of [
    {
      name: "Bolt",
      at: "2020-03-10",
      failed: false,
      lines: [
        { spool_code: a, used_g: 100 },
        { spool_code: b, used_g: 10 },
      ],
    },
    { name: "Hinge", at: "2020-03-11", failed: true, lines: [{ spool_code: a, used_g: 50 }] },
    { name: "Clip", at: "2020-04-02", failed: false, lines: [{ spool_code: c, used_g: 30 }] },
  ]) {
    const r = await execute(add, p, ctx);
    if (!r.ok) throw new Error(`seed refused: ${JSON.stringify(r.error)}`);
  }
});

describe("the maker lines of costs_summary", () => {
  it("are flat lines, the largest cost first, a two-maker print under both, an unknown cost as null", async () => {
    const v = await okOf(window);
    expect(v.byMaker).toEqual({
      total: 3,
      offset: 0,
      limit: 50,
      has_more: false,
      items: [
        { maker: "Maker A", grams: 150, costAmount: 1500, usageRate: 10, printCount: 2, unknownPrintCount: 0, share: 1500 / 1700 },
        { maker: "Maker B", grams: 10, costAmount: 200, usageRate: 20, printCount: 1, unknownPrintCount: 0, share: 200 / 1700 },
        { maker: "Maker C", grams: 30, costAmount: null, usageRate: null, printCount: 1, unknownPrintCount: 1, share: null },
      ],
    });
    expect(v.summary).toMatchObject({ printCount: 3, grams: 190, costAmount: 1700 });
  });

  it("follow the window and the filters", async () => {
    expect(names((await okOf({ from: "2020-04-01", to: "2020-04-30" })).byMaker as Page<MakerItem>)).toEqual(["Maker C"]);
    expect(names(await makers({ material: "PETG" }))).toEqual(["Maker B"]);
    expect(names(await makers({ maker: "Maker A" }))).toEqual(["Maker A"]);
    expect(names(await makers({ outcome: "failed" }))).toEqual(["Maker A"]);
    expect(await makers({ maker: "NoSuchMaker" })).toMatchObject({ total: 0, items: [], has_more: false });
  });

  it("are paged with maker_limit and maker_offset", async () => {
    const second = await makers({ maker_limit: 1, maker_offset: 1 });
    expect(second).toMatchObject({ total: 3, limit: 1, offset: 1, has_more: true });
    expect(names(second)).toEqual(["Maker B"]);
    expect(await makers({ maker_limit: 2, maker_offset: 2 })).toMatchObject({ total: 3, has_more: false });
    expect(await makers({ maker_offset: 3 })).toMatchObject({ total: 3, has_more: false, items: [] });
    expect(await makers({ maker_limit: 200 })).toMatchObject({ limit: 200 });
  });

  it("are paged apart from the material lines, both ways", async () => {
    expect((await materials()).items.map((x) => x.label)).toEqual(["PLA", "PETG"]);
    // limit and offset move the materials only
    const byLimit = { limit: 1, offset: 1 };
    expect((await materials(byLimit)).items.map((x) => x.label)).toEqual(["PETG"]);
    expect(await makers(byLimit)).toMatchObject({ limit: 50, offset: 0 });
    expect(names(await makers(byLimit))).toEqual(["Maker A", "Maker B", "Maker C"]);
    // and maker_limit and maker_offset the makers only
    const byMakerLimit = { maker_limit: 1, maker_offset: 2 };
    expect(names(await makers(byMakerLimit))).toEqual(["Maker C"]);
    expect(await materials(byMakerLimit)).toMatchObject({ limit: 50, offset: 0 });
    expect((await materials(byMakerLimit)).items.map((x) => x.label)).toEqual(["PLA", "PETG"]);
  });

  it("refuse a page out of bounds", async () => {
    expect(await codeOf({ maker_limit: 201 })).toBe("invalid_input");
    expect(await codeOf({ maker_limit: 0 })).toBe("invalid_input");
    expect(await codeOf({ maker_offset: -1 })).toBe("invalid_input");
  });
});
