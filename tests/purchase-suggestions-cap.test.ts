import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { listPurchaseSuggestions, PURCHASE_SUGGESTION_LIMIT } from "@/server/stock/purchase-suggestions";
import { profile } from "./helpers";

// The cap of the suggestions, on a database of its own: 205 distinct sellers (and 205 distinct locations), the value number k used
// by k rows. The 200 kept are the 200 most used, so the five least used (1 to 5 rows) are the ones that drop out.
describe("listPurchaseSuggestions: the cap", () => {
  const name = (k: number) => `CapS ${String(k).padStart(3, "0")}`;
  const locName = (k: number) => `CapL ${String(k).padStart(3, "0")}`;

  it("keeps exactly the 200 most used locations", () => {
    const pid = createProfile(profile({ brand: "CapLoc", manufacturer: "CapLoc", productName: "CapLoc PLA", sku: "CAP-LOC-1" }));
    const d = getDb();
    d.transaction((tx) => {
      for (let k = 1; k <= 205; k++) {
        for (let i = 0; i < k; i++)
          tx.insert(schema.spools)
            .values({ code: `CAPLOC-${k}-${i}`, profileId: pid, location: locName(k) })
            .run();
      }
    });
    const { locations } = listPurchaseSuggestions();
    expect(locations).toHaveLength(200);
    expect(locations[0]).toBe(locName(205));
    expect(locations).toContain(locName(6));
    for (let k = 1; k <= 5; k++) expect(locations).not.toContain(locName(k));
  });

  it("keeps exactly the 200 most used sellers", () => {
    const d = getDb();
    d.transaction((tx) => {
      for (let k = 1; k <= 205; k++) {
        for (let i = 0; i < k; i++)
          tx.insert(schema.purchases)
            .values({ seller: name(k), currency: "HUF", sourceKind: "manual" })
            .run();
      }
    });
    expect(PURCHASE_SUGGESTION_LIMIT).toBe(200);
    const { sellers } = listPurchaseSuggestions();
    expect(sellers).toHaveLength(200);
    expect(sellers[0]).toBe(name(205));
    expect(sellers).toContain(name(6));
    for (let k = 1; k <= 5; k++) expect(sellers).not.toContain(name(k));
  });
});
