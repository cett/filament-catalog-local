// Second pin of src/server/stock.ts, added on the code BEFORE it is split (the first one is stock-pin.test.ts). It closes three gaps
// that mutants showed in the first pin. Written once by UPDATE_GOLDEN=1 and never edited. A separate file because the cells need a
// database of their own (the list limit needs more than 100 purchases).
//  1. listPurchases() with no argument returns at most 100 purchases, the newest first: 105 purchases are written (rows without items
//     are fine), exactly 100 come back, in the order of date then id, starting with the newest.
//  2. A dry event whose `at` holds a date AND a time: the moisture note of the spool carries only the date (the first 10 characters).
//  3. createPurchase and deletePurchase inside a transaction of the caller (`"rollback" in db`): a purchase with an unknown profile in
//     its second item throws, the caller catches it INSIDE its transaction and reads the purchases table. What it reads is the
//     behaviour of today (the purchase row written before the failing item is still there, because no savepoint is opened), pinned
//     as it is. After the caller's commit the same rows are there.
// Not observable (equivalent mutants, named): the transaction of deletePurchase, joined or nested or absent. It only gives
// atomicity over deletes that have no failing path, so no data shows a difference; for createPurchase the failing item does.
// TZ is UTC and the clock fixed (the dry event note and the spool timestamps).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent, createPurchase, deletePurchase, listPurchases } from "@/server/stock";
import { profile } from "../helpers";
import { FIXED_CLOCK, maskRow, pinJson, type Row } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

const rows = (sql: string): Row[] => (getSqlite().prepare(sql).all() as Row[]).map(maskRow);
const purchase = (v: object) => v as Parameters<typeof createPurchase>[0];

describe("stock: the gaps of the first pin", () => {
  it("listPurchases() returns exactly 100 purchases, the newest first", () => {
    const db = getDb();
    for (let i = 1; i <= 105; i++) {
      // dates 2026-01-01.. then a tie on the last day: the id decides
      const day = String(1 + Math.floor((i - 1) / 2)).padStart(2, "0");
      db.insert(schema.purchases)
        .values({ purchasedAt: `2026-02-${day}`, seller: `Seller ${i}` })
        .run();
    }
    const list = listPurchases();
    expect(list).toHaveLength(100);
    const ids = list.map((p) => p.id);
    expect(ids[0]).toBe(105);
    expect(ids[99]).toBe(6);
    pinJson(GOLDEN_DIR, "stock-list-default-limit", {
      length: list.length,
      first: list.slice(0, 4).map((p) => [p.id, p.purchasedAt, p.seller]),
      last: list.slice(-3).map((p) => [p.id, p.purchasedAt, p.seller]),
      ids,
      limit101: listPurchases(101).length,
    });
  });

  it("a dry event with a date and a time dates the moisture note by the day", () => {
    const pid = createProfile(profile({ sku: "X-DRY", colorName: "Dry" }));
    const sp = addSpool(pid, { status: "sealed", initialWeightG: 1000 } as Parameters<typeof addSpool>[1]);
    addSpoolEvent(sp.id, { type: "dry", at: "2026-03-05T10:20", dryTempC: 55, dryHours: 4 } as Parameters<typeof addSpoolEvent>[1]);
    pinJson(GOLDEN_DIR, "stock-dry-event-time", {
      spool: rows(`SELECT id, code, status, moisture_state, updated_at FROM spools WHERE id = ${sp.id}`),
      events: rows(`SELECT type, at, dry_temp_c, dry_hours, note FROM spool_events WHERE spool_id = ${sp.id}`),
    });
  });

  it("createPurchase and deletePurchase inside a caller's transaction, with a failing item caught inside it", () => {
    const db = getDb();
    const pid = (getSqlite().prepare("SELECT id FROM material_profiles ORDER BY id LIMIT 1").get() as { id: number }).id;
    const before = (getSqlite().prepare("SELECT count(*) AS n FROM purchases").get() as { n: number }).n;
    const seen: Record<string, unknown> = { before };
    db.transaction((tx) => {
      const ok = createPurchase(purchase({ seller: "Caller tx", items: [{ profileId: pid, quantity: 1 }] }), {}, tx);
      seen.createdInTx = { purchaseId: ok.purchaseId, spoolCodes: ok.spoolCodes };
      try {
        createPurchase(
          purchase({
            seller: "Caller tx failing",
            items: [
              { profileId: pid, quantity: 1 },
              { profileId: 424242, quantity: 1 },
            ],
          }),
          {},
          tx,
        );
        seen.failed = "nothing thrown";
      } catch (e) {
        seen.failed = e instanceof AppError ? "AppError" : (e as Error).constructor.name;
      }
      // read inside the caller's transaction: today the row written before the failing item is still there
      seen.purchasesInTx = rows("SELECT id, seller FROM purchases ORDER BY id").slice(before);
      seen.itemsInTx = rows("SELECT id, purchase_id, profile_id FROM purchase_items ORDER BY id").slice(-3);
      deletePurchase(ok.purchaseId, tx);
      seen.afterDeleteInTx = rows("SELECT id, seller FROM purchases ORDER BY id").slice(before);
    });
    seen.afterCommit = rows("SELECT id, seller FROM purchases ORDER BY id").slice(before);
    seen.afterCommitCount = (getSqlite().prepare("SELECT count(*) AS n FROM purchases").get() as { n: number }).n;
    pinJson(GOLDEN_DIR, "stock-caller-tx", seen);
  });
});
