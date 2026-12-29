import { z } from "zod";
import { applyPurchaseUpdate, createPurchase, deletePurchase, previewPurchaseUpdate } from "../stock";
import { getSystemCurrency } from "../system-currency";
import { purchasePlanView } from "./plan-views";
import { purchaseDeleteText } from "./confirm-text";
import { locationIdInput, refuseTwoPlaces } from "./place-input";
import { defineCapability } from "./types";

// The purchases: one purchase is a header (the seller, the dates, the totals) and its items (a filament profile, a quantity, the
// prices); each unit of an item becomes one spool. The header is written in the system currency: the caller does not choose it.

const purchaseId = z.number().int().positive();
const money = z.number().finite().nullish();

const item = z.strictObject({
  id: z.number().int().positive().nullish().describe("the stored item this line is (edit only); omitted or null: a new item"),
  profile_id: z.number().int().positive().describe("the filament profile of the line"),
  variant: z.string().nullish().describe("the variant of the profile, e.g. a colour"),
  quantity: z.number().int().min(1).max(200).describe("how many units (each one becomes a sealed spool)"),
  unit_price: money.describe("the price of one unit"),
  shipping_share: money.describe("the part of the shipping cost that falls on one unit"),
  discount_share: money.describe("the part of the discount that falls on one unit"),
});

const purchaseForm = z.strictObject({
  purchased_at: z.string().nullish().describe("a date, e.g. 2026-05-01"),
  seller: z.string().nullish(),
  seller_url: z.string().nullish().describe("an http(s) link to the shop"),
  order_reference: z.string().nullish(),
  shipping_total: money,
  discount_total: money,
  order_total: money,
  notes: z.string().nullish(),
  received_at: z.string().nullish(),
  location: z.string().nullish(),
  location_id: locationIdInput,
  items: z.array(item).min(1).max(100),
});

/**
 * The replacement of a purchase (preview and apply): every header field is REQUIRED and nullable. An explicit null empties the
 * field; a missing key is invalid_input. The items are the complete list, not a partial one.
 */
const replaceMoney = z.number().finite().nullable();
/**
 * One line of the replacement: every field is required too (the line is a whole record). A left-out unit_price would wipe the
 * price, and a left-out id would turn an edit of a stored line into a delete plus a new line. null is the explicit answer: no
 * price, or a new line.
 */
const replaceItem = z.strictObject({
  id: z.number().int().positive().nullable().describe("the stored line this one is; null: a new line"),
  profile_id: z.number().int().positive().describe("the filament profile of the line"),
  variant: z.string().nullable().describe("the variant of the profile, e.g. a colour; null empties it"),
  quantity: z.number().int().min(1).max(200).describe("how many units (each one becomes a sealed spool)"),
  unit_price: replaceMoney.describe("the price of one unit; null empties it"),
  shipping_share: replaceMoney.describe("the part of the shipping cost that falls on one unit; null empties it"),
  discount_share: replaceMoney.describe("the part of the discount that falls on one unit; null empties it"),
});
const replaceForm = z.strictObject({
  purchased_at: z.string().nullable().describe("a date, e.g. 2026-05-01; null empties it"),
  seller: z.string().nullable().describe("null empties it"),
  seller_url: z.string().nullable().describe("an http(s) link to the shop; null empties it"),
  order_reference: z.string().nullable().describe("null empties it"),
  shipping_total: replaceMoney.describe("null empties it"),
  discount_total: replaceMoney.describe("null empties it"),
  order_total: replaceMoney.describe("null empties it"),
  notes: z.string().nullable().describe("null empties it"),
  received_at: z.string().nullable().describe("null empties it"),
  location: z.string().nullable().describe("null empties it"),
  // optional, unlike the rest: it says where the NEW spools of the update go; with it `location` is null
  location_id: locationIdInput,
  items: z.array(replaceItem).min(1).max(100).describe("the complete list of the lines of the purchase"),
});

type PurchaseForm = z.output<typeof purchaseForm>;

/** The form as the domain takes it: camelCase, the currency is the system currency, the missing values are null. */
const toForm = (a: PurchaseForm) => ({
  purchasedAt: a.purchased_at ?? null,
  seller: a.seller ?? null,
  sellerUrl: a.seller_url ?? null,
  orderReference: a.order_reference ?? null,
  currency: getSystemCurrency(),
  shippingTotal: a.shipping_total ?? null,
  discountTotal: a.discount_total ?? null,
  orderTotal: a.order_total ?? null,
  notes: a.notes ?? null,
  receivedAt: a.received_at ?? null,
  location: a.location ?? null,
  locationId: a.location_id ?? null,
  items: a.items.map((i) => ({
    id: i.id ?? null,
    profileId: i.profile_id,
    variant: i.variant ?? null,
    quantity: i.quantity,
    unitPrice: i.unit_price ?? null,
    shippingShare: i.shipping_share ?? null,
    discountShare: i.discount_share ?? null,
  })),
});

export const purchaseCapabilities = [
  defineCapability({
    name: "purchase_create",
    description:
      "Record one purchase of filament: its header and one line per filament profile, each unit becomes a sealed spool. " +
      "Written in the system currency, with the manual source. Returns the purchase id and the codes of the new spools. " +
      "Send a client_ref so that a repeated call (after a lost answer) records the purchase once.",
    kind: "write",
    actions: ["createPurchaseAction"],
    clientRef: true,
    input: purchaseForm,
    run: (a) => {
      refuseTwoPlaces(a);
      const made = createPurchase({ ...toForm(a), sourceKind: "manual", sourceReference: null });
      // Only the purchase number and the spool CODES leave the server: the database ids of the spools and of the lines stay inside. This
      // value is also what the client_ref store keeps for a replay, so nothing internal is stored there either.
      return { purchaseId: made.purchaseId, spoolCodes: made.spoolCodes };
    },
  }),
  defineCapability({
    name: "purchase_update_preview",
    description:
      "Show what replacing the header and the items of a purchase would do, line by line, with a fingerprint. Writes nothing. " +
      "Every header field is required (null empties it), and the items are the complete list. " +
      "Refused when the purchase is unknown or a change is blocked (a spool of the line is in use).",
    // a read with a body: the input carries the items of the purchase, which a query string cannot
    kind: "read",
    body: true,
    actions: ["previewPurchaseUpdateAction"],
    input: replaceForm.extend({ purchase_id: purchaseId }),
    run: (a) => {
      refuseTwoPlaces(a);
      return purchasePlanView(previewPurchaseUpdate(a.purchase_id, toForm(a)).plan);
    },
  }),
  defineCapability({
    name: "purchase_update_apply",
    description:
      "Carry out the replacement that purchase_update_preview showed: the same input and its fingerprint. The fingerprint guards " +
      "against stale data (it is not a confirmation of intent). Refused when the plan changed since the preview, or when it has a " +
      "block. A purchase in another currency needs confirm_currency. A line with a lower quantity, or a line left out, REMOVES the " +
      "sealed, unused spools it no longer needs (the plan lists them: spoolsToDelete) and needs confirm_removal: true, otherwise the " +
      "answer is confirm_required with the codes and the count of the spools, and nothing is written; a spool that was opened, used " +
      "or edited blocks the plan instead. Returns the plan that was carried out.",
    kind: "write",
    actions: ["applyPurchaseUpdateAction"],
    input: replaceForm.extend({
      purchase_id: purchaseId,
      fingerprint: z.string().min(1),
      confirm_currency: z.boolean().optional(),
      confirm_removal: z
        .boolean()
        .optional()
        .describe("must be true when the plan deletes spools (spoolsToDelete is not empty); without it nothing is written"),
    }),
    run: (a) => {
      refuseTwoPlaces(a);
      return purchasePlanView(
        applyPurchaseUpdate(
          a.purchase_id,
          previewPurchaseUpdate(a.purchase_id, toForm(a)).input,
          a.fingerprint,
          undefined,
          a.confirm_currency ?? false,
          { confirmed: a.confirm_removal === true },
        ),
      );
    },
  }),
  defineCapability({
    name: "purchase_delete",
    description: "Delete a purchase with its spools and their events. The prints left without events go too. This cannot be undone.",
    kind: "destructive",
    actions: ["deletePurchaseAction"],
    input: z.object({ purchase_id: purchaseId }),
    confirmText: purchaseDeleteText,
    run: (a) => deletePurchase(a.purchase_id),
  }),
];
