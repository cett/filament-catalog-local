import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { createProfile } from "@/server/profiles";
import {
  addSpoolEvent,
  applyPurchaseUpdate,
  createPurchase,
  deleteSpool,
  loadPurchaseEdit,
  planPurchaseUpdate,
  spoolCost,
  spoolIsTouched,
  updateSpool,
  type PurchaseUpdateInput,
} from "@/server/stock";
import { profile } from "./helpers";

// The update of a stored purchase: the pure plan (what the summary page shows) and the apply (what really happens). Every cell
// builds its own brand, seller and spools, because all cells of this file share one database.
let n = 0;
const fresh = (netWeightG = 1000) => {
  const b = `UpdBrand${++n}`;
  return createProfile(profile({ brand: b, manufacturer: b, productName: `Upd ${n}`, sku: `${b}-SKU`, netWeightG }));
};
const db = () => getDb();

/** One purchase with one item of `qty` spools of a fresh profile. */
function make(qty: number, over: { netWeightG?: number } = {}) {
  const profileId = fresh(over.netWeightG ?? 1000);
  const seller = `UpdShop${++n}`;
  const made = createPurchase({
    purchasedAt: "2026-12-01",
    seller,
    orderReference: `UPD-${n}`,
    currency: "HUF",
    shippingTotal: 600,
    discountTotal: null,
    orderTotal: null,
    sourceReference: null,
    notes: null,
    receivedAt: "2026-12-02",
    location: "Shelf A",
    items: [{ profileId, variant: null, quantity: qty, unitPrice: 5000, shippingShare: null, discountShare: null }],
  });
  return {
    profileId,
    seller,
    purchaseId: made.purchaseId,
    itemId: made.purchaseItemIds[0],
    spoolIds: made.spoolIds,
    codes: made.spoolCodes,
  };
}

/** The stored purchase as an unchanged update input; `edit` changes it. */
interface Draft {
  [k: string]: unknown;
  items: Record<string, unknown>[];
}
function inputOf(purchaseId: number, edit: (i: Draft) => void = () => {}) {
  const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, purchaseId)).get()!;
  const items = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).all();
  const input = {
    purchasedAt: p.purchasedAt,
    seller: p.seller,
    orderReference: p.orderReference,
    currency: p.currency,
    shippingTotal: p.shippingTotal,
    discountTotal: p.discountTotal,
    orderTotal: p.orderTotal,
    sourceKind: p.sourceKind as "manual",
    sourceReference: p.sourceReference,
    notes: p.notes,
    receivedAt: "2026-12-09",
    location: "Shelf B",
    items: items.map((i) => ({
      id: i.id,
      profileId: i.profileId,
      variant: i.variant,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      shippingShare: i.shippingShare,
      discountShare: i.discountShare,
    })),
  };
  edit(input as never);
  return input as PurchaseUpdateInput;
}
const spoolRows = (ids: number[]) => ids.map((id) => db().select().from(schema.spools).where(eq(schema.spools.id, id)).get());
const spoolsOfItem = (itemId: number) => db().select().from(schema.spools).where(eq(schema.spools.purchaseItemId, itemId)).all();
const eventsOf = (spoolId: number) => db().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spoolId)).all();
const indexOf = (profileId: number) =>
  (getSqlite().prepare("SELECT content FROM search_index WHERE profile_id = ?").get(profileId) as { content: string } | undefined)
    ?.content ?? "";
/** Makes a spool "touched" in one of the ways the rule names. */
const touch = (spoolId: number) => updateSpool(spoolId, { status: "open", remainingG: 400, remainingOrigin: "measured" } as never);

describe("spoolIsTouched", () => {
  const pristine: Parameters<typeof spoolIsTouched>[0] = {
    status: "sealed",
    remainingG: null,
    openedAt: null,
    lastMeasuredAt: null,
    notes: null,
    storageMethod: null,
    moistureState: null,
  };
  it("a spool exactly as the purchase made it is untouched", () => {
    expect(spoolIsTouched(pristine, 0)).toBe(false);
  });
  const triggers: [string, Partial<typeof pristine>, number][] = [
    ["status", { status: "open" }, 0],
    ["a remaining value", { remainingG: 0 }, 0],
    ["an opening date", { openedAt: "2026-12-03" }, 0],
    ["a measuring date", { lastMeasuredAt: "2026-12-03" }, 0],
    ["an event", {}, 1],
    ["a note", { notes: "mine" }, 0],
    ["a storage method", { storageMethod: "box" }, 0],
    ["a moisture state", { moistureState: "dry" }, 0],
  ];
  for (const [name, over, events] of triggers)
    it(`${name} alone makes it touched`, () => {
      expect(spoolIsTouched({ ...pristine, ...over }, events)).toBe(true);
    });
});

describe("header and price edits never touch the spools", () => {
  it("a started spool keeps every field and its events, whatever the header and the price become", () => {
    const m = make(2);
    touch(m.spoolIds[0]);
    addSpoolEvent(m.spoolIds[0], { type: "note", at: "2026-12-04", note: "first use" } as never);
    const before = spoolRows(m.spoolIds);
    const eventsBefore = eventsOf(m.spoolIds[0]);

    const input = inputOf(m.purchaseId, (i) => {
      i.seller = "Other Shop";
      i.purchasedAt = "2026-11-30";
      i.orderTotal = 12345;
      i.items[0].unitPrice = 4500;
      i.items[0].variant = "matte";
    });
    const plan = applyPurchaseUpdate(m.purchaseId, input, planPurchaseUpdate(m.purchaseId, input).fingerprint);

    expect(plan.spoolsToCreate).toEqual([]);
    expect(plan.spoolsToDelete).toEqual([]);
    expect(spoolRows(m.spoolIds)).toEqual(before);
    expect(eventsOf(m.spoolIds[0])).toEqual(eventsBefore);
    const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!;
    expect([p.seller, p.purchasedAt, p.orderTotal]).toEqual(["Other Shop", "2026-11-30", 12345]);
    const item = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.id, m.itemId)).get()!;
    expect([item.unitPrice, item.variant]).toEqual([4500, "matte"]);
    expect(indexOf(m.profileId)).toContain("Other Shop"); // the search index follows the seller and the variant
    expect(indexOf(m.profileId)).toContain("matte");
  });

  it("the plan names the header changes and only those", () => {
    const m = make(1);
    const plan = planPurchaseUpdate(
      m.purchaseId,
      inputOf(m.purchaseId, (i) => {
        i.seller = "New Seller";
      }),
    );
    expect(plan.header).toEqual([{ field: "seller", before: m.seller, after: "New Seller" }]);
    expect(plan.items).toEqual([]);
    expect(plan.blocked).toEqual([]);
  });

  it("an update without any change plans nothing", () => {
    const m = make(2);
    const plan = planPurchaseUpdate(m.purchaseId, inputOf(m.purchaseId));
    expect([plan.header, plan.items, plan.spoolsToCreate, plan.spoolsToDelete, plan.spoolsToMove, plan.blocked]).toEqual([
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
  });
});

describe("quantity", () => {
  it("an increase creates new sealed spools with new codes, receivedAt and location; the old ones stay", () => {
    const m = make(2);
    const before = spoolRows(m.spoolIds);
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].quantity = 4;
    });
    const plan = applyPurchaseUpdate(m.purchaseId, input, planPurchaseUpdate(m.purchaseId, input).fingerprint);

    expect(plan.spoolsToCreate).toEqual([{ index: 0, itemId: m.itemId, profileId: m.profileId, count: 2 }]);
    const all = spoolsOfItem(m.itemId);
    expect(all).toHaveLength(4);
    const added = all.filter((s) => !m.spoolIds.includes(s.id));
    expect(added.map((s) => [s.status, s.remainingG, s.receivedAt, s.location, s.initialWeightG])).toEqual([
      ["sealed", null, "2026-12-09", "Shelf B", 1000],
      ["sealed", null, "2026-12-09", "Shelf B", 1000],
    ]);
    expect(new Set([...m.codes, ...added.map((s) => s.code)]).size).toBe(4);
    expect(spoolRows(m.spoolIds)).toEqual(before);
  });

  it("a decrease deletes the most recently created untouched spools, even if older ones are untouched too", () => {
    const m = make(4);
    touch(m.spoolIds[3]); // the newest is touched: it must stay, the next newest untouched ones go
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].quantity = 2;
    });
    const plan = planPurchaseUpdate(m.purchaseId, input);
    expect(plan.spoolsToDelete.map((d) => d.code)).toEqual([m.codes[2], m.codes[1]]);
    applyPurchaseUpdate(m.purchaseId, input, plan.fingerprint);
    expect(spoolsOfItem(m.itemId).map((s) => s.code)).toEqual([m.codes[0], m.codes[3]]);
  });

  it("a decrease below what the untouched spools allow is blocked: the plan says why, the apply refuses, nothing changes", () => {
    const m = make(3);
    touch(m.spoolIds[0]);
    touch(m.spoolIds[1]);
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].quantity = 1;
      i.seller = "Changed";
    });
    const plan = planPurchaseUpdate(m.purchaseId, input);
    expect(plan.blocked).toEqual([{ reason: "quantity", itemId: m.itemId, spoolCodes: [m.codes[0], m.codes[1]], minQuantity: 2 }]);
    expect(() => applyPurchaseUpdate(m.purchaseId, input, plan.fingerprint)).toThrow(AppError);
    expect(spoolsOfItem(m.itemId)).toHaveLength(3);
    expect(db().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!.seller).toBe(m.seller);
  });
});

describe("product change", () => {
  it("an item whose spools are all untouched moves with its spools; the starting weight follows the new net weight; both profiles are reindexed", () => {
    const m = make(2, { netWeightG: 750 });
    const target = fresh(1000);
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].profileId = target;
    });
    const plan = planPurchaseUpdate(m.purchaseId, input);
    expect(plan.spoolsToMove.map((s) => [s.code, s.fromProfileId, s.toProfileId, s.initialWeightG])).toEqual([
      [m.codes[0], m.profileId, target, 1000],
      [m.codes[1], m.profileId, target, 1000],
    ]);
    applyPurchaseUpdate(m.purchaseId, input, plan.fingerprint);

    for (const s of spoolsOfItem(m.itemId)) expect([s.profileId, s.initialWeightG]).toEqual([target, 1000]);
    expect(indexOf(target)).toContain(m.codes[0]);
    expect(indexOf(m.profileId)).not.toContain(m.codes[0]);
    expect(indexOf(m.profileId)).not.toContain(m.seller); // the old product no longer lists this purchase
    expect(indexOf(target)).toContain(m.seller);
  });

  it("a starting weight that was set by hand is kept on a product change", () => {
    const m = make(1, { netWeightG: 750 });
    db().update(schema.spools).set({ initialWeightG: 900 }).where(eq(schema.spools.id, m.spoolIds[0])).run();
    const target = fresh(1000);
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].profileId = target;
    });
    applyPurchaseUpdate(m.purchaseId, input, planPurchaseUpdate(m.purchaseId, input).fingerprint);
    expect(spoolRows(m.spoolIds)[0]!.initialWeightG).toBe(900);
  });

  it("is blocked when any spool of the item is touched, and a touched spool is never moved", () => {
    const m = make(3);
    touch(m.spoolIds[1]);
    const target = fresh();
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].profileId = target;
    });
    const plan = planPurchaseUpdate(m.purchaseId, input);
    expect(plan.blocked).toEqual([{ reason: "product", itemId: m.itemId, spoolCodes: [m.codes[1]] }]);
    expect(() => applyPurchaseUpdate(m.purchaseId, input, plan.fingerprint)).toThrow(AppError);
    expect(spoolsOfItem(m.itemId).every((s) => s.profileId === m.profileId)).toBe(true);
  });
});

describe("adding and removing items", () => {
  it("a new item creates its spools; removing an untouched item deletes its spools and the item", () => {
    const m = make(2);
    const extra = fresh();
    const input = inputOf(m.purchaseId, (i) => {
      i.items.push({ id: null, profileId: extra, variant: null, quantity: 3, unitPrice: 100, shippingShare: null, discountShare: null });
    });
    applyPurchaseUpdate(m.purchaseId, input, planPurchaseUpdate(m.purchaseId, input).fingerprint);
    const items = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, m.purchaseId)).all();
    expect(items).toHaveLength(2);
    const added = items.find((i) => i.profileId === extra)!;
    expect(spoolsOfItem(added.id)).toHaveLength(3);

    const removal = inputOf(m.purchaseId, (i) => {
      i.items = i.items.filter((x) => x.profileId !== m.profileId);
    });
    const plan = planPurchaseUpdate(m.purchaseId, removal);
    expect(plan.spoolsToDelete.map((d) => d.code)).toEqual(m.codes);
    applyPurchaseUpdate(m.purchaseId, removal, plan.fingerprint);
    expect(spoolsOfItem(m.itemId)).toHaveLength(0);
    expect(db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.id, m.itemId)).get()).toBeUndefined();
    expect(indexOf(m.profileId)).not.toContain(m.codes[0]);
  });

  it("removing an item with a touched spool is blocked; the last item cannot be removed at all", () => {
    const m = make(2);
    touch(m.spoolIds[0]);
    const extra = fresh();
    const withExtra = inputOf(m.purchaseId, (i) => {
      i.items.push({ id: null, profileId: extra, variant: null, quantity: 1, unitPrice: null, shippingShare: null, discountShare: null });
    });
    applyPurchaseUpdate(m.purchaseId, withExtra, planPurchaseUpdate(m.purchaseId, withExtra).fingerprint);

    const drop = inputOf(m.purchaseId, (i) => {
      i.items = i.items.filter((x) => x.profileId !== m.profileId);
    });
    const plan = planPurchaseUpdate(m.purchaseId, drop);
    expect(plan.blocked).toEqual([{ reason: "remove", itemId: m.itemId, spoolCodes: [m.codes[0]] }]);
    expect(() => applyPurchaseUpdate(m.purchaseId, drop, plan.fingerprint)).toThrow(AppError);

    expect(() =>
      planPurchaseUpdate(
        m.purchaseId,
        inputOf(m.purchaseId, (i) => (i.items = [])),
      ),
    ).toThrow(); // at least one item
  });

  it("an item id that does not belong to the purchase, or is listed twice, is refused", () => {
    const m = make(1);
    const other = make(1);
    expect(() =>
      planPurchaseUpdate(
        m.purchaseId,
        inputOf(m.purchaseId, (i) => (i.items[0].id = other.itemId)),
      ),
    ).toThrow(AppError);
    expect(() =>
      planPurchaseUpdate(
        m.purchaseId,
        inputOf(m.purchaseId, (i) => i.items.push({ ...i.items[0] })),
      ),
    ).toThrow(AppError);
    expect(() => planPurchaseUpdate(999999, inputOf(m.purchaseId))).toThrow(AppError);
  });
});

describe("costs and warnings", () => {
  it("the plan carries the cost per spool and the total, before and after, from spoolCost", () => {
    const m = make(2); // 5000 + 600 / 2 shipping
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].unitPrice = 4000;
      i.shippingTotal = 1000;
    });
    const plan = planPurchaseUpdate(m.purchaseId, input);
    expect(plan.costBefore.perItem[0].effective).toBe(5300);
    expect(plan.costBefore.total).toBe(10600);
    expect(plan.costAfter.perItem[0].effective).toBe(4500);
    expect(plan.costAfter.total).toBe(9000);
    // the same number the purchases page shows
    const row = db().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.id, m.itemId)).get()!;
    const p = db().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!;
    expect(spoolCost(row, p, [row]).effective).toBe(plan.costBefore.perItem[0].effective);
  });

  it("an unknown price makes the total unknown (not zero)", () => {
    const m = make(1);
    const plan = planPurchaseUpdate(
      m.purchaseId,
      inputOf(m.purchaseId, (i) => (i.items[0].unitPrice = null)),
    );
    expect(plan.costAfter.total).toBeNull();
  });

  it("warns about a stored row in another currency (the label changes, the amounts are not converted) and about a total that differs", () => {
    const m = make(2);
    make(1); // a second purchase in HUF: with one EUR row alone the starting value would be EUR
    // a row from before the system currency: stored in EUR while the system currency is HUF
    getDb().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.id, m.purchaseId)).run();
    const plan = planPurchaseUpdate(
      m.purchaseId,
      inputOf(m.purchaseId, (i) => {
        i.currency = "HUF"; // the form submits the system currency, the row is still stored in EUR
        i.orderTotal = 1;
      }),
    );
    expect(plan.warnings.map((w) => w.key)).toEqual(["purchase.update.warn.currency", "purchase.update.warn.total"]);
  });

  // a row stored in EUR while the system currency is HUF (a second HUF purchase keeps the system at HUF)
  const legacyEur = () => {
    const m = make(2);
    make(1);
    getDb().update(schema.purchases).set({ currency: "EUR" }).where(eq(schema.purchases.id, m.purchaseId)).run();
    return m;
  };
  const amountsOf = (purchaseId: number) =>
    getDb()
      .select()
      .from(schema.purchaseItems)
      .where(eq(schema.purchaseItems.purchaseId, purchaseId))
      .all()
      .map((i) => [i.quantity, i.unitPrice]);
  const hufInput = (purchaseId: number) =>
    inputOf(purchaseId, (i) => {
      i.currency = "HUF";
    });

  it("a row already in the system currency saves without a confirmation", () => {
    const m = make(2);
    const plan = planPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId));
    applyPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId), plan.fingerprint);
    const row = getDb().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!;
    expect(row.currency).toBe("HUF");
  });

  it("a row in another currency is not saved without the confirmation: nothing changes", () => {
    const m = legacyEur();
    const before = amountsOf(m.purchaseId);
    const plan = planPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId));
    expect(() => applyPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId), plan.fingerprint)).toThrow(AppError);
    const row = getDb().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!;
    expect(row.currency).toBe("EUR");
    expect(amountsOf(m.purchaseId)).toEqual(before);
  });

  it("with the confirmation the row takes the system currency, and the amounts are not converted", () => {
    const m = legacyEur();
    const before = amountsOf(m.purchaseId);
    const plan = planPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId));
    applyPurchaseUpdate(m.purchaseId, hufInput(m.purchaseId), plan.fingerprint, getDb(), true);
    const row = getDb().select().from(schema.purchases).where(eq(schema.purchases.id, m.purchaseId)).get()!;
    expect(row.currency).toBe("HUF");
    expect(amountsOf(m.purchaseId)).toEqual(before);
  });

  it("refuses a currency other than the system currency: the update writes the system currency only", () => {
    const m = make(2);
    expect(() =>
      planPurchaseUpdate(
        m.purchaseId,
        inputOf(m.purchaseId, (i) => {
          i.currency = "EUR";
        }),
      ),
    ).toThrow(AppError);
  });

  it("does not warn when the entered total matches the items", () => {
    const m = make(2);
    const plan = planPurchaseUpdate(
      m.purchaseId,
      inputOf(m.purchaseId, (i) => (i.orderTotal = 10600)),
    );
    expect(plan.warnings).toEqual([]);
  });
});

describe("the apply is guarded by the fingerprint, and does what the plan said", () => {
  it("a spool opened after the summary was built stops the apply, and nothing is written", () => {
    const m = make(3);
    const input = inputOf(m.purchaseId, (i) => {
      i.items[0].quantity = 1; // would delete the two newest untouched
    });
    const seen = planPurchaseUpdate(m.purchaseId, input);
    expect(seen.spoolsToDelete).toHaveLength(2);
    touch(m.spoolIds[2]); // meanwhile, on another tab
    expect(() => applyPurchaseUpdate(m.purchaseId, input, seen.fingerprint)).toThrow(/planChanged/);
    expect(spoolsOfItem(m.itemId)).toHaveLength(3);
    expect(spoolRows([m.spoolIds[2]])[0]!.status).toBe("open");
  });

  it("a header edit that landed after the summary was built also stops the apply", () => {
    const m = make(1);
    const input = inputOf(m.purchaseId, (i) => (i.seller = "Mine"));
    const seen = planPurchaseUpdate(m.purchaseId, input);
    db().update(schema.purchases).set({ notes: "someone else" }).where(eq(schema.purchases.id, m.purchaseId)).run();
    expect(() => applyPurchaseUpdate(m.purchaseId, input, seen.fingerprint)).toThrow(AppError);
  });

  it("a wrong fingerprint is refused", () => {
    const m = make(1);
    expect(() => applyPurchaseUpdate(m.purchaseId, inputOf(m.purchaseId), "0".repeat(64))).toThrow(AppError);
  });

  it("writes one audit line that sums the change up", () => {
    const m = make(2);
    const input = inputOf(m.purchaseId, (i) => (i.items[0].quantity = 3));
    applyPurchaseUpdate(m.purchaseId, input, planPurchaseUpdate(m.purchaseId, input).fingerprint);
    const rows = db().select().from(schema.auditEvents).where(eq(schema.auditEvents.entityId, m.purchaseId)).all();
    expect(rows.filter((r) => r.entity === "purchase" && r.action === "update")).toHaveLength(1);
  });

  it("what the plan promises is what happens: deleted codes, created count, moved spools (several inputs)", () => {
    const scenarios: [number, (i: { items: Record<string, unknown>[] }, other: number) => void][] = [
      [3, (i) => (i.items[0].quantity = 1)],
      [3, (i) => (i.items[0].quantity = 6)],
      [2, (i, o) => (i.items[0].profileId = o)],
      [4, (i, o) => ((i.items[0].profileId = o), (i.items[0].quantity = 2))],
      [2, (i) => (i.items = [])],
      [
        2,
        (i) => i.items.push({ id: null, profileId: 0, variant: "x", quantity: 2, unitPrice: 1, shippingShare: null, discountShare: null }),
      ],
    ];
    for (const [qty, edit] of scenarios) {
      const m = make(qty);
      const other = fresh();
      const input = inputOf(m.purchaseId, (i) => {
        edit(i as never, other);
        for (const it of i.items) if (it.profileId === 0) it.profileId = other;
      });
      if (!input.items.length) continue; // refused by the schema, covered above
      const plan = planPurchaseUpdate(m.purchaseId, input);
      const allBefore = new Set(
        db()
          .select()
          .from(schema.spools)
          .all()
          .map((s) => s.code),
      );
      applyPurchaseUpdate(m.purchaseId, input, plan.fingerprint);
      const after = db().select().from(schema.spools).all();
      const afterCodes = new Set(after.map((s) => s.code));
      expect([...allBefore].filter((c) => !afterCodes.has(c)).sort()).toEqual(plan.spoolsToDelete.map((d) => d.code).sort());
      expect(after.length - (allBefore.size - plan.spoolsToDelete.length)).toBe(plan.spoolsToCreate.reduce((a, c) => a + c.count, 0));
      for (const mv of plan.spoolsToMove) expect(after.find((s) => s.id === mv.id)!.profileId).toBe(mv.toProfileId);
    }
  });
});

describe("the codes of one save", () => {
  it("a new spool never takes the code of a spool that the same save deletes", () => {
    const a = fresh();
    const b = fresh();
    const item = (profileId: number, quantity: number) => ({
      profileId,
      variant: null,
      quantity,
      unitPrice: 5000,
      shippingShare: null,
      discountShare: null,
    });
    const made = createPurchase({
      purchasedAt: "2026-12-01",
      seller: `UpdShop${++n}`,
      orderReference: `UPD-${n}`,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [item(a, 1), item(b, 2)],
    });
    // the newest spool of the whole database is the last one of the second item: it is the one the reduction deletes
    const doomed = made.spoolCodes[2];
    // item 1 grows (a new spool is created) and item 2 shrinks (its newest spool is deleted) in the same save
    const input = inputOf(made.purchaseId, (i) => {
      i.items[0].quantity = 2;
      i.items[1].quantity = 1;
    });
    const plan = planPurchaseUpdate(made.purchaseId, input);
    expect(plan.spoolsToDelete.map((d) => d.code)).toEqual([doomed]);
    applyPurchaseUpdate(made.purchaseId, input, plan.fingerprint);
    const rows = db().select().from(schema.spools).all();
    const mine = rows.filter((s) => s.profileId === a || s.profileId === b);
    expect(mine).toHaveLength(3);
    expect(mine.map((s) => s.code)).not.toContain(doomed);
    expect(new Set(rows.map((s) => s.code)).size).toBe(rows.length);
  });
});

describe("a stored quantity above the number of spools (spools deleted one by one earlier)", () => {
  it("a reduction never deletes a touched spool, blocks when it must, and the edit page and the plan name the same lowest quantity", () => {
    const m = make(3);
    touch(m.spoolIds[0]);
    deleteSpool(m.spoolIds[2]); // 3 stored, 2 spools left: one touched, one untouched
    const view = loadPurchaseEdit(m.purchaseId)!.items[0];
    expect(view.touchedCodes).toEqual([m.codes[0]]);

    // quantity 1 needs two untouched spools to go: only one exists, so it is blocked, and the plan's lowest quantity is the page's
    const tooLow = planPurchaseUpdate(
      m.purchaseId,
      inputOf(m.purchaseId, (i) => (i.items[0].quantity = 1)),
    );
    expect(tooLow.blocked.map((b) => [b.reason, b.minQuantity])).toEqual([["quantity", view.minQuantity]]);
    expect(view.minQuantity).toBe(2);
    expect(tooLow.spoolsToDelete).toEqual([]);

    // quantity 2 is allowed: the one untouched spool goes, the touched one stays
    const ok = inputOf(m.purchaseId, (i) => (i.items[0].quantity = 2));
    const plan = planPurchaseUpdate(m.purchaseId, ok);
    expect(plan.blocked).toEqual([]);
    expect(plan.spoolsToDelete.map((d) => d.id)).toEqual([m.spoolIds[1]]);
    applyPurchaseUpdate(m.purchaseId, ok, plan.fingerprint);
    expect(spoolsOfItem(m.itemId).map((s) => s.id)).toEqual([m.spoolIds[0]]);
  });
});
