import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { exportJson, importJsonExport, importSummary } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { createPurchase, deletePurchase } from "@/server/stock";
import { profile } from "./helpers";

// The shop address in the JSON backup: the export writes it, the import reads it as an optional key (an export of the older
// shape still imports), stores only an http(s) value, and leaves it out of the duplicate identity of a purchase.
const PID = createProfile(profile({ sku: "SURL-PLA", colorName: "Surl" }));
const db = () => getDb();
const en = tFor("en");

function order(ref: string, sellerUrl: string | null) {
  return {
    purchasedAt: "2026-08-01",
    seller: `Shop ${ref}`,
    sellerUrl,
    orderReference: ref,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: 500,
    sourceKind: "manual" as const,
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId: PID, variant: null, quantity: 1, unitPrice: 500, shippingShare: null, discountShare: null }],
  } as Parameters<typeof createPurchase>[0];
}

/** The export as a plain object, with the purchase of `ref` taken out of the database (a backup restored on another machine). */
function exportWithout(ref: string) {
  const json = JSON.parse(JSON.stringify(exportJson())) as {
    purchases: { ref: number; order_reference: string | null; seller_url?: string | null }[];
  };
  const pu = json.purchases.find((p) => p.order_reference === ref)!;
  deletePurchase(pu.ref, db());
  return { json, pu };
}

const storedByRef = (ref: string) => db().select().from(schema.purchases).where(eq(schema.purchases.orderReference, ref)).all();

describe("the shop address in the JSON backup", () => {
  it("the export carries seller_url on every purchase: the address, or null", () => {
    createPurchase(order("SURL-EXP", "https://exp.example/shop"));
    createPurchase(order("SURL-EXP-NONE", null));
    const json = JSON.parse(JSON.stringify(exportJson())) as { purchases: { order_reference: string | null; seller_url: unknown }[] };
    expect(json.purchases.every((p) => "seller_url" in p)).toBe(true);
    expect(json.purchases.find((p) => p.order_reference === "SURL-EXP")!.seller_url).toBe("https://exp.example/shop");
    expect(json.purchases.find((p) => p.order_reference === "SURL-EXP-NONE")!.seller_url).toBeNull();
  });

  it("the round trip: the address written by the purchase form is on the imported row", () => {
    createPurchase(order("SURL-ROUND", "https://round.example/a?b=1"));
    const { json } = exportWithout("SURL-ROUND");
    expect(storedByRef("SURL-ROUND")).toHaveLength(0);
    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    expect(storedByRef("SURL-ROUND").map((r) => r.sellerUrl)).toEqual(["https://round.example/a?b=1"]);
  });

  it("an export of the older shape (no seller_url key) imports, with no address", () => {
    createPurchase(order("SURL-OLD", "https://old-shape.example/"));
    const { json, pu } = exportWithout("SURL-OLD");
    delete pu.seller_url;
    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    expect(storedByRef("SURL-OLD").map((r) => r.sellerUrl)).toEqual([null]);
  });

  it("a value that is not an http(s) link is imported as no address, and the purchase still comes in", () => {
    createPurchase(order("SURL-JS", "https://ok.example/"));
    const { json, pu } = exportWithout("SURL-JS");
    pu.seller_url = "javascript:alert(1)";
    const rep = importJsonExport(json, en);
    // named in the status line, never in silence (see the tests of the warning below)
    expect(rep.errors).toEqual([en("import.error.shopUrlDropped", { ref: pu.ref, max: 2048 })]);
    expect(rep.purchases).toBe(1);
    const rows = storedByRef("SURL-JS");
    expect(rows).toHaveLength(1);
    expect(rows[0].sellerUrl).toBeNull();
    expect(rows[0].orderTotal).toBe(500);
  });

  it("the import keeps an address of 2048 characters and drops one of 2049, the purchase comes in either way", () => {
    const at = "https://a.hu/" + "a".repeat(2048 - 13);
    const over = at + "a";
    expect(at.length).toBe(2048);
    expect(over.length).toBe(2049);

    createPurchase(order("SURL-LEN-AT", at));
    const kept = exportWithout("SURL-LEN-AT");
    expect(importJsonExport(kept.json).errors).toEqual([]);
    expect(storedByRef("SURL-LEN-AT").map((r) => r.sellerUrl)).toEqual([at]);

    createPurchase(order("SURL-LEN-OVER", null));
    const dropped = exportWithout("SURL-LEN-OVER");
    dropped.pu.seller_url = over;
    expect(importJsonExport(dropped.json, en).errors).toEqual([en("import.error.shopUrlDropped", { ref: dropped.pu.ref, max: 2048 })]);
    const rows = storedByRef("SURL-LEN-OVER");
    expect(rows).toHaveLength(1);
    expect(rows[0].sellerUrl).toBeNull();
    expect(rows[0].orderTotal).toBe(500);
  });

  it("a purchase imported again with another address is skipped: the stored address stays", () => {
    createPurchase(order("SURL-DUP", "https://first.example/"));
    const stored = storedByRef("SURL-DUP");
    expect(stored).toHaveLength(1);
    const json = JSON.parse(JSON.stringify(exportJson())) as { purchases: { order_reference: string | null; seller_url: string | null }[] };
    json.purchases.find((p) => p.order_reference === "SURL-DUP")!.seller_url = "https://second.example/";
    const rep = importJsonExport(json);
    expect(rep.errors).toEqual([]);
    const rows = storedByRef("SURL-DUP");
    expect(rows).toHaveLength(1);
    expect(rows[0].sellerUrl).toBe("https://first.example/");
  });
});

describe("a shop address the import does not keep is named in the status line", () => {
  it("every kind of unusable address gives one line with the purchase ref, and the purchase comes in", () => {
    const bad = [
      "javascript:alert(1)",
      "ftp://files.example/x",
      "file:///etc/hosts",
      "data:text/html,x",
      "not a link",
      "//no-scheme.example/",
    ];
    for (const [i, value] of bad.entries()) {
      const ref = `SURL-WARN-${i}`;
      createPurchase(order(ref, "https://ok.example/"));
      const { json, pu } = exportWithout(ref);
      pu.seller_url = value;
      const rep = importJsonExport(json, en);
      expect(rep.errors, value).toEqual([en("import.error.shopUrlDropped", { ref: pu.ref, max: 2048 })]);
      expect(storedByRef(ref), value).toHaveLength(1);
      expect(storedByRef(ref)[0].sellerUrl, value).toBeNull();
    }
  });

  it("a usable address, no address and an empty one give no line", () => {
    for (const [ref, value] of [
      ["SURL-QUIET-OK", "https://quiet.example/shop"],
      ["SURL-QUIET-NULL", null],
      ["SURL-QUIET-EMPTY", ""],
      ["SURL-QUIET-BLANK", "   "],
    ] as const) {
      createPurchase(order(ref, "https://ok.example/"));
      const { json, pu } = exportWithout(ref);
      pu.seller_url = value;
      expect(importJsonExport(json).errors, ref).toEqual([]);
    }
  });

  it("a purchase skipped as a duplicate gives no line: nothing was written, so nothing was dropped", () => {
    createPurchase(order("SURL-WARN-DUP", "https://first.example/"));
    const json = JSON.parse(JSON.stringify(exportJson())) as { purchases: { order_reference: string | null; seller_url: string | null }[] };
    json.purchases.find((p) => p.order_reference === "SURL-WARN-DUP")!.seller_url = "javascript:alert(1)";
    expect(importJsonExport(json).errors).toEqual([]);
    expect(storedByRef("SURL-WARN-DUP")[0].sellerUrl).toBe("https://first.example/");
  });

  it("each purchase of a file gets its own line", () => {
    createPurchase(order("SURL-MANY-A", "https://ok.example/a"));
    createPurchase(order("SURL-MANY-B", "https://ok.example/b"));
    const json = JSON.parse(JSON.stringify(exportJson())) as {
      purchases: { ref: number; order_reference: string | null; seller_url?: string | null }[];
    };
    const a = json.purchases.find((p) => p.order_reference === "SURL-MANY-A")!;
    const b = json.purchases.find((p) => p.order_reference === "SURL-MANY-B")!;
    deletePurchase(a.ref, db());
    deletePurchase(b.ref, db());
    a.seller_url = "ftp://a.example/";
    b.seller_url = "x".repeat(10);
    expect(importJsonExport(json, en).errors).toEqual([
      en("import.error.shopUrlDropped", { ref: a.ref, max: 2048 }),
      en("import.error.shopUrlDropped", { ref: b.ref, max: 2048 }),
    ]);
  });

  it("the line does not quote the address, which may carry a password or a token", () => {
    createPurchase(order("SURL-SECRET", "https://ok.example/"));
    const { json, pu } = exportWithout("SURL-SECRET");
    pu.seller_url = "ftp://user:hunter2@files.example/?token=abc123";
    const [line] = importJsonExport(json, en).errors;
    expect(line).toBeDefined();
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("abc123");
    expect(line).not.toContain("files.example");
  });

  it("the line is in the language of the caller, and the status line carries it", () => {
    createPurchase(order("SURL-LANG", "https://ok.example/"));
    const { json, pu } = exportWithout("SURL-LANG");
    pu.seller_url = "javascript:alert(1)";
    const hu = tFor("hu");
    const rep = importJsonExport(json, hu);
    expect(rep.errors).toEqual([hu("import.error.shopUrlDropped", { ref: pu.ref, max: 2048 })]);
    expect(rep.errors[0]).toContain("Vásárlás");
    expect(rep.errors[0]).toContain("2048");
    expect(importSummary(rep, hu)).toContain(rep.errors[0]);
  });
});
