import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { sellerKey } from "@/lib/seller-key";

/** At most this many suggested sellers and at most this many suggested locations. */
export const PURCHASE_SUGGESTION_LIMIT = 200;

export interface PurchaseSuggestions {
  /** Seller names of the user's own purchases, most used first. */
  sellers: string[];
  /** Spool locations of the user's own spools, most used first. */
  locations: string[];
  /** `sellerKey(seller)` -> the shop URL of the latest purchase of that seller that has one. */
  sellerUrls: Record<string, string>;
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

  return {
    sellers: rankSpellings(sellers),
    locations: rankSpellings(locations),
    sellerUrls: Object.fromEntries(urlOf),
  };
}

/** One suggestion per folded value: the most used spelling, the total of all spellings for the order. */
function rankSpellings(rows: { value: string | null; n: number }[]): string[] {
  const groups = new Map<string, { total: number; spellings: Map<string, number> }>();
  for (const row of rows) {
    const spelling = String(row.value ?? "").trim();
    if (spelling === "") continue;
    const folded = spelling.toLocaleLowerCase("hu");
    const group = groups.get(folded) ?? { total: 0, spellings: new Map<string, number>() };
    group.total += row.n;
    group.spellings.set(spelling, (group.spellings.get(spelling) ?? 0) + row.n);
    groups.set(folded, group);
  }
  const ranked = [...groups.values()].map((g) => {
    // the most used spelling; a tie goes to the code-point first one, so the choice does not depend on the locale
    const [best] = [...g.spellings.entries()].sort(([a, na], [b, nb]) => nb - na || (a < b ? -1 : a > b ? 1 : 0));
    return { value: best[0], total: g.total };
  });
  ranked.sort((a, b) => b.total - a.total || a.value.localeCompare(b.value, "hu"));
  return ranked.slice(0, PURCHASE_SUGGESTION_LIMIT).map((r) => r.value);
}
