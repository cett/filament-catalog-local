// Pin of src/server/stock.ts, written on the code BEFORE it is split into a folder. Written once by UPDATE_GOLDEN=1 and never
// edited: a golden JSON may be added, never modified.
//
// What is pinned (all through the public surface, the way a consumer calls it):
//  - "stock-sequence.json": a scripted sequence on the fresh temp database. After every step the rows that were added,
//    changed or removed in purchases, purchase_items, spools, spool_events, audit_events and search_index are listed, so the
//    file holds the whole state history (an insert order, a cascade, a code, an audit line, the search text).
//  - "stock-errors.json": every input failure of the schemas with its message translated in hu and en (the label key of
//    optNum is what a split can drop), and the AppError keys.
//  - "stock-cost.json": every branch of spoolCost as a direct table of cases.
//  - "stock-list.json": listPurchases (limit, order by date then id, null date, a purchase without items).
//
// Timestamps: the SQL default timestamps (created_at, audit `at`) come from SQLite's own clock and cannot be faked, so a value
// of the form of a UTC instant that is not the fixed clock is rewritten to "<sql-now>". Every `new Date()` of stock.ts is
// fixed with vi.setSystemTime, and the fixed value stays visible in the dump (updated_at, openedAt of an opened spool).
// TZ is fixed to UTC before any Date is formatted.
//
// Fixture holes designed in: a unit price of 0, a purchase of exactly one item, a given share of 0 next to a computed one,
// a stored empty string (the seller ""), a name with a quote, an ampersand, angle brackets, a comma and a newline, a spool
// with remaining 0, a gap in the spool ids (a deleted spool before the next code), a colliding code written straight into the
// database (the `n++` loop), a profile without a net weight (the print_use base that is null).
//
// Branches NOT reachable by a fixture (named, not left out silently):
//  - in addSpoolEvent the `v.type === "status" && v.newStatus` else-if falls through for a status event without newStatus:
//    the schema refuses that event first (superRefine), so the final `else if (v.type === "dry")` is the next reachable arm;
//  - `deletePurchase` with no items: inArray over an empty list is an always-false filter, so the `items.length` guard changes
//    no row (an equivalent mutant); `v.seller ?? unknown` against `||`: optText turns "" and spaces into null, so a seller is
//    never an empty string at that point (equivalent);
//  - `row?.max ?? 0` in nextSpoolCode: the aggregate always returns one row (coalesce), the `?? 0` is a type guard.
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { AppError, translateError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import {
  addSpool,
  addSpoolEvent,
  createPurchase,
  deletePurchase,
  deleteSpool,
  listPurchases,
  nextSpoolCode,
  spoolCost,
  updateSpool,
} from "@/server/stock";
import { profile } from "../helpers";

process.env.TZ = "UTC";

const GOLDEN_DIR = import.meta.dirname;
const UPDATE = process.env.UPDATE_GOLDEN === "1";
const FIXED = "2026-03-04T05:06:07.000Z";

/** Byte compare with the stored JSON; on a difference the message shows where. */
function pin(name: string, value: unknown): void {
  const text = JSON.stringify(value, null, 1) + "\n";
  const file = path.join(GOLDEN_DIR, `${name}.json`);
  if (UPDATE) {
    fs.writeFileSync(file, text, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (text === expected) return;
  let i = 0;
  while (i < text.length && i < expected.length && text[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 120), i + 160));
  expect.fail(
    `${name}: differs from its golden at offset ${i} (lengths ${text.length} vs ${expected.length})\n actual: ${around(text)}\n golden: ${around(expected)}`,
  );
}

// The server inputs are zod schemas with preprocessing: the fixtures name only the keys they care about, the schema fills the rest.
const purchase = (v: object, opts?: Parameters<typeof createPurchase>[1]) =>
  createPurchase(v as Parameters<typeof createPurchase>[0], opts);
const event = (spoolId: number, v: object) => addSpoolEvent(spoolId, v as Parameters<typeof addSpoolEvent>[1]);
const updSpool = (spoolId: number, v: object) => updateSpool(spoolId, v as Parameters<typeof updateSpool>[1]);
const newSpool = (profileId: number, v: object, opts?: { isDemo?: boolean }) =>
  addSpool(profileId, v as Parameters<typeof addSpool>[1], opts);
const item = (profileId: number, v: object = {}) => ({
  profileId,
  quantity: 1,
  unitPrice: null,
  shippingShare: null,
  discountShare: null,
  ...v,
});

// ---- the state dump (as a history of changes) -------------------------------------------------------------------------

type Row = Record<string, unknown>;
const TABLES = [
  ["purchases", "id"],
  ["purchase_items", "id"],
  ["spools", "id"],
  ["spool_events", "id"],
  ["audit_events", "id"],
  ["search_index", "profile_id"],
] as const;

const mask = (row: Row): Row => {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z$/.test(v) && v !== FIXED ? "<sql-now>" : v;
  }
  return out;
};

function snapshot(): Map<string, Row> {
  const sqlite = getSqlite();
  const out = new Map<string, Row>();
  for (const [table, key] of TABLES) {
    for (const row of sqlite.prepare(`SELECT * FROM ${table} ORDER BY ${key}`).all() as Row[]) out.set(`${table}#${row[key]}`, mask(row));
  }
  return out;
}

let prev = new Map<string, Row>();
const history: { step: string; result?: unknown; changes: { table: string; key: unknown; row: Row | "deleted" }[] }[] = [];

/** Runs one step and records what it returned and which rows it added, changed or removed. */
function step<T>(name: string, fn: () => T): T {
  const result = fn();
  const now = snapshot();
  const changes: { table: string; key: unknown; row: Row | "deleted" }[] = [];
  for (const [k, row] of now) {
    if (JSON.stringify(prev.get(k)) !== JSON.stringify(row)) changes.push({ table: k.split("#")[0], key: k.split("#")[1], row });
  }
  for (const k of prev.keys()) if (!now.has(k)) changes.push({ table: k.split("#")[0], key: k.split("#")[1], row: "deleted" });
  history.push({ step: name, ...(result === undefined ? {} : { result }), changes });
  prev = now;
  return result;
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED));
});
afterAll(() => vi.useRealTimers());

describe("stock: the scripted sequence", () => {
  it("every step leaves exactly the rows the golden lists", () => {
    getDb(); // creates and migrates the temp database
    prev = snapshot();
    const pA = createProfile(profile({ sku: "S-A", colorName: "Alpha" }));
    const pB = createProfile(profile({ sku: "S-B", colorName: "Beta", netWeightG: 750 }));
    const pC = createProfile(profile({ sku: "S-C", colorName: "Gamma", netWeightG: null as unknown as number }));
    step("three profiles", () => ({ pA, pB, pC }));

    // ---- purchases ----
    // exactly one item, unit price 0, a given share of 0, a name with every special character, the currency upper-cased
    step("purchase 1: one item, unit price 0, given share 0", () =>
      purchase({
        purchasedAt: "2026-01-15",
        seller: 'Shop & <Co>, "Quoted"\nLine two',
        orderReference: "ORD-1",
        currency: "huf",
        shippingTotal: 12.5,
        discountTotal: 3,
        orderTotal: null,
        sourceKind: "web",
        sourceReference: "https://example.test/o/1",
        notes: "first, with a comma",
        receivedAt: "2026-01-20",
        location: "Shelf 1",
        items: [item(pA, { variant: "Black", unitPrice: 0, shippingShare: 0 })],
      }),
    );
    // two items (quantity 2 and 1), a given shipping and discount share, a demo purchase with an import id
    step("purchase 2: two items, shares given, demo", () =>
      purchase(
        {
          purchasedAt: "2026-02-01",
          seller: "Other Shop",
          orderTotal: 100,
          shippingTotal: null,
          discountTotal: null,
          items: [
            item(pA, { quantity: 2, unitPrice: 20, shippingShare: 5, discountShare: 1.5 }),
            item(pB, { variant: "Red", unitPrice: null }),
          ],
        },
        { importId: 7, isDemo: true },
      ),
    );
    // no seller (the audit line says unknown), an empty stored string, shares left to be computed from the totals
    step("purchase 3: empty seller, totals only", () =>
      purchase({
        purchasedAt: "2026-02-01",
        seller: "",
        shippingTotal: 30,
        discountTotal: 6,
        items: [item(pA, { quantity: 1, unitPrice: 10 }), item(pC, { quantity: 2, unitPrice: 20 })],
      }),
    );
    step("deletePurchase: the cascade removes the items and their spools", () => deletePurchase(3));
    // a purchase that is not there is refused: nothing is deleted and no audit line is written (it used to write a false one)
    step("deletePurchase of an unknown id is refused, deletes nothing, audits nothing", () => {
      expect(() => deletePurchase(999)).toThrow(/unknownPurchase/);
    });

    // ---- spools ----
    step("addSpool: remaining 0 has the origin estimate", () => newSpool(pA, { initialWeightG: 1000, remainingG: 0, location: "Box" }));
    step("addSpool: no remaining has no origin", () =>
      newSpool(pA, { initialWeightG: 800, remainingG: null, remainingOrigin: "measured" }),
    );
    step("addSpool: remaining with an origin given", () =>
      newSpool(pB, { remainingG: 410.5, remainingOrigin: "measured", status: "open", notes: "n" }),
    );
    step("addSpool: demo spool", () => newSpool(pB, { initialWeightG: 750 }, { isDemo: true }));
    const gapSpool = step("addSpool: the spool whose delete leaves a gap", () => newSpool(pA, { initialWeightG: 100 }));
    step("deleteSpool", () => deleteSpool(gapSpool.id));
    step("deleteSpool of an unknown id changes nothing", () => deleteSpool(98765));
    step("addSpool after the gap reuses the free code", () => newSpool(pA, { initialWeightG: 100 }));
    // an existing spool renamed straight in the database to the code the next spool would get: the loop must step over it
    const maxId = (getSqlite().prepare("SELECT max(id) AS m FROM spools").get() as { m: number }).m;
    const nextCode = nextSpoolCode(getDb());
    expect(nextCode).toBe(`FC-${String(maxId + 1).padStart(4, "0")}`);
    getDb().update(schema.spools).set({ code: nextCode }).where(eq(schema.spools.id, 1)).run();
    step("spool 1 was renamed straight in the database to the next code", () => nextCode);
    step("addSpool steps over the colliding code", () => newSpool(pC, { remainingG: null }));
    const spoolRows = getDb().select().from(schema.spools).all();
    const byCode = (c: string) => spoolRows.find((s) => s.code === c)!;

    // ---- updateSpool ----
    const sealed = newSpool(pB, { initialWeightG: 750 });
    step("addSpool: a sealed spool to update", () => sealed);
    step("updateSpool: sealed to open sets openedAt to the fixed day", () => updSpool(sealed.id, { status: "open", initialWeightG: 750 }));
    step("updateSpool: open to open does not set openedAt again", () =>
      updSpool(sealed.id, { status: "open", initialWeightG: 750, location: "Moved" }),
    );
    const sealed2 = newSpool(pB, { initialWeightG: 750 });
    step("updateSpool: sealed to open with a given openedAt keeps it", () =>
      updSpool(sealed2.id, { status: "open", openedAt: "2025-12-24", remainingG: 600 }),
    );
    step("updateSpool: a status that did not change writes no status audit", () =>
      updSpool(sealed2.id, { status: "open", openedAt: "2025-12-24", remainingG: 600, notes: "same status" }),
    );
    step("updateSpool: open to discarded, remaining cleared", () => updSpool(sealed2.id, { status: "discarded", remainingG: null }));
    step("updateSpool: remaining without origin becomes estimate; origin kept when given", () => {
      updSpool(sealed.id, { status: "open", remainingG: 0 });
      updSpool(sealed.id, { status: "open", remainingG: 300, remainingOrigin: "measured" });
    });

    const gone = newSpool(pB, { status: "discarded", initialWeightG: 750 });
    step("addSpool: a discarded spool", () => gone);
    step("updateSpool: discarded to open does not set openedAt (only sealed to open does)", () =>
      updSpool(gone.id, { status: "open", initialWeightG: 750 }),
    );

    // ---- events ----
    const s1 = newSpool(pA, { initialWeightG: 1000 }); // sealed, no remaining
    step("addSpool: the spool of the event run", () => s1);
    step("event measure: measured, no delta (no remaining before), lastMeasuredAt set", () =>
      event(s1.id, { type: "measure", at: "2026-02-10", remainingG: 900 }),
    );
    step("event measure: delta from the previous remaining", () =>
      event(s1.id, { type: "measure", at: "2026-02-11T10:00:00Z", remainingG: 850.5 }),
    );
    step("event measure: an estimate does not set lastMeasuredAt", () =>
      event(s1.id, { type: "measure", at: "2026-02-12", remainingG: 840, isEstimate: "on", note: "guess" }),
    );
    step("event measure: isEstimate as a real boolean", () =>
      event(s1.id, { type: "measure", at: "2026-02-12T12:00:00Z", remainingG: 838, isEstimate: true }),
    );
    step("event measure: remaining 0", () => event(s1.id, { type: "measure", at: "2026-02-13", remainingG: 0, isEstimate: "true" }));
    step("event print_use: used 0 keeps the remaining", () =>
      event(s1.id, { type: "print_use", at: "2026-02-14", usedG: 0, note: "Tartó" }),
    );
    step("event measure after a remaining of 0: the delta is against 0", () =>
      event(s1.id, { type: "measure", at: "2026-02-14T12:00:00Z", remainingG: 30 }),
    );
    step("event print_use: base is the remaining; sealed would open", () =>
      event(s1.id, { type: "print_use", at: "2026-02-15", usedG: 25.5, note: "Tartó" }),
    );
    const s2 = newSpool(pA, { initialWeightG: 1000 });
    step("addSpool: a sealed spool for print_use", () => s2);
    step("event print_use on a sealed spool: base is the initial weight, the spool opens", () =>
      event(s2.id, { type: "print_use", at: "2026-02-16T08:30:00Z", usedG: 100, note: "Tartó" }),
    );
    step("event print_use: more than is left clamps to 0", () =>
      event(s2.id, { type: "print_use", at: "2026-02-17", usedG: 5000, note: "Tartó" }),
    );
    const sOpen = newSpool(pA, { status: "open", initialWeightG: 500 });
    step("addSpool: an open spool with no remaining and no openedAt", () => sOpen);
    step("event print_use on an open spool with no remaining: base is the initial weight, openedAt stays empty", () =>
      event(sOpen.id, { type: "print_use", at: "2026-02-17T07:00:00Z", usedG: 50, note: "Tartó" }),
    );
    const s4 = newSpool(pB, { initialWeightG: 750 });
    step("addSpool: a sealed spool for a status event", () => s4);
    step("event status: sealed to open sets openedAt from the event day", () =>
      event(s4.id, { type: "status", at: "2026-02-18T09:00:00Z", newStatus: "open" }),
    );
    const sDated = newSpool(pA, { initialWeightG: 200, openedAt: "2025-11-01" });
    step("addSpool: a sealed spool that already has an openedAt", () => sDated);
    step("event print_use: a sealed spool keeps the openedAt it has", () =>
      event(sDated.id, { type: "print_use", at: "2026-02-17T06:00:00Z", usedG: 10, isEstimate: true, note: "Tartó" }),
    );
    const s3 = newSpool(pC, { remainingG: null });
    step("addSpool: no weight at all", () => s3);
    step("event print_use: no base at all leaves the remaining empty", () =>
      event(s3.id, { type: "print_use", at: "2026-02-18", usedG: 12, note: "n" }),
    );
    step("event status: to open sets openedAt from the event day", () =>
      event(s3.id, { type: "status", at: "2026-02-19T09:00:00Z", newStatus: "open" }),
    );
    step("event status: to open when already opened keeps openedAt", () =>
      event(s3.id, { type: "status", at: "2026-02-20", newStatus: "open", note: "again" }),
    );
    step("event status: to empty sets the remaining to 0 measured, note joined with the status label", () =>
      event(s3.id, { type: "status", at: "2026-02-21", newStatus: "empty", note: "used up" }),
    );
    step("event status: discarded without a note", () => event(s3.id, { type: "status", at: "2026-02-22", newStatus: "discarded" }));
    step("event dry: temperature and hours, the moisture state is dated", () =>
      event(s1.id, { type: "dry", at: "2026-03-01", dryTempC: 55, dryHours: 6 }),
    );
    step("event dry: zero hours and no temperature", () => event(s1.id, { type: "dry", at: "2026-03-02", dryHours: 0 }));
    step("event note: only the note is stored", () => event(s1.id, { type: "note", at: "2026-03-03", note: 'a "note", with <b> & more' }));
    step("event note: remaining, used, status fields given are ignored for the stored row", () =>
      event(s1.id, { type: "note", at: "2026-03-04", remainingG: 1, usedG: 2, dryTempC: 30 }),
    );

    // an origin without a remaining weight cannot be made through the API: written straight in, it makes the base null
    const odd = getDb()
      .insert(schema.spools)
      .values({ code: "ODD-1", profileId: pA, status: "open", remainingOrigin: "estimate", initialWeightG: 500 })
      .returning({ id: schema.spools.id })
      .get();
    step("a spool with an origin but no remaining was written straight into the database", () => odd);
    step("event print_use: open spool with an origin and no remaining has no base, the remaining stays empty", () =>
      event(odd.id, { type: "print_use", at: "2026-03-05", usedG: 5, note: "Tartó" }),
    );

    // inside a transaction of the caller (an import): the functions run in it and do not open their own
    const inTx = getDb().transaction((tx) =>
      createPurchase(
        { purchasedAt: "2026-03-06", seller: "In a transaction", items: [item(pA, { quantity: 2 })] } as Parameters<
          typeof createPurchase
        >[0],
        {},
        tx,
      ),
    );
    step("createPurchase inside a caller's transaction", () => inTx);
    step("deletePurchase inside a caller's transaction", () => getDb().transaction((tx) => deletePurchase(inTx.purchaseId, tx)));
    step("an outer transaction that throws takes the purchase created in it along", () => {
      try {
        getDb().transaction((tx) => {
          createPurchase({ seller: "Rolled back", items: [item(pA)] } as Parameters<typeof createPurchase>[0], {}, tx);
          throw new Error("abort");
        });
      } catch (e) {
        return (e as Error).message;
      }
    });

    // the rows this step addressed by code, as a cross-check of the codes the dump shows
    expect(byCode(nextCode).id).toBe(1);
    pin("stock-sequence", history);
  });
});

describe("stock: input failures, translated", () => {
  const hu = tFor("hu");
  const en = tFor("en");
  const msgs = (e: unknown) => ({ hu: translateError(e, hu), en: translateError(e, en) });
  const failure = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return { thrown: e instanceof AppError ? "AppError" : (e as Error).constructor.name, ...msgs(e) };
    }
    return { thrown: "nothing" };
  };

  it("pins every refusal with its message in hu and en", () => {
    const pid = (getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "S-A")).get() as { id: number }).id;
    const spoolId = getDb().select().from(schema.spools).all()[0].id;
    const ev = (v: object) => () => event(spoolId, v);
    const sp = (v: object) => () => newSpool(pid, v);
    const pu = (v: object) => () => purchase({ items: [item(pid)], ...v });
    const out: Record<string, unknown> = {
      "spool remaining text": failure(sp({ remainingG: "abc" })),
      "spool remaining below 0": failure(sp({ remainingG: -1 })),
      "spool remaining above 20000": failure(sp({ remainingG: 20001 })),
      "spool initial weight below 0 (no label)": failure(sp({ initialWeightG: -1 })),
      "spool status unknown": failure(sp({ status: "lost" })),
      "spool origin unknown": failure(sp({ remainingG: 1, remainingOrigin: "guess" })),
      "spool date invalid": failure(sp({ receivedAt: "not a date" })),
      "spool location too long": failure(sp({ location: "x".repeat(201) })),
      "event remaining below 0": failure(ev({ type: "measure", at: "2026-02-10", remainingG: -1 })),
      "event remaining text": failure(ev({ type: "measure", at: "2026-02-10", remainingG: "x" })),
      "event used above 20000": failure(ev({ type: "print_use", at: "2026-02-10", usedG: 20001, note: "Tartó" })),
      "event used below 0": failure(ev({ type: "print_use", at: "2026-02-10", usedG: -0.5, note: "Tartó" })),
      "event measure without remaining": failure(ev({ type: "measure", at: "2026-02-10" })),
      "event print_use without used": failure(ev({ type: "print_use", at: "2026-02-10", note: "Tartó" })),
      "event status without newStatus": failure(ev({ type: "status", at: "2026-02-10" })),
      "event dry temperature below 20": failure(ev({ type: "dry", at: "2026-02-10", dryTempC: 19 })),
      "event dry hours above 96": failure(ev({ type: "dry", at: "2026-02-10", dryHours: 97 })),
      "event type unknown": failure(ev({ type: "melt", at: "2026-02-10" })),
      "event date too short": failure(ev({ type: "note", at: "2026" })),
      "event date invalid": failure(ev({ type: "note", at: "not-a-date!" })),
      "event note too long": failure(ev({ type: "note", at: "2026-02-10", note: "x".repeat(2001) })),
      "event for an unknown spool": failure(() => event(98765, { type: "note", at: "2026-02-10" })),
      "updateSpool of an unknown spool": failure(() => updSpool(98765, { status: "open" })),
      "updateSpool with a bad remaining": failure(() => updSpool(spoolId, { remainingG: -3 })),
      "purchase without items": failure(() => purchase({ items: [] })),
      "purchase with 101 items": failure(() => purchase({ items: Array.from({ length: 101 }, () => item(pid)) })),
      "purchase currency not 3 letters": failure(pu({ currency: "EURO" })),
      "purchase date invalid": failure(pu({ purchasedAt: "tomorrow-ish" })),
      "purchase source kind unknown": failure(pu({ sourceKind: "fax" })),
      "purchase shipping below 0": failure(pu({ shippingTotal: -1 })),
      "purchase seller too long": failure(pu({ seller: "x".repeat(201) })),
      "item quantity 0": failure(() => purchase({ items: [item(pid, { quantity: 0 })] })),
      "item quantity 201": failure(() => purchase({ items: [item(pid, { quantity: 201 })] })),
      "item quantity fraction": failure(() => purchase({ items: [item(pid, { quantity: 1.5 })] })),
      "item quantity 0 given as text": failure(() => purchase({ items: [item(pid, { quantity: "0" })] })),
      "item unit price below 0": failure(() => purchase({ items: [item(pid, { unitPrice: -1 })] })),
      "item profile id 0": failure(() => purchase({ items: [item(0)] })),
    };
    // an unknown profile inside the transaction: the purchase row written before it must roll back
    const before = getSqlite().prepare("SELECT count(*) AS n FROM purchases").get() as { n: number };
    out["item with an unknown profile"] = failure(() => purchase({ items: [item(pid), item(424242)] }));
    const after = getSqlite().prepare("SELECT count(*) AS n FROM purchases").get() as { n: number };
    out["rolled back: purchases before and after"] = { before: before.n, after: after.n };
    pin("stock-errors", out);
  });
});

describe("stock: spoolCost", () => {
  type C = Parameters<typeof spoolCost>;
  const it_ = (o: Partial<C[0]> = {}): C[0] => ({ id: 1, quantity: 1, unitPrice: null, shippingShare: null, discountShare: null, ...o });
  const pu_ = (o: Partial<C[1]> = {}): C[1] => ({ currency: "HUF", shippingTotal: null, discountTotal: null, ...o });
  const cases: Record<string, C> = {
    "nothing known": [it_(), pu_(), [{ quantity: 1, unitPrice: null }]],
    "unit price only": [it_({ unitPrice: 10 }), pu_(), [{ quantity: 1, unitPrice: 10 }]],
    "unit price 0 is a known price": [it_({ unitPrice: 0 }), pu_(), [{ quantity: 1, unitPrice: 0 }]],
    "ship null, no shippingTotal": [it_({ unitPrice: 10 }), pu_({ shippingTotal: null }), [{ quantity: 2, unitPrice: 10 }]],
    "ship computed from the total over the quantity": [
      it_({ unitPrice: 10, quantity: 2 }),
      pu_({ shippingTotal: 30 }),
      [
        { quantity: 2, unitPrice: 10 },
        { quantity: 1, unitPrice: null },
      ],
    ],
    "ship computed, total 0": [it_({ unitPrice: 10 }), pu_({ shippingTotal: 0 }), [{ quantity: 1, unitPrice: 10 }]],
    "ship null with total quantity 0": [it_({ unitPrice: 10, quantity: 0 }), pu_({ shippingTotal: 30 }), [{ quantity: 0, unitPrice: 10 }]],
    "ship given 0 is not overridden by the total": [
      it_({ unitPrice: 10, shippingShare: 0 }),
      pu_({ shippingTotal: 30 }),
      [{ quantity: 1, unitPrice: 10 }],
    ],
    "ship given": [it_({ unitPrice: 10, shippingShare: 4 }), pu_({ shippingTotal: 30 }), [{ quantity: 1, unitPrice: 10 }]],
    "discount computed from the unit price share": [
      it_({ unitPrice: 10, quantity: 1 }),
      pu_({ discountTotal: 6 }),
      [
        { quantity: 1, unitPrice: 10 },
        { quantity: 2, unitPrice: 20 },
      ],
    ],
    "discount given 0 is not overridden": [
      it_({ unitPrice: 10, discountShare: 0 }),
      pu_({ discountTotal: 6 }),
      [{ quantity: 1, unitPrice: 10 }],
    ],
    "discount computed when another item has a unit price of 0": [
      it_({ unitPrice: 10 }),
      pu_({ discountTotal: 6 }),
      [
        { quantity: 1, unitPrice: 10 },
        { quantity: 4, unitPrice: 0 },
      ],
    ],
    "discount not computed when one item has no unit price": [
      it_({ unitPrice: 10 }),
      pu_({ discountTotal: 6 }),
      [
        { quantity: 1, unitPrice: 10 },
        { quantity: 1, unitPrice: null },
      ],
    ],
    "discount not computed when the item itself has no unit price": [
      it_({ unitPrice: null }),
      pu_({ discountTotal: 6 }),
      [{ quantity: 1, unitPrice: null }],
    ],
    "discount not computed when the order value is 0": [it_({ unitPrice: 0 }), pu_({ discountTotal: 6 }), [{ quantity: 3, unitPrice: 0 }]],
    "discount total 0 computes a discount of 0": [it_({ unitPrice: 10 }), pu_({ discountTotal: 0 }), [{ quantity: 1, unitPrice: 10 }]],
    "discount total null": [it_({ unitPrice: 10 }), pu_({ discountTotal: null }), [{ quantity: 1, unitPrice: 10 }]],
    "both computed": [
      it_({ unitPrice: 10 }),
      pu_({ shippingTotal: 5, discountTotal: 2, currency: "EUR" }),
      [{ quantity: 1, unitPrice: 10 }],
    ],
    "computed but the unit price is unknown: effective null, computed false": [
      it_({ unitPrice: null }),
      pu_({ shippingTotal: 5 }),
      [{ quantity: 1, unitPrice: null }],
    ],
    "given shares only: computed false": [
      it_({ unitPrice: 10, shippingShare: 2, discountShare: 1 }),
      pu_(),
      [{ quantity: 1, unitPrice: 10 }],
    ],
    "only the discount computed": [
      it_({ unitPrice: 10, shippingShare: 2 }),
      pu_({ shippingTotal: 9, discountTotal: 4 }),
      [{ quantity: 1, unitPrice: 10 }],
    ],
  };

  it("pins every branch as a table of cases", () => {
    pin("stock-cost", Object.fromEntries(Object.entries(cases).map(([k, args]) => [k, spoolCost(...args)])));
  });
});

describe("stock: listPurchases", () => {
  it("pins limit, the order by date then id, a null date and a purchase without items", () => {
    const pid = (getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "S-B")).get() as { id: number }).id;
    // an equal date on two purchases (the id decides), a later date, an older one, a null date
    const tie1 = purchase({ purchasedAt: "2026-04-10", seller: "Tie one", items: [item(pid)] });
    const tie2 = purchase({ purchasedAt: "2026-04-10", seller: "Tie two", items: [item(pid, { quantity: 2 })] });
    const newer = purchase({ purchasedAt: "2026-05-01", seller: "Newest", items: [item(pid)] });
    const none = purchase({ purchasedAt: null, seller: "No date", items: [item(pid)] });
    // a purchase row with no item (createPurchase refuses it, a restore or import may leave one)
    getDb().insert(schema.purchases).values({ purchasedAt: "2026-04-10", seller: "Itemless" }).run();
    const clean = (rows: ReturnType<typeof listPurchases>) =>
      rows.map((r) => ({ ...mask(r as unknown as Row), items: r.items.map((i) => mask(i as unknown as Row)) }));
    const all = listPurchases();
    expect(all.map((p) => p.seller).slice(0, 6)).toEqual([
      "Newest",
      "Itemless",
      "Tie two",
      "Tie one",
      expect.anything(),
      expect.anything(),
    ]);
    pin("stock-list", {
      ids: { tie1: tie1.purchaseId, tie2: tie2.purchaseId, newer: newer.purchaseId, none: none.purchaseId },
      all: clean(all),
      limit1: clean(listPurchases(1)),
      limit0: clean(listPurchases(0)),
      limit3: listPurchases(3).map((r) => r.seller),
    });
    // a fresh database has nothing and no items query is needed
    expect(listPurchases(0)).toEqual([]);
  });
});
