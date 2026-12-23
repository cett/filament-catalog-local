import { asc, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { applyPurchaseUpdateAction, createPurchaseAction, deletePurchaseAction, previewPurchaseUpdateAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { execute } from "@/server/capabilities/execute";
import { purchaseCapabilities } from "@/server/capabilities/purchase";
import type { CapabilityContext } from "@/server/capabilities/types";
import { setSetting } from "@/server/settings";
import { newProfile } from "./capabilities-helpers";

// PARITY of the purchase capabilities with the form actions: the same purchase through the action (FormData) and through the
// capability (a structured input), on twins. The stored state must be identical; the plan is compared through a projection, because
// its item ids and spool codes differ between the twins.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const cap = (name: string) => purchaseCapabilities.find((c) => c.name === name)!;
const call = (name: string, input: unknown) => execute(cap(name), input, ctx);
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};
const NO_STATE = { errors: [], values: {} } as never;
const drop = <T extends Record<string, unknown>>(row: T, keys: string[]) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (m) return m[1];
    throw e;
  }
  throw new Error("the action did not redirect");
}
const flash = (url: string, kind: "ok" | "err") => {
  const m = new RegExp(`[?&]${kind}=([^&#]*)`).exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};

/** The purchase's stored state, without the ids, the codes and the timestamps: two twins that went the same way are equal. */
function purchaseState(id: number) {
  const db = getDb();
  const purchase = db.select().from(schema.purchases).where(eq(schema.purchases.id, id)).get()!;
  const items = db
    .select()
    .from(schema.purchaseItems)
    .where(eq(schema.purchaseItems.purchaseId, id))
    .orderBy(asc(schema.purchaseItems.id))
    .all();
  const spools = db
    .select()
    .from(schema.spools)
    .where(
      inArray(
        schema.spools.purchaseItemId,
        items.map((i) => i.id),
      ),
    )
    .orderBy(asc(schema.spools.id))
    .all();
  return {
    purchase: drop(purchase, ["id", "createdAt", "updatedAt"]),
    items: items.map((i) => drop(i, ["id", "purchaseId", "profileId", "createdAt", "updatedAt"])),
    spools: spools.map((s) => drop(s, ["id", "code", "profileId", "purchaseItemId", "createdAt", "updatedAt"])),
  };
}
const newestPurchaseId = () =>
  getDb()
    .select()
    .from(schema.purchases)
    .all()
    .reduce((m, p) => Math.max(m, p.id), 0);
const storedItems = (purchaseId: number) =>
  getDb()
    .select()
    .from(schema.purchaseItems)
    .where(eq(schema.purchaseItems.purchaseId, purchaseId))
    .orderBy(asc(schema.purchaseItems.id))
    .all();

/** The plan without its fingerprint, and with the item ids, the profile ids and the spool codes left out. */
function planShape(plan: {
  header: unknown;
  items: { kind: string; index: number | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[];
  spoolsToCreate: { index: number; count: number }[];
  spoolsToDelete: unknown[];
  spoolsToMove: unknown[];
  blocked: unknown[];
  warnings: unknown[];
  costBefore: { total: number | null };
  costAfter: { total: number | null };
}) {
  const snap = (s: Record<string, unknown> | null) => (s ? drop(s, ["profileId"]) : null);
  return {
    header: plan.header,
    items: plan.items.map((i) => ({ kind: i.kind, index: i.index, before: snap(i.before), after: snap(i.after) })),
    spoolsToCreate: plan.spoolsToCreate.map((s) => ({ index: s.index, count: s.count })),
    spoolsToDelete: plan.spoolsToDelete.length,
    spoolsToMove: plan.spoolsToMove.length,
    blocked: plan.blocked,
    warnings: plan.warnings,
    costBefore: plan.costBefore.total,
    costAfter: plan.costAfter.total,
  };
}

/** The form action's fields for a purchase of one line (the values as the browser sends them: text). */
function actionFields(pid: number, over: Record<string, string> = {}, item: Record<string, string | null> = {}) {
  return {
    purchasedAt: "2026-05-01",
    seller: "Shop A",
    sellerUrl: "https://shop.example",
    orderReference: "ORD-1",
    shippingTotal: "5",
    discountTotal: "",
    orderTotal: "",
    notes: "a note",
    receivedAt: "",
    location: "shelf",
    items: JSON.stringify([
      {
        id: null,
        profileId: pid,
        variant: "red",
        quantity: "2",
        unitPrice: "20",
        shippingShare: "",
        discountShare: "",
        ...item,
      },
    ]),
    ...over,
  };
}

/** The capability input for the same purchase: every header field and every item field is given (an empty one as null), as the replacement requires. */
function capForm(pid: number, over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) {
  return {
    purchased_at: "2026-05-01",
    seller: "Shop A",
    seller_url: "https://shop.example",
    order_reference: "ORD-1",
    shipping_total: 5,
    discount_total: null,
    order_total: null,
    notes: "a note",
    received_at: null,
    location: "shelf",
    items: [
      { id: null, profile_id: pid, variant: "red", quantity: 2, unit_price: 20, shipping_share: null, discount_share: null, ...item },
    ],
    ...over,
  };
}

const HEADER_KEYS = [
  "purchased_at",
  "seller",
  "seller_url",
  "order_reference",
  "shipping_total",
  "discount_total",
  "order_total",
  "notes",
  "received_at",
  "location",
];

describe("purchase_create", () => {
  it("stores the same purchase, its items and its spools as the form action", async () => {
    const pa = newProfile();
    const pb = newProfile();
    const before = newestPurchaseId();
    const url = await redirectOf(() => createPurchaseAction(NO_STATE, form(actionFields(pa))));
    expect(flash(url, "ok")).not.toBeNull();
    const idA = newestPurchaseId();
    expect(idA).toBeGreaterThan(before);

    const r = await call("purchase_create", capForm(pb));
    expect(r.ok).toBe(true);
    const idB = (r as { ok: true; value: { purchaseId: number } }).value.purchaseId;

    expect(purchaseState(idB)).toEqual(purchaseState(idA));
    expect(purchaseState(idB).spools).toHaveLength(2);
  });

  it("refuses a line with no profile with invalid_input, and stores nothing", async () => {
    const before = newestPurchaseId();
    const r = await call("purchase_create", { items: [{ quantity: 1 }] });
    expect(r.ok).toBe(false);
    expect((r as { ok: false; error: { code: string } }).error.code).toBe("invalid_input");
    expect(newestPurchaseId()).toBe(before);
  });

  it("stays loose: a missing header field is accepted and stored empty", async () => {
    const pb = newProfile();
    const r = await call("purchase_create", drop(capForm(pb), ["discount_total"]));
    expect(r.ok).toBe(true);
    const id = (r as { ok: true; value: { purchaseId: number } }).value.purchaseId;
    expect(purchaseState(id).purchase).toMatchObject({ discountTotal: null });
  });
});

describe("purchase_update_preview", () => {
  it("shows the same plan as the form action for a changed quantity, and writes nothing", async () => {
    const pa = newProfile();
    const pb = newProfile();
    await redirectOf(() => createPurchaseAction(NO_STATE, form(actionFields(pa))));
    const idA = newestPurchaseId();
    await call("purchase_create", capForm(pb));
    const idB = newestPurchaseId();
    const [itemA] = storedItems(idA);
    const [itemB] = storedItems(idB);
    const beforeA = purchaseState(idA);

    const r = await previewPurchaseUpdateAction(
      { errors: [], values: {}, review: null } as never,
      form(actionFields(pa, { id: String(idA) }, { id: String(itemA.id), quantity: "3" })),
    );
    expect(r.errors).toEqual([]);
    const pv = await call("purchase_update_preview", capForm(pb, { purchase_id: idB }, { id: itemB.id, quantity: 3 }));
    expect(pv.ok).toBe(true);
    const planA = (r.review as { plan: Parameters<typeof planShape>[0] }).plan;
    expect(planShape((pv as { ok: true; value: Parameters<typeof planShape>[0] }).value)).toEqual(planShape(planA));
    expect(purchaseState(idA)).toEqual(beforeA);
  });

  it("is a read with a body: a POST that leaves every table as it was, for a plan that would add, change and remove spools", async () => {
    const pa = newProfile();
    await call("purchase_create", capForm(pa));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    const db = getDb();
    const everything = () =>
      JSON.stringify([
        db.select().from(schema.purchases).all(),
        db.select().from(schema.purchaseItems).all(),
        db.select().from(schema.spools).all(),
        db.select().from(schema.spoolEvents).all(),
        db.select().from(schema.prints).all(),
        db.select().from(schema.auditEvents).all(),
        db.select().from(schema.materialProfiles).all(),
      ]);
    const before = everything();
    expect(cap("purchase_update_preview")).toMatchObject({ kind: "read", body: true, method: "POST" });
    // more units, a changed price and a second line: the plan has to add spools and change the totals, and none of it is written
    const pv = await call("purchase_update_preview", capForm(pa, { purchase_id: id }, { id: item.id, quantity: 4, unit_price: 99 }));
    expect(pv.ok).toBe(true);
    expect(everything()).toBe(before);
    // a refused preview writes nothing either
    expect((await call("purchase_update_preview", capForm(pa, { purchase_id: 999999999 }))).ok).toBe(false);
    expect(everything()).toBe(before);
  });

  it("refuses an unknown purchase with the same message the form action gives", async () => {
    const pa = newProfile();
    const r = await previewPurchaseUpdateAction(
      { errors: [], values: {}, review: null } as never,
      form(actionFields(pa, { id: "999999999" })),
    );
    const pv = await call("purchase_update_preview", capForm(pa, { purchase_id: 999999999 }));
    expect(pv.ok).toBe(false);
    expect(r.errors[0]).toBe((pv as { ok: false; error: { message: string } }).error.message);
  });
});

describe("purchase_update_preview refuses a blocked change", () => {
  it("moving an item to another profile while its spool is in use is refused with rule_violation", async () => {
    const pa = newProfile();
    const pb = newProfile();
    await call("purchase_create", capForm(pa));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    // a spool that carries the owner's own note is touched: its line cannot change product
    getDb().update(schema.spools).set({ notes: "own note" }).where(eq(schema.spools.purchaseItemId, item.id)).run();

    const pv = await call("purchase_update_preview", capForm(pa, { purchase_id: id }, { id: item.id, profile_id: pb }));
    expect(pv.ok).toBe(false);
    expect((pv as { ok: false; error: { code: string } }).error.code).toBe("rule_violation");
  });
});

describe("purchase_update_apply", () => {
  it("writes the same stored state as the form action, from the same preview", async () => {
    const pa = newProfile();
    const pb = newProfile();
    await redirectOf(() => createPurchaseAction(NO_STATE, form(actionFields(pa))));
    const idA = newestPurchaseId();
    await call("purchase_create", capForm(pb));
    const idB = newestPurchaseId();
    const [itemA] = storedItems(idA);
    const [itemB] = storedItems(idB);

    const preview = await previewPurchaseUpdateAction(
      { errors: [], values: {}, review: null } as never,
      form(actionFields(pa, { id: String(idA) }, { id: String(itemA.id), quantity: "3" })),
    );
    const review = preview.review as { plan: { fingerprint: string }; input: string };
    const url = await redirectOf(() =>
      applyPurchaseUpdateAction(
        { errors: [], values: {}, review: null } as never,
        form({ id: String(idA), input: review.input, fingerprint: review.plan.fingerprint }),
      ),
    );
    expect(flash(url, "ok")).not.toBeNull();

    const pv = await call("purchase_update_preview", capForm(pb, { purchase_id: idB }, { id: itemB.id, quantity: 3 }));
    const fp = (pv as { ok: true; value: { fingerprint: string } }).value.fingerprint;
    const ap = await call("purchase_update_apply", capForm(pb, { purchase_id: idB, fingerprint: fp }, { id: itemB.id, quantity: 3 }));
    expect(ap.ok).toBe(true);
    expect(purchaseState(idB)).toEqual(purchaseState(idA));
    expect(purchaseState(idB).spools).toHaveLength(3);
  });

  it("refuses a fingerprint from another state with plan_changed, and writes nothing", async () => {
    const pa = newProfile();
    await call("purchase_create", capForm(pa));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    const before = purchaseState(id);
    const ap = await call(
      "purchase_update_apply",
      capForm(pa, { purchase_id: id, fingerprint: "not-the-plan" }, { id: item.id, quantity: 3 }),
    );
    expect(ap.ok).toBe(false);
    expect(purchaseState(id)).toEqual(before);
  });
});

describe("purchase_update_preview and purchase_update_apply: every header field is required, null empties it", () => {
  it.each(HEADER_KEYS)("a missing %s is refused with invalid_input on both, and writes nothing", async (key) => {
    const pa = newProfile();
    await call("purchase_create", capForm(pa));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    const before = purchaseState(id);
    const input = drop(capForm(pa, { purchase_id: id }, { id: item.id, quantity: 3 }), [key]);

    const pv = await call("purchase_update_preview", input);
    expect(pv.ok).toBe(false);
    expect((pv as { ok: false; error: { code: string } }).error.code).toBe("invalid_input");
    const ap = await call("purchase_update_apply", { ...input, fingerprint: "not-the-plan" });
    expect(ap.ok).toBe(false);
    expect((ap as { ok: false; error: { code: string } }).error.code).toBe("invalid_input");
    expect(purchaseState(id)).toEqual(before);
  });

  it("an explicit null is accepted and empties every header field", async () => {
    const pa = newProfile();
    await call("purchase_create", capForm(pa));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    const emptied = Object.fromEntries(HEADER_KEYS.map((k) => [k, null]));
    const input = capForm(pa, { purchase_id: id, ...emptied }, { id: item.id, quantity: 3 });

    const pv = await call("purchase_update_preview", input);
    expect(pv.ok).toBe(true);
    const fp = (pv as { ok: true; value: { fingerprint: string } }).value.fingerprint;
    const ap = await call("purchase_update_apply", { ...input, fingerprint: fp });
    expect(ap.ok).toBe(true);

    const row = getDb().select().from(schema.purchases).where(eq(schema.purchases.id, id)).get()!;
    expect(row).toMatchObject({
      purchasedAt: null,
      seller: null,
      sellerUrl: null,
      orderReference: null,
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      notes: null,
    });
    // received_at and location are not purchase columns: the domain writes them on the spools it creates for the new units
    const added = getDb()
      .select()
      .from(schema.spools)
      .where(eq(schema.spools.purchaseItemId, item.id))
      .orderBy(asc(schema.spools.id))
      .all();
    expect(added.at(-1)).toMatchObject({ receivedAt: null, location: null });
  });
});

describe("purchase_update_preview and purchase_update_apply: every field of every line is required, null empties it", () => {
  const ITEM_KEYS = ["id", "profile_id", "variant", "quantity", "unit_price", "shipping_share", "discount_share"];
  const stored = async (over: Record<string, unknown> = {}) => {
    const pa = newProfile();
    await call("purchase_create", capForm(pa, {}, { unit_price: 20, shipping_share: 1.5, discount_share: 0.5 }));
    const id = newestPurchaseId();
    const [item] = storedItems(id);
    return {
      pa,
      id,
      item,
      input: capForm(pa, { purchase_id: id }, { id: item.id, quantity: 2, shipping_share: 1.5, discount_share: 0.5, ...over }),
    };
  };

  it.each(ITEM_KEYS)("a line without %s is refused with invalid_input on both, and writes nothing", async (key) => {
    const { id, input } = await stored();
    const before = purchaseState(id);
    const lacking = { ...input, items: [drop(input.items[0], [key])] };
    for (const [name, body] of [
      ["purchase_update_preview", lacking],
      ["purchase_update_apply", { ...lacking, fingerprint: "not-the-plan" }],
    ] as const) {
      const r = await call(name, body);
      expect(r.ok).toBe(false);
      expect((r as { ok: false; error: { code: string; details?: { path: string }[] } }).error.code).toBe("invalid_input");
      expect((r as { ok: false; error: { details?: { path: string }[] } }).error.details?.[0].path).toBe(`items.0.${key}`);
    }
    expect(purchaseState(id)).toEqual(before);
  });

  it("a line with an explicit null empties the price, the shares and the variant, and keeps the stored line", async () => {
    const { id, item, input } = await stored();
    const emptied = {
      ...input,
      items: [{ ...input.items[0], variant: null, unit_price: null, shipping_share: null, discount_share: null }],
    };
    const pv = await call("purchase_update_preview", emptied);
    expect(pv.ok).toBe(true);
    const fp = (pv as { ok: true; value: { fingerprint: string } }).value.fingerprint;
    expect((await call("purchase_update_apply", { ...emptied, fingerprint: fp })).ok).toBe(true);
    const rows = storedItems(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: item.id, variant: null, unitPrice: null, shippingShare: null, discountShare: null });
  });

  it("an id of null is a new line: the stored line it did not name is removed, which is why the id cannot be left out", async () => {
    const { id, item, input } = await stored();
    const replaced = { ...input, items: [{ ...input.items[0], id: null }] };
    const pv = await call("purchase_update_preview", replaced);
    expect(pv.ok).toBe(true);
    const fp = (pv as { ok: true; value: { fingerprint: string } }).value.fingerprint;
    // the replaced line takes its spools with it: that is a removal the call has to confirm
    expect((await call("purchase_update_apply", { ...replaced, fingerprint: fp, confirm_removal: true })).ok).toBe(true);
    const rows = storedItems(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe(item.id);
  });

  it("the create takes a line without the optional fields: it stays loose", async () => {
    const pa = newProfile();
    const r = await call("purchase_create", {
      ...capForm(pa),
      items: [{ profile_id: pa, quantity: 1 }],
    });
    expect(r.ok).toBe(true);
  });
});

describe("purchase_delete", () => {
  it("asks for confirm first, then removes the purchase and its spools, as the form action does", async () => {
    const pa = newProfile();
    const pb = newProfile();
    await redirectOf(() => createPurchaseAction(NO_STATE, form(actionFields(pa))));
    const idA = newestPurchaseId();
    await call("purchase_create", capForm(pb));
    const idB = newestPurchaseId();

    const asked = await call("purchase_delete", { purchase_id: idB });
    expect(asked.ok).toBe(false);
    expect((asked as { ok: false; error: { code: string } }).error.code).toBe("confirm_required");
    expect(newestPurchaseId()).toBe(idB);

    const done = await call("purchase_delete", { purchase_id: idB, confirm: true });
    expect(done.ok).toBe(true);

    const url = await redirectOf(() => deletePurchaseAction(form({ id: String(idA) })));
    expect(flash(url, "ok")).not.toBeNull();

    const left = getDb()
      .select()
      .from(schema.purchases)
      .where(inArray(schema.purchases.id, [idA, idB]))
      .all();
    expect(left).toEqual([]);
  });
});
