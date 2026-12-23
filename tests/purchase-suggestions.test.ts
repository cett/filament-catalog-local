import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { sellerKey } from "@/lib/seller-key";
import { createProfile } from "@/server/profiles";
import { createPurchase, listPurchaseSuggestions } from "@/server/stock";
import { profile } from "./helpers";

// The suggestions of the purchase form. Every test names its own sellers and locations with its own prefix, and this file
// shares one database, so each assertion looks only at its own names. The 200 cap has a file of its own (purchase-suggestions-cap).
const db = () => getDb();
const PID = createProfile(profile({ brand: "SugFil", manufacturer: "SugFil", productName: "Sug PLA", sku: "SUG-PLA-1" }));

/** A purchase row written straight into the table (no items): the spelling and the URL are exactly the given ones. */
function row(seller: string | null, over: Partial<typeof schema.purchases.$inferInsert> = {}): void {
  db()
    .insert(schema.purchases)
    .values({ seller, currency: "HUF", sourceKind: "manual", ...over })
    .run();
}

/** A purchase of one spool at `location` (the spool carries the location, as the form writes it). */
function bought(location: string | null, opts: { seller?: string; isDemo?: boolean } = {}): void {
  createPurchase(
    {
      purchasedAt: "2026-05-01",
      seller: opts.seller ?? "SugLoc Shop",
      orderReference: null,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location,
      items: [{ profileId: PID, variant: null, quantity: 1, unitPrice: null, shippingShare: null, discountShare: null }],
    },
    { isDemo: opts.isDemo ?? false },
  );
}

describe("listPurchaseSuggestions: sellers", () => {
  it("gives one entry per spelling family, in the spelling used most often", () => {
    row("SugF Prusa");
    row("sugf prusa ");
    row("SugF PRUSA");
    row("SugF PRUSA");
    const { sellers } = listPurchaseSuggestions();
    const family = sellers.filter((s) => s.toLocaleLowerCase("hu") === "sugf prusa");
    expect(family).toEqual(["SugF PRUSA"]);
  });

  it("orders by the number of rows using the name, then alphabetically", () => {
    row("SugO Beta");
    row("SugO Alfa");
    row("SugO Alfa");
    row("SugO Gamma");
    row("SugO Gamma");
    const mine = listPurchaseSuggestions().sellers.filter((s) => s.startsWith("SugO "));
    expect(mine).toEqual(["SugO Alfa", "SugO Gamma", "SugO Beta"]);
  });

  it("leaves out the demo purchases", () => {
    row("SugDemo Only", { isDemo: true });
    row("SugDemo Real");
    const { sellers } = listPurchaseSuggestions();
    expect(sellers).not.toContain("SugDemo Only");
    expect(sellers).toContain("SugDemo Real");
  });

  it("leaves out null, empty and whitespace-only names", () => {
    row(null);
    row("");
    row("   ");
    const { sellers, locations } = listPurchaseSuggestions();
    expect(sellers.every((s) => s !== "" && s === s.trim())).toBe(true);
    expect(locations.every((s) => s !== "" && s === s.trim())).toBe(true);
  });

  it("returns the text unchanged: quotes, angle brackets and ampersands", () => {
    const weird = 'SugQ "Bolt" <b>&amp;</b>';
    row(weird);
    bought('SugQ Polc "A" <i> & B');
    const s = listPurchaseSuggestions();
    expect(s.sellers).toContain(weird);
    expect(s.locations).toContain('SugQ Polc "A" <i> & B');
  });
});

describe("listPurchaseSuggestions: locations", () => {
  it("folds the spellings of a location and drops the demo spools", () => {
    bought("SugL Polc");
    bought("sugl polc");
    bought("SugL Polc");
    bought("SugL Demo Polc", { isDemo: true });
    const { locations } = listPurchaseSuggestions();
    expect(locations.filter((s) => s.toLocaleLowerCase("hu") === "sugl polc")).toEqual(["SugL Polc"]);
    expect(locations).not.toContain("SugL Demo Polc");
  });
});

describe("listPurchaseSuggestions: sellerUrls", () => {
  it("takes the URL of the latest purchase of the seller", () => {
    row("SugU1 Shop", { purchasedAt: "2026-01-01", sellerUrl: "https://old.example/a" });
    row("SugU1 Shop", { purchasedAt: "2026-06-01", sellerUrl: "https://new.example/b" });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU1 Shop")]).toBe("https://new.example/b");
  });

  it("a newer purchase without a URL does not hide an older URL", () => {
    row("SugU2 Shop", { purchasedAt: "2026-01-01", sellerUrl: "https://kept.example/" });
    row("SugU2 Shop", { purchasedAt: "2026-12-01", sellerUrl: null });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU2 Shop")]).toBe("https://kept.example/");
  });

  it("a seller with no URL has no key", () => {
    row("SugU3 Shop", { purchasedAt: "2026-02-01", sellerUrl: null });
    expect(Object.hasOwn(listPurchaseSuggestions().sellerUrls, sellerKey("SugU3 Shop"))).toBe(false);
  });

  it("two spellings of one seller share one key", () => {
    row("SugU4 Shop", { purchasedAt: "2026-01-01", sellerUrl: "https://first.example/" });
    row("  sugu4 shop", { purchasedAt: "2026-02-01", sellerUrl: "https://second.example/" });
    expect(sellerKey("SugU4 Shop")).toBe(sellerKey("  sugu4 shop"));
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU4 Shop")]).toBe("https://second.example/");
  });

  it("a null purchase date sorts last, even with the higher id", () => {
    row("SugU5 Shop", { purchasedAt: "2026-03-01", sellerUrl: "https://dated.example/" });
    row("SugU5 Shop", { purchasedAt: null, sellerUrl: "https://undated.example/" });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU5 Shop")]).toBe("https://dated.example/");
  });

  // The rule of "the latest": the purchase date first, a missing date last, the id only to break a tie. In the first two cases the
  // row that should win has the LOWER id, so a rule that looked at the id alone would give the other answer.
  it("the newer date wins against the newer id", () => {
    row("SugU7 Shop", { purchasedAt: "2026-09-01", sellerUrl: "https://newer-date.example/" });
    row("SugU7 Shop", { purchasedAt: "2026-02-01", sellerUrl: "https://newer-id.example/" });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU7 Shop")]).toBe("https://newer-date.example/");
  });

  it("a purchase without a date loses against a dated one, whatever its id", () => {
    row("SugU8 Shop", { purchasedAt: "2026-01-15", sellerUrl: "https://dated-low-id.example/" });
    row("SugU8 Shop", { purchasedAt: null, sellerUrl: "https://undated-high-id.example/" });
    row("SugU8 Shop", { purchasedAt: null, sellerUrl: "https://undated-higher-id.example/" });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU8 Shop")]).toBe("https://dated-low-id.example/");
  });

  it("on the same date the newer id wins", () => {
    row("SugU9 Shop", { purchasedAt: "2026-07-01", sellerUrl: "https://same-date-first.example/" });
    row("SugU9 Shop", { purchasedAt: "2026-07-01", sellerUrl: "https://same-date-second.example/" });
    expect(listPurchaseSuggestions().sellerUrls[sellerKey("SugU9 Shop")]).toBe("https://same-date-second.example/");
  });

  it("a demo purchase's URL is not offered", () => {
    row("SugU6 Shop", { isDemo: true, sellerUrl: "https://demo.example/" });
    expect(Object.hasOwn(listPurchaseSuggestions().sellerUrls, sellerKey("SugU6 Shop"))).toBe(false);
  });

  it("a seller named like an Object.prototype member gets its own key", () => {
    row("constructor", { purchasedAt: "2026-04-01", sellerUrl: "https://ctor.example/" });
    const urls = listPurchaseSuggestions().sellerUrls;
    expect(Object.hasOwn(urls, "constructor")).toBe(true);
    expect(urls.constructor).toBe("https://ctor.example/");
  });
});
