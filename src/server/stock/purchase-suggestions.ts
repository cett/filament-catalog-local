import { and, count, desc, eq, isNotNull, notInArray, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { rankSpellings } from "@/lib/rank-spellings";
import { sellerKey } from "@/lib/seller-key";
import { locationTree } from "../locations";

/** At most this many suggested sellers and at most this many suggested locations. */
export const PURCHASE_SUGGESTION_LIMIT = 200;

export interface PurchaseSuggestions {
  /** Seller names of the user's own purchases, most used first. */
  sellers: string[];
  /** Spool locations of the user's own spools and the paths of the storage places, most used first. */
  locations: string[];
  /** `sellerKey(seller)` -> the shop URL of the latest purchase of that seller that has one. */
  sellerUrls: Record<string, string>;
}

/**
 * The place a new purchase starts with: the one a spool of the user went to last (demo spools left out), or null. A row that
 * took a spool out of every place does not count, a deleted place is no longer named by its rows, and a slot is passed over:
 * it holds one spool, so as the default of a new purchase it would only get the save refused. A vacuum bag is passed over too:
 * it is made for one spool, so it is not where new ones are put.
 */
export function lastUsedLocationId(db: DBX = getDb()): number | null {
  const S = schema;
  const row = db
    .select({ id: S.spoolMoves.toLocationId })
    .from(S.spoolMoves)
    .innerJoin(S.spools, eq(S.spools.id, S.spoolMoves.spoolId))
    // the inner join also leaves out the rows that name no place
    .innerJoin(S.locations, eq(S.locations.id, S.spoolMoves.toLocationId))
    .where(and(eq(S.spools.isDemo, false), notInArray(S.locations.kind, ["slot", "vacbag"])))
    .orderBy(desc(S.spoolMoves.at), desc(S.spoolMoves.id))
    .limit(1)
    .get();
  return row?.id ?? null;
}

/**
 * What the purchase form offers from the user's own data (demo purchases and spools left out). Spellings that differ only in
 * case or at the ends are one suggestion, shown in the spelling that occurs most often (a tie goes to the code-point first one).
 * Most used first, then alphabetically; at most 200 each.
 */
export function listPurchaseSuggestions(db: DBX = getDb()): PurchaseSuggestions {
  const S = schema;
  const sellers = db
    .select({ value: S.purchases.seller, n: count() })
    .from(S.purchases)
    .where(and(eq(S.purchases.isDemo, false), isNotNull(S.purchases.seller)))
    .groupBy(S.purchases.seller)
    .all();
  const locations = db
    .select({ value: S.spools.location, n: count() })
    .from(S.spools)
    .where(and(eq(S.spools.isDemo, false), isNotNull(S.spools.location)))
    .groupBy(S.spools.location)
    .all();

  // latest first: a null purchase date sorts last, then the newer id; the first purchase of a seller with a URL is its answer
  const withUrl = db
    .select({ seller: S.purchases.seller, url: S.purchases.sellerUrl })
    .from(S.purchases)
    .where(and(eq(S.purchases.isDemo, false), isNotNull(S.purchases.sellerUrl), isNotNull(S.purchases.seller)))
    .orderBy(sql`${S.purchases.purchasedAt} IS NULL`, desc(S.purchases.purchasedAt), desc(S.purchases.id))
    .all();
  // a Map, not a plain object: a seller named like an Object.prototype member must not hit the prototype
  const urlOf = new Map<string, string>();
  for (const row of withUrl) {
    const key = sellerKey(row.seller ?? "");
    if (key === "" || row.url === null || urlOf.has(key)) continue;
    urlOf.set(key, row.url);
  }

  // the places of the tree are offered too, the empty ones included; with n 0 they rank after every place in use and a path a
  // spool already holds stays one value
  const places = locationTree(db).map((l) => ({ value: l.path, n: 0 }));

  return {
    sellers: rankSpellings(sellers, PURCHASE_SUGGESTION_LIMIT),
    locations: rankSpellings([...locations, ...places], PURCHASE_SUGGESTION_LIMIT),
    sellerUrls: Object.fromEntries(urlOf),
  };
}
