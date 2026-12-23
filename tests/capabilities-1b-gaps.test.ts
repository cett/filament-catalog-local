import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { exportJson, importJsonExport } from "@/server/export";
import { IMPORT_MAX_BYTES, importDataFile } from "@/server/export/import-file";
import { createProfile, patchPrintProfile, savePrintProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase, deletePurchase } from "@/server/stock";
import { addPrintEntry } from "@/server/stock/print-entry";
import { profile } from "./helpers";

// Test-only: the gaps that the QA of the capability entities left on its parking list, each one a real behaviour that no test
// held. Every test here was checked against a mutant of the code it pins (the mutant makes it red; the code is unchanged).

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const call = (name: string, input: unknown) => execute(getCapability(name)!, input, ctx);
type Err = { ok: false; error: { code: string; message: string } };

let seq = 0;
const newProfile = () => createProfile(profile({ sku: `GAP-${++seq}` }));
const order = (pid: number, over: Record<string, unknown> = {}) =>
  ({
    purchasedAt: "2026-08-01",
    seller: "Gap Shop",
    sellerUrl: null,
    orderReference: `GAP-ORD-${++seq}`,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: 500,
    sourceKind: "manual" as const,
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId: pid, variant: null, quantity: 1, unitPrice: 500, shippingShare: null, discountShare: null }],
    ...over,
  }) as Parameters<typeof createPurchase>[0];

describe("purchase_update_apply: a purchase in another currency needs confirm_currency", () => {
  it("is refused without it (the default is no), and goes through with it", async () => {
    setSetting("system_currency", "USD");
    const pid = newProfile();
    const { purchaseId } = createPurchase(order(pid, { currency: "USD" }));
    const item = getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).get()!;
    // the system currency is now another one: the replacement is priced in it, the stored purchase is in USD
    setSetting("system_currency", "HUF");
    const input = {
      purchase_id: purchaseId,
      purchased_at: "2026-08-01",
      seller: "Gap Shop",
      seller_url: null,
      order_reference: null,
      shipping_total: null,
      discount_total: null,
      order_total: 500,
      notes: null,
      received_at: null,
      location: null,
      items: [{ id: item.id, profile_id: pid, variant: null, quantity: 1, unit_price: 500, shipping_share: null, discount_share: null }],
    };
    const pv = await call("purchase_update_preview", input);
    expect(pv.ok).toBe(true);
    const fingerprint = (pv as { ok: true; value: { fingerprint: string } }).value.fingerprint;
    const currencyOf = () => getDb().select().from(schema.purchases).where(eq(schema.purchases.id, purchaseId)).get()!.currency;

    const refused = await call("purchase_update_apply", { ...input, fingerprint });
    expect(refused.ok).toBe(false);
    expect((refused as Err).error.code).toBe("rule_violation");
    expect(currencyOf()).toBe("USD");

    const refusedFalse = await call("purchase_update_apply", { ...input, fingerprint, confirm_currency: false });
    expect((refusedFalse as Err).error.code).toBe("rule_violation");
    expect(currencyOf()).toBe("USD");

    const done = await call("purchase_update_apply", { ...input, fingerprint, confirm_currency: true });
    expect(done.ok).toBe(true);
    expect(currencyOf()).toBe("HUF");
  });
});

describe("the print profile update is logged", () => {
  it("one audit line for the create and one for the update, both on the profile", () => {
    const pid = newProfile();
    savePrintProfile(pid, { name: "Gap print profile", settings: {}, origin: "own", notes: null } as never);
    const printProfileId = getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.profileId, pid)).get()!.id;
    const lines = () =>
      getDb()
        .select()
        .from(schema.auditEvents)
        .where(eq(schema.auditEvents.entityId, pid))
        .all()
        .filter((a) => a.action === "print-profile");
    expect(lines()).toHaveLength(1);
    patchPrintProfile(pid, printProfileId, { name: "Gap print profile v2" });
    const after = lines();
    expect(after).toHaveLength(2);
    expect(after.at(-1)!.summary).toBe("Print profile saved: Gap print profile v2");
  });
});

describe("profile_source_add: the field names are trimmed and the empty ones dropped", () => {
  it("stores only the real names", async () => {
    const pid = newProfile();
    const r = await call("profile_source_add", {
      profile_id: pid,
      title: "Gap source",
      source_type: "own",
      fields: ["  diameter_mm ", "", "   ", "density"],
    });
    expect(r.ok).toBe(true);
    const row = getDb().select().from(schema.sources).where(eq(schema.sources.profileId, pid)).get()!;
    expect(row.fields).toEqual(["diameter_mm", "density"]);
  });
});

describe("the import file", () => {
  it("an empty file is the 'no file' refusal, not an unreadable one", async () => {
    const t = tFor("en");
    expect(importDataFile("none.json", Buffer.alloc(0), t)).toEqual({ ok: false, refusal: "no_file" });
    const r = await call("data_import", { file_name: "none.json", content: "", confirm: true });
    expect(r.ok).toBe(false);
    expect((r as Err).error.message).toBe(t("common.noFile"));
    expect((r as Err).error.message).not.toBe(t("data.import.unreadable"));
  });

  it("the size limit is 20 MiB, written out: one byte over is refused, the limit itself is read", () => {
    const t = tFor("en");
    expect(IMPORT_MAX_BYTES).toBe(20 * 1024 * 1024);
    expect(IMPORT_MAX_BYTES).toBe(20971520);
    const over = Buffer.alloc(20971520 + 1, 0x20);
    expect(importDataFile("big.json", over, t)).toEqual({ ok: false, refusal: "too_large" });
    // a file at the limit passes the size check (it is blank text, so it is then refused as unreadable, not as too large)
    const atLimit = importDataFile("edge.json", Buffer.alloc(20971520, 0x20), t);
    expect(atLimit).toEqual({ ok: false, refusal: "unreadable" });
  });

  it("a .CSV name in capitals is read as CSV", () => {
    const t = tFor("en");
    const csv = "manufacturer,product_name,material_family\nCapsCo,Caps PLA,PLA\n";
    const r = importDataFile("PROFILES.CSV", Buffer.from(csv, "utf8"), t);
    expect(r.ok).toBe(true);
    expect((r as { ok: true; report: { created: number } }).report.created).toBe(1);
  });

  it("a shop address that is not an http(s) link is dropped, and the report names the purchase", () => {
    const pid = newProfile();
    const ref = `GAP-URL-${++seq}`;
    createPurchase(order(pid, { orderReference: ref, sellerUrl: "https://shop.example/gap" }));
    const json = JSON.parse(JSON.stringify(exportJson())) as {
      purchases: { ref: number; order_reference: string | null; seller_url?: string | null }[];
    };
    const pu = json.purchases.find((p) => p.order_reference === ref)!;
    deletePurchase(pu.ref);
    pu.seller_url = "ftp://shop.example/gap";
    const rep = importJsonExport(json);
    expect(rep.shopUrlDropped).toEqual([pu.ref]);
    expect(rep.errors.some((e) => e.includes(`#${pu.ref}`))).toBe(true);
    const stored = getDb().select().from(schema.purchases).where(eq(schema.purchases.orderReference, ref)).all();
    expect(stored.map((p) => p.sellerUrl)).toEqual([null]);
  });
});

describe("equipment_printer_save: the chamber limit is its own field", () => {
  it("max_chamber_c is stored as the chamber limit and leaves the bed limit alone", async () => {
    await call("equipment_printer_clear", { confirm: true });
    const r = await call("equipment_printer_save", { name: "Gap printer", max_bed_c: 100, heated_chamber: true, max_chamber_c: 60 });
    expect(r.ok).toBe(true);
    const row = getDb().select().from(schema.printerProfiles).where(eq(schema.printerProfiles.active, true)).get()!;
    expect(row.maxChamberC).toBe(60);
    expect(row.maxBedC).toBe(100);
  });
});

describe("deletePurchase prunes the prints its spools held", () => {
  it("a print whose only events were on the purchase's spools goes with them", () => {
    const pid = newProfile();
    createPurchase(order(pid));
    const spool = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, pid)).get()!;
    const printId = addPrintEntry({ name: "Gap print", at: "2026-08-02T10:00:00.000Z", lines: [{ spoolId: spool.id, usedG: 5 }] });
    expect(getDb().select().from(schema.prints).where(eq(schema.prints.id, printId)).get()).toBeDefined();
    const item = getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.id, spool.purchaseItemId!)).get()!;
    deletePurchase(item.purchaseId);
    expect(getDb().select().from(schema.spools).where(eq(schema.spools.id, spool.id)).get()).toBeUndefined();
    expect(getDb().select().from(schema.prints).where(eq(schema.prints.id, printId)).get()).toBeUndefined();
  });
});
