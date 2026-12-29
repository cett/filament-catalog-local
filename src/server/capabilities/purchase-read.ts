import { asc, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { sellerKey } from "@/lib/seller-key";
import { countPurchases, listPurchaseSuggestions, listPurchasesPage, loadPurchaseEdit } from "../stock";
import { spoolCost } from "../stock/cost";
import { DEFAULT_LIMIT, pageInput } from "./read-page";
import { defineCapability } from "./types";

// The purchases as reads: the list of the Purchases page (newest first, one window at a time, the page's own paged query), one purchase
// the way its edit page loads it, and the sellers and locations the purchase form offers. The money is the stored one, in the
// purchase's own currency: nothing is converted. A read writes nothing.

type Head = typeof schema.purchases.$inferSelect;
type Item = typeof schema.purchaseItems.$inferSelect;

/** The header of a purchase as the page shows it. The internal import reference and the log columns are not part of it. */
const headOf = (p: Head) => ({
  id: p.id,
  purchasedAt: p.purchasedAt,
  seller: p.seller,
  sellerUrl: p.sellerUrl,
  orderReference: p.orderReference,
  currency: p.currency,
  shippingTotal: p.shippingTotal,
  discountTotal: p.discountTotal,
  orderTotal: p.orderTotal,
  sourceKind: p.sourceKind,
  sourceReference: p.sourceReference,
  notes: p.notes,
  isDemo: p.isDemo,
});

/** One line of a purchase with the price the page shows for a spool of it (null when the price is not known). */
const itemOf = (i: Item, head: Head, all: Item[]) => ({
  id: i.id,
  profileId: i.profileId,
  variant: i.variant,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  shippingShare: i.shippingShare,
  discountShare: i.discountShare,
  effectivePrice: spoolCost(i, head, all).effective,
});

export const purchaseReadCapabilities = [
  defineCapability({
    name: "purchase_list",
    description:
      "The purchases, newest first, like the Purchases page: the header (date, seller, shop address, order reference, currency, " +
      "shipping, discount and order total, source, notes) and the lines (profile id, variant, quantity, unit price, shares, the " +
      "effective price of a spool). Money is in the purchase's own currency, never converted. limit is 1 to 200 (default 50), " +
      "offset the rows to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ ...pageInput }),
    run: (a) => {
      const limit = a.limit ?? DEFAULT_LIMIT;
      const offset = a.offset ?? 0;
      const rows = listPurchasesPage({ limit, offset });
      const total = countPurchases();
      return {
        total,
        offset,
        limit,
        has_more: offset + rows.length < total,
        items: rows.map((p) => ({ ...headOf(p), items: p.items.map((i) => itemOf(i, p, p.items)) })),
      };
    },
  }),
  defineCapability({
    name: "purchase_get",
    description:
      "One purchase the way its edit page loads it: the header and the lines, and for each line the codes of the spools that are in " +
      "use or hold their own data (touchedCodes: they block a product change and a removal), the lowest quantity the line can be " +
      "reduced to (minQuantity) and all its spools (code and status). An unknown id is not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ purchase_id: z.number().int().positive() }),
    run: (a) => {
      const view = loadPurchaseEdit(a.purchase_id);
      if (!view) throw new AppError("stock.error.unknownPurchase");
      const rows = view.items.map((i) => i.row);
      const spools = rows.length
        ? getDb()
            .select({ itemId: schema.spools.purchaseItemId, code: schema.spools.code, status: schema.spools.status })
            .from(schema.spools)
            .where(
              inArray(
                schema.spools.purchaseItemId,
                rows.map((r) => r.id),
              ),
            )
            .orderBy(asc(schema.spools.id))
            .all()
        : [];
      return {
        ...headOf(view.purchase),
        items: view.items.map((i) => ({
          ...itemOf(i.row, view.purchase, rows),
          touchedCodes: i.touchedCodes,
          minQuantity: i.minQuantity,
          spools: spools.filter((s) => s.itemId === i.row.id).map((s) => ({ code: s.code, status: s.status })),
        })),
      };
    },
  }),
  defineCapability({
    name: "purchase_suggestions",
    description:
      "What the purchase form offers from the owner's own data (demo data left out), most used first: kind sellers gives the seller " +
      "names, each with the shop address of that seller's latest purchase that has one (shopUrl, or null); kind locations gives the " +
      "spool locations and the paths of the storage places. Spellings that differ only in case or at the ends are one value. At most 200 values exist per kind. limit is " +
      "1 to 200 (default 50), offset the rows to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      kind: z.enum(["sellers", "locations"]).describe("which list is wanted"),
      ...pageInput,
    }),
    run: (a) => {
      const limit = a.limit ?? DEFAULT_LIMIT;
      const offset = a.offset ?? 0;
      const s = listPurchaseSuggestions();
      const values = a.kind === "sellers" ? s.sellers : s.locations;
      const window = values.slice(offset, offset + limit);
      return {
        total: values.length,
        offset,
        limit,
        has_more: offset + window.length < values.length,
        items: window.map((value) => (a.kind === "sellers" ? { value, shopUrl: s.sellerUrls[sellerKey(value)] ?? null } : { value })),
      };
    },
  }),
];
