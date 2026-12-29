import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { printReadCapabilities } from "@/server/capabilities/print-read";
import { isFlatInput } from "@/server/capabilities/json-schema";
import { listPrints } from "@/server/prints";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase } from "@/server/stock";
import { profile } from "./helpers";
import { newSpool } from "./capabilities-helpers";

// The print reads: the Prints page's list with its filters, one page at a time, and one print the way its edit page shows it.
// The seeds go through the print_add capability (a priced spool and an unpriced one), so the costs are the stored ones. Every
// count is exact because this file seeds the only prints. The reads must leave the database as they found it.

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const read = (name: string, input: unknown = {}) =>
  execute(
    printReadCapabilities.find((c) => c.name === name)!,
    input,
    ctx,
  );

async function okOf(name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  const r = await read(name, input);
  if (!r.ok) throw new Error(`${name} refused: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
}
async function codeOf(name: string, input: unknown): Promise<string> {
  const r = await read(name, input);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string } }).error.code;
}

type Item = {
  id: number;
  name: string;
  unnamed: boolean;
  failed: boolean;
  usedG: number;
  spools: { code: string; profileId: number }[];
  cost: { amount: number; currency: string } | null;
};
const itemsOf = (v: Record<string, unknown>) => v.items as Item[];

/** Every table of the database, as JSON: the state the reads must leave alone. */
function dump(): string {
  const db = getDb();
  const names = db
    .all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`)
    .map((r) => r.name);
  return JSON.stringify(names.map((n) => [n, db.all(sql.raw(`select * from "${n}"`))]));
}

let pricedCode = "";
let unpricedCode = "";
let pricedSpoolId = 0;
let boltId = 0;
let hingeId = 0;
let unnamedId = 0;

beforeAll(async () => {
  setSetting("language", "en");
  // a maker of its own, with a stored price on its spool: the prints on it have a known cost
  const makerProfile = createProfile(profile({ sku: "PR-MAKERX-1", manufacturer: "MakerX" }));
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
    items: [{ profileId: makerProfile, variant: null, quantity: 1, unitPrice: 10000, shippingShare: 0, discountShare: 0 }],
  });
  pricedSpoolId = bought.spoolIds[0];
  pricedCode = getDb().select({ code: schema.spools.code }).from(schema.spools).where(eq(schema.spools.id, pricedSpoolId)).get()!.code;
  // a spool with no price: a print on it has an unknown cost
  unpricedCode = newSpool().code;

  const add = getCapability("print_add")!;
  const seeds = [
    { name: "Bolt", at: "2020-03-10", failed: false, lines: [{ spool_code: pricedCode, used_g: 100 }] },
    { name: "Hinge", at: "2020-03-11", failed: true, lines: [{ spool_code: pricedCode, used_g: 50 }] },
    // print_add needs a name; the unnamed print is made by clearing it below, as the edit page does
    { name: "Temp", at: "2020-03-12", failed: false, lines: [{ spool_code: unpricedCode, used_g: 20 }] },
  ];
  const ids: number[] = [];
  for (const s of seeds) {
    const r = await execute(add, s, ctx);
    if (!r.ok) throw new Error(`seed refused: ${JSON.stringify(r.error)}`);
    ids.push((r.value as { id: number }).id);
  }
  [boltId, hingeId, unnamedId] = ids;
  const cleared = await execute(getCapability("print_update")!, { print_id: unnamedId, name: "", note: null, failed: false }, ctx);
  if (!cleared.ok) throw new Error(`clearing the name refused: ${JSON.stringify(cleared.error)}`);
});

describe("the print reads are registered as flat reads", () => {
  it("print_list and print_get: GET, flat input, no write", () => {
    expect(printReadCapabilities.map((c) => c.name)).toEqual(["print_list", "print_get"]);
    for (const c of printReadCapabilities) {
      expect(c.kind).toBe("read");
      expect(c.method).toBe("GET");
      expect(isFlatInput(c.input)).toBe(true);
    }
  });
});

describe("print_list: the page's rows, one page at a time", () => {
  it("the default list is the three prints, latest date first, with the totals of all of them", async () => {
    const v = await okOf("print_list");
    expect(v).toMatchObject({ total: 3, offset: 0, limit: 50, has_more: false, totals: { count: 3, usedG: 170, failed: 1 } });
    expect(itemsOf(v).map((i) => i.id)).toEqual([unnamedId, hingeId, boltId]);
    expect(itemsOf(v)[0].unnamed).toBe(true);
  });

  it("the total is the Prints page's own count of the same rows", async () => {
    expect((await okOf("print_list")).total).toBe(listPrints(undefined, {}).length);
  });

  it("a page of two, then the rest: has_more follows the total", async () => {
    const first = await okOf("print_list", { limit: 2 });
    expect(first).toMatchObject({ total: 3, has_more: true });
    expect(itemsOf(first).map((i) => i.id)).toEqual([unnamedId, hingeId]);
    const last = await okOf("print_list", { limit: 2, offset: 2 });
    expect(last).toMatchObject({ total: 3, has_more: false });
    expect(itemsOf(last).map((i) => i.id)).toEqual([boltId]);
  });

  it("the totals are those of all the rows the filters leave, not of the page: the same on every window", async () => {
    const all = { count: 3, usedG: 170, failed: 1 };
    // a page smaller than the list, the first, the last and one past the end: the totals never follow the page
    for (const window of [{ limit: 1 }, { limit: 1, offset: 2 }, { limit: 2, offset: 1 }, { offset: 99 }]) {
      const v = await okOf("print_list", window);
      expect(v).toMatchObject({ total: 3, totals: all });
    }
    // with a filter they are the filtered rows' totals, again whatever the page is
    for (const window of [{ limit: 1 }, { limit: 1, offset: 1 }]) {
      expect(await okOf("print_list", { maker: "MakerX", ...window })).toMatchObject({
        total: 2,
        totals: { count: 2, usedG: 150, failed: 1 },
      });
    }
  });

  it("sorted by grams used, most first", async () => {
    expect(itemsOf(await okOf("print_list", { sort: "used" })).map((i) => i.name)).toEqual(["Bolt", "Hinge", ""]);
  });

  it("the filters narrow the rows and the totals with them", async () => {
    expect(await okOf("print_list", { failed_only: true })).toMatchObject({ total: 1, totals: { failed: 1 } });
    expect(itemsOf(await okOf("print_list", { q: "bolt" })).map((i) => i.id)).toEqual([boltId]);
    expect(await okOf("print_list", { maker: "MakerX" })).toMatchObject({ total: 2 });
    expect(await okOf("print_list", { material: "NoSuchMaterial" })).toMatchObject({ total: 0 });
    expect(itemsOf(await okOf("print_list", { from: "2020-03-11", to: "2020-03-11" })).map((i) => i.id)).toEqual([hingeId]);
    expect(itemsOf(await okOf("print_list", { cost_unknown: true })).map((i) => i.id)).toEqual([unnamedId]);
    expect(itemsOf(await okOf("print_list", { cost_unknown: true }))[0].cost).toBeNull();
  });

  it("a spool filter takes the spool by its code: an unknown code is not_found, a bare spool id is refused", async () => {
    // the unpriced spool has exactly one print on it, the priced one has two: the code picks the spool, not just any spool
    expect(itemsOf(await okOf("print_list", { spool_code: unpricedCode })).map((i) => i.id)).toEqual([unnamedId]);
    expect(await codeOf("print_list", { spool_code: "FC-9999-NOPE" })).toBe("not_found");
    expect(await codeOf("print_list", { spool_code: "" })).toBe("invalid_input");
    expect(await codeOf("print_list", { spool_id: pricedSpoolId })).toBe("invalid_input");
  });

  it("the rows carry the spool by its code only", async () => {
    const v = await okOf("print_list", { spool_code: pricedCode });
    expect(v).toMatchObject({ total: 2 });
    const first = itemsOf(v)[0];
    expect(Object.keys(first.spools[0]).sort()).toEqual(["code", "profileId"]);
    expect(first.spools.map((s) => s.code)).toEqual([pricedCode]);
    expect(Object.keys(itemsOf(v)[0]).sort()).toEqual(
      [
        "at",
        "cost",
        "eventCount",
        "failReason",
        "failed",
        "id",
        "label",
        "name",
        "note",
        "printerName",
        "printerProfileId",
        "project",
        "spoolCount",
        "spools",
        "unnamed",
        "usedG",
        "wasteG",
      ].sort(),
    );
  });

  it("a known cost is an amount and a currency; the value is plain JSON", async () => {
    const bolt = itemsOf(await okOf("print_list", { q: "bolt" }))[0];
    expect(bolt.cost).toEqual({ amount: expect.any(Number), currency: "HUF" });
    const v = await okOf("print_list", { limit: 200 });
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });
});

describe("print_get: one print the way its edit page shows it", () => {
  it("the name, the flag, the spools by code, and the cost", async () => {
    const v = await okOf("print_get", { print_id: boltId });
    expect(v).toMatchObject({ id: boltId, name: "Bolt", failed: false, spools: [{ code: pricedCode }] });
    expect(v.cost).toEqual({ amount: expect.any(Number), currency: "HUF" });
    expect(Object.keys(v).sort()).toEqual([
      "cost",
      "failReason",
      "failed",
      "id",
      "name",
      "note",
      "printerProfileId",
      "project",
      "spools",
      "wasteG",
    ]);
    // a spool is named by its code (and the profile it belongs to): the keys are exactly these two, no database id
    expect((v.spools as Record<string, unknown>[]).map((s) => Object.keys(s).sort())).toEqual([["code", "profileId"]]);
  });

  it("a print with an unknown cost has a null cost; an unknown id is not_found", async () => {
    expect((await okOf("print_get", { print_id: unnamedId })).cost).toBeNull();
    expect(await codeOf("print_get", { print_id: 999999 })).toBe("not_found");
  });
});

describe("a bad input is refused, not clipped", () => {
  it("a date that is not a day, a limit out of range, an unknown sort, a zero id", async () => {
    expect(await codeOf("print_list", { from: "2020-02-30" })).toBe("invalid_input");
    expect(await codeOf("print_list", { from: "2020-03-12", to: "2020-03-10" })).toBe("invalid_input");
    // the same day at both ends is a window
    expect(await okOf("print_list", { from: "2020-03-11", to: "2020-03-11" })).toMatchObject({ total: 1 });
    expect(await codeOf("print_list", { limit: 0 })).toBe("invalid_input");
    expect(await codeOf("print_list", { limit: 201 })).toBe("invalid_input");
    expect(await codeOf("print_list", { sort: "date" })).toBe("invalid_input");
    expect(await codeOf("print_list", { bogus: 1 })).toBe("invalid_input");
    expect(await codeOf("print_get", { print_id: 0 })).toBe("invalid_input");
    expect(await codeOf("print_get", {})).toBe("invalid_input");
  });
});

describe("the reads write nothing", () => {
  it("the database is the same after every read, with the inputs the tests use", async () => {
    const before = dump();
    for (const [name, input] of [
      ["print_list", {}],
      ["print_list", { limit: 1, offset: 1, sort: "used", failed_only: true }],
      ["print_list", { q: "bolt", cost_unknown: true }],
      ["print_get", { print_id: boltId }],
    ] as const) {
      await read(name, input);
    }
    expect(dump()).toBe(before);
  });
});
