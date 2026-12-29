"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { createPurchaseAction, previewPurchaseUpdateAction } from "@/app/actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { PlacePicker } from "@/components/locations/place-picker";
import { PurchaseUpdateReview } from "@/components/purchase-update-review";
import { Select } from "@/components/select";
import { INTL_LOCALE } from "@/i18n/core";
import { useLocale, useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import type { PickerPlace, PlaceChoice } from "@/lib/location-rules";
import { decimal } from "@/lib/parse";
import type { PurchaseReviewState } from "@/lib/purchase-review";
import { sellerKey } from "@/lib/seller-key";
import type { PurchaseSuggestions } from "@/server/stock/purchase-suggestions";

export interface ProfileOption {
  id: number;
  label: string;
  search: string;
  netWeightG: number | null;
}
interface Item {
  /** the stored purchase item row; "" for an item that is new in this form */
  id: string;
  profileId: string;
  variant: string;
  quantity: string;
  unitPrice: string;
  shippingShare: string;
  discountShare: string;
}
/** A stored item as the edit page hands it over: its values plus what the spools behind it close. */
export interface PurchaseEditItem extends Omit<Item, "id"> {
  id: number;
  /** codes of the spools that are in use or carry own data (they close the product change and the removal) */
  touchedCodes: string[];
  /** the lowest quantity the item can be reduced to */
  minQuantity: number;
}
export interface PurchaseEditInit {
  id: number;
  header: Record<
    "purchasedAt" | "seller" | "sellerUrl" | "orderReference" | "currency" | "shippingTotal" | "discountTotal" | "orderTotal" | "notes",
    string
  >;
  items: PurchaseEditItem[];
}
const blank = (): Item => ({ id: "", profileId: "", variant: "", quantity: "1", unitPrice: "", shippingShare: "", discountShare: "" });
const n = (s: string) => (s.trim() === "" ? null : decimal(s));

export function PurchaseForm({
  profiles,
  today,
  edit,
  systemCurrency,
  suggestions,
  places = [],
  lastUsedPlaceId = null,
}: {
  profiles: ProfileOption[];
  today: string;
  edit?: PurchaseEditInit;
  /** The system currency: every purchase is written in it, the form only shows it */
  systemCurrency: string;
  /** The values the seller and location inputs offer (the browser's drop-down); without it the inputs are plain. */
  suggestions?: PurchaseSuggestions;
  /** The storage places; with none the location stays the text input with its suggestions. */
  places?: readonly PickerPlace[];
  /** The place a spool went to last: a NEW purchase starts with it. */
  lastUsedPlaceId?: number | null;
}) {
  const t = useT();
  const locale = useLocale();
  const [state, action, pending] = useActionState<PurchaseReviewState, FormData>(
    edit ? previewPurchaseUpdateAction : createPurchaseAction,
    {
      errors: [],
    },
  );
  const [items, setItems] = useState<Item[]>(
    edit
      ? edit.items.map((i) => ({
          id: String(i.id),
          profileId: i.profileId,
          variant: i.variant,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          shippingShare: i.shippingShare,
          discountShare: i.discountShare,
        }))
      : [blank()],
  );
  const [shipping, setShipping] = useState(edit?.header.shippingTotal ?? "");
  const [discount, setDiscount] = useState(edit?.header.discountTotal ?? "");
  const currency = systemCurrency;
  const [filter, setFilter] = useState("");
  // the choice lives here: it stays through the review, a refused save, and a change that hides the field for a while
  const [place, setPlace] = useState<PlaceChoice>(() =>
    !edit && lastUsedPlaceId !== null ? { locationId: lastUsedPlaceId } : { text: "" },
  );
  const lastUsed = !edit && "locationId" in place && place.locationId === lastUsedPlaceId;
  // the summary of a purchase edit replaces the form until the user goes back to it; the form stays mounted (hidden) so nothing typed is lost
  const [dismissed, setDismissed] = useState<PurchaseReviewState | null>(null);
  const review = state.review && state !== dismissed ? state.review : null;
  const stored = new Map((edit?.items ?? []).map((i) => [String(i.id), i]));
  const v = (k: string, d = "") => state.values?.[k] ?? edit?.header[k as keyof PurchaseEditInit["header"]] ?? d;
  // the shop URL follows the seller in the new form until the user types in the URL field; the edit form's stored URL is the user's from the start
  const [shopUrl, setShopUrl] = useState(() => v("sellerUrl"));
  const [shopUrlTouched, setShopUrlTouched] = useState(!!edit);
  const onSellerChange = (value: string) => {
    const key = sellerKey(value);
    if (!shopUrlTouched) setShopUrl(suggestions && Object.hasOwn(suggestions.sellerUrls, key) ? suggestions.sellerUrls[key] : "");
  };
  const sellerList = suggestions && suggestions.sellers.length > 0 ? "sug-seller" : undefined;
  const locationList = suggestions && suggestions.locations.length > 0 ? "sug-location" : undefined;
  // received date and location only apply to spools that do not exist yet: a new item, or a quantity above the stored one
  const makesSpools = !edit || items.some((i) => i.id === "" || Number(i.quantity) > Number(stored.get(i.id)?.quantity ?? 0));
  const set = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const options = useMemo(() => {
    const q = filter.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
    return profiles.filter((p) => q.every((tok) => p.search.includes(tok)) || items.some((i) => i.profileId === String(p.id)));
  }, [profiles, filter, items]);
  const profileSelectOptions = useMemo(() => options.map((p) => ({ value: String(p.id), label: p.label })), [options]);

  const qty = items.reduce((a, i) => a + (Number(i.quantity) || 0), 0);
  // an edit creates only the NEW spools: a new item makes its whole quantity, a stored one only what is above its stored quantity
  const newSpools = items.reduce((a, i) => {
    const q = Number(i.quantity) || 0;
    return a + (i.id === "" ? q : Math.max(0, q - Number(stored.get(i.id)?.quantity ?? q)));
  }, 0);
  const allPriced = items.every((i) => n(i.unitPrice) !== null);
  const value = items.reduce((a, i) => a + (n(i.unitPrice) ?? 0) * (Number(i.quantity) || 0), 0);
  const total = allPriced ? value + (n(shipping) ?? 0) - (n(discount) ?? 0) : null;
  const money = (x: number) => new Intl.NumberFormat(INTL_LOCALE[locale], { maximumFractionDigits: 2 }).format(x) + " " + currency;

  return (
    <>
      {edit && review && (
        <PurchaseUpdateReview
          purchaseId={edit.id}
          review={review}
          profiles={profiles}
          stored={edit.items}
          currencyBefore={edit.header.currency}
          onBack={() => setDismissed(state)}
        />
      )}
      <form action={action} className="space-y-4" hidden={!!review}>
        {edit && <input type="hidden" name="id" value={edit.id} />}
        <input type="hidden" name="items" value={JSON.stringify(items)} />
        <FormErrors errors={state.errors} />
        {edit && edit.header.currency !== systemCurrency && (
          <p role="note" className="rounded-xl border border-warn/35 bg-warn/10 px-4 py-3 text-sm text-warn">
            {t("purchase.update.currency.note", { from: edit.header.currency, to: systemCurrency })}
          </p>
        )}

        <section className="card">
          <h2 className="mb-4 text-base font-semibold">{t("purchase.form.transaction")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t("purchase.form.date")}>
              <input type="date" name="purchasedAt" defaultValue={v("purchasedAt", today)} className="input" />
            </Field>
            <Field label={t("purchase.form.seller")}>
              <input
                name="seller"
                defaultValue={v("seller")}
                onChange={(e) => onSellerChange(e.target.value)}
                className="input"
                list={sellerList}
              />
            </Field>
            {suggestions && suggestions.sellers.length > 0 && (
              <datalist id="sug-seller">
                {suggestions.sellers.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            )}
            <Field className="sm:col-span-2 lg:col-span-2" label={t("purchase.form.sellerUrl")}>
              <input
                name="sellerUrl"
                type="text"
                inputMode="url"
                value={shopUrl}
                onChange={(e) => {
                  setShopUrl(e.target.value);
                  setShopUrlTouched(true);
                }}
                placeholder="https://…"
                spellCheck={false}
                className="input"
              />
            </Field>
            <Field label={t("purchase.form.orderReference")}>
              <input name="orderReference" defaultValue={v("orderReference")} className="input mono" />
            </Field>
            <Field label={t("purchase.form.currency")}>
              {/* read-only and without a name: the purchase is written in the system currency, a submitted value is not read */}
              <input value={currency} readOnly className="input mono" aria-describedby="purchase-currency-hint" />
              <span id="purchase-currency-hint" className="mt-1 block text-xs text-muted">
                {t("purchase.form.currencyHint")}
              </span>
            </Field>
            <Field label={t("purchase.form.shipping")}>
              <input
                name="shippingTotal"
                inputMode="decimal"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
                className="input"
                placeholder={t("purchase.form.ifKnown")}
              />
            </Field>
            <Field label={t("purchase.form.discount")}>
              <input
                name="discountTotal"
                inputMode="decimal"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="input"
                placeholder={t("purchase.form.ifKnown")}
              />
            </Field>
            <Field label={t("purchase.form.orderTotal")}>
              <input
                name="orderTotal"
                inputMode="decimal"
                defaultValue={v("orderTotal")}
                className="input"
                placeholder={total !== null ? t("purchase.form.computed", { amount: money(total) }) : t("purchase.form.ifKnown")}
              />
            </Field>
            {makesSpools && (
              <>
                <Field label={edit ? t("purchase.edit.receivedAt") : t("purchase.form.receivedAt")}>
                  <input type="date" name="receivedAt" defaultValue={v("receivedAt")} className="input" />
                </Field>
                {places.length > 0 ? (
                  <PlacePicker
                    className="sm:col-span-2"
                    places={places}
                    value={place}
                    onChange={setPlace}
                    label={t("purchase.form.location")}
                    badge={lastUsed ? <span className="badge badge-teal">{t("picker.lastUsed")}</span> : undefined}
                    hint={t("picker.hint.purchase")}
                  />
                ) : (
                  <>
                    <Field className="sm:col-span-2" label={t("purchase.form.location")}>
                      <input
                        name="location"
                        defaultValue={v("location")}
                        className="input"
                        placeholder={t("spool.locationPlaceholder")}
                        list={locationList}
                      />
                    </Field>
                    {suggestions && suggestions.locations.length > 0 && (
                      <datalist id="sug-location">
                        {suggestions.locations.map((l) => (
                          <option key={l} value={l} />
                        ))}
                      </datalist>
                    )}
                  </>
                )}
              </>
            )}
            <Field className="sm:col-span-2" label={t("common.note")}>
              <input name="notes" defaultValue={v("notes")} className="input" />
            </Field>
          </div>
        </section>

        <section className="card">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              {t("purchase.form.items")}{" "}
              <span className="ml-2 text-sm font-normal text-muted">
                {!edit
                  ? t("purchase.form.itemsCreated", { count: qty })
                  : newSpools > 0
                    ? t("purchase.edit.itemsCreated", { count: newSpools })
                    : t("purchase.edit.itemsCreatedNone")}
              </span>
            </h2>
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("purchase.form.filterPlaceholder")}
              aria-label={t("purchase.form.filterAria")}
              className="input max-w-xs !py-1.5"
              data-noauto
            />
          </div>
          {profiles.length === 0 && (
            <p className="mb-3 text-sm text-warn">
              {rich(t("purchase.form.noProfiles"), [
                (c) => (
                  <Link className="link" href="/filaments/new">
                    {c}
                  </Link>
                ),
              ])}
            </p>
          )}
          <div className="space-y-3">
            {items.map((it, i) => {
              // what the spools of a STORED item close: the product change, the removal and a quantity below the touched spools
              const lock = stored.get(it.id);
              const touched = lock?.touchedCodes ?? [];
              const codes = touched.join(", ");
              return (
                <div key={i} className="grid gap-2 rounded-xl border border-line bg-bg/40 p-3 sm:grid-cols-12">
                  <Field className="sm:col-span-5" label={t("purchase.form.profile")}>
                    <Select
                      className="input"
                      value={it.profileId}
                      onChange={(e) => set(i, { profileId: e.target.value })}
                      required
                      disabled={touched.length > 0}
                      placeholder={t("common.choose")}
                      options={profileSelectOptions}
                    />
                  </Field>
                  <Field className="sm:col-span-2" label={t("purchase.form.variant")}>
                    <input
                      className="input"
                      value={it.variant}
                      onChange={(e) => set(i, { variant: e.target.value })}
                      placeholder={t("purchase.form.optional")}
                    />
                  </Field>
                  <Field className="sm:col-span-1" label={t("purchase.form.qty")}>
                    <input
                      className="input"
                      type="number"
                      min={lock?.minQuantity ?? 1}
                      max={200}
                      value={it.quantity}
                      onChange={(e) => set(i, { quantity: e.target.value })}
                      required
                    />
                  </Field>
                  <Field className="sm:col-span-2" label={t("purchase.form.unitPrice")}>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={it.unitPrice}
                      onChange={(e) => set(i, { unitPrice: e.target.value })}
                      placeholder={t("purchase.form.ifKnown")}
                    />
                  </Field>
                  <Field className="sm:col-span-1" label={t("purchase.form.shipShare")} labelTitle={t("purchase.form.shipShareTitle")}>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={it.shippingShare}
                      onChange={(e) => set(i, { shippingShare: e.target.value })}
                    />
                  </Field>
                  <div className="flex items-end sm:col-span-1">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm w-full"
                      disabled={items.length === 1 || touched.length > 0}
                      onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}
                      aria-label={t("purchase.form.itemDeleteAria", { n: i + 1 })}
                    >
                      ✕
                    </button>
                  </div>
                  {touched.length > 0 && (
                    <ul className="space-y-0.5 text-xs text-muted sm:col-span-12" data-testid="purchase-item-locks">
                      <li>{t("purchase.edit.lock.product", { count: touched.length, codes })}</li>
                      <li>{t("purchase.edit.lock.remove", { count: touched.length, codes })}</li>
                      <li>{t("purchase.edit.lock.quantity", { min: lock?.minQuantity ?? 1, count: touched.length })}</li>
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <button type="button" className="btn btn-sm" onClick={() => setItems((xs) => [...xs, blank()])}>
              {t("purchase.form.addItem")}
            </button>
            <p className="text-xs text-muted">
              {rich(t("purchase.form.itemsValue", { value: allPriced ? money(value) : t("purchase.form.partlyUnknown") }), [
                (c) => <span className="font-medium text-fg">{c}</span>,
              ])}
              {total !== null && (
                <>
                  {" "}
                  ·{" "}
                  {rich(t("purchase.form.computedTotal", { total: money(total) }), [
                    (c) => <span className="font-medium text-fg">{c}</span>,
                  ])}
                </>
              )}
              <span className="ml-2 text-faint">{t("purchase.form.proratedNote")}</span>
            </p>
          </div>
        </section>

        <div className="flex justify-end gap-2">
          <Link href="/purchases" className="btn btn-ghost">
            {t("common.cancel")}
          </Link>
          <button className="btn btn-primary" disabled={pending || profiles.length === 0}>
            {pending ? t("common.saving") : edit ? t("purchase.edit.toReview") : t("purchase.form.submit")}
          </button>
        </div>
      </form>
    </>
  );
}
