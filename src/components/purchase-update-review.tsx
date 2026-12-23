"use client";

import Link from "next/link";
import { useActionState } from "react";
import { applyPurchaseUpdateAction } from "@/app/actions";
import type { ProfileOption, PurchaseEditItem } from "@/components/purchase-form";
import { DataTable } from "@/components/data-table";
import { FormErrors } from "@/components/form-errors";
import { useLocale, useT } from "@/i18n/client";
import { useMoneyScope } from "@/components/money-scope";
import { makeFormat } from "@/lib/format";
import type { PurchaseReview, PurchaseReviewState } from "@/lib/purchase-review";
import type { CostSnap, ItemSnap } from "@/server/stock";

// Written out as literals on purpose: the i18n check finds a key only where its text appears in the source.
const HEADER_LABEL: Record<string, string> = {
  purchasedAt: "purchase.form.date",
  seller: "purchase.form.seller",
  sellerUrl: "purchase.form.sellerUrl",
  orderReference: "purchase.form.orderReference",
  currency: "purchase.form.currency",
  shippingTotal: "purchase.form.shipping",
  discountTotal: "purchase.form.discount",
  orderTotal: "purchase.form.orderTotal",
  notes: "common.note",
};
const KIND_LABEL = {
  changed: "purchase.update.review.kind.changed",
  added: "purchase.update.review.kind.added",
  removed: "purchase.update.review.kind.removed",
} as const;
const MONEY_FIELDS = new Set(["shippingTotal", "discountTotal", "orderTotal"]);
const ITEM_FIELDS = ["profileId", "variant", "quantity", "unitPrice", "shippingShare", "discountShare"] as const;
const ITEM_LABEL: Record<(typeof ITEM_FIELDS)[number], string> = {
  profileId: "purchase.form.profile",
  variant: "purchase.form.variant",
  quantity: "purchase.form.qty",
  unitPrice: "purchase.form.unitPrice",
  shippingShare: "purchase.form.shipShare",
  discountShare: "purchase.update.review.discountShare",
};

interface Props {
  purchaseId: number;
  review: PurchaseReview;
  profiles: ProfileOption[];
  /** the stored items (their product is the "before" label of the cost rows) */
  stored: PurchaseEditItem[];
  currencyBefore: string;
  onBack: () => void;
}

/**
 * The second step of a purchase edit: what is about to change, in the user's words, with nothing written yet. The confirm
 * button sends the input and the fingerprint of this very plan back; the server recomputes the plan and refuses if it differs.
 */
export function PurchaseUpdateReview({ purchaseId, review, profiles, stored, currencyBefore, onBack }: Props) {
  const t = useT();
  const f = makeFormat(useLocale(), useMoneyScope());
  const [state, action, pending] = useActionState<PurchaseReviewState, FormData>(applyPurchaseUpdateAction, { errors: [] });
  // a refused confirmation brings a fresh summary of the current state next to its message
  const live = state.review ?? review;
  const { plan } = live;
  const input = JSON.parse(live.input) as { currency: string; items: { profileId: number; variant: string }[] };
  const currencyAfter = input.currency.toUpperCase();
  // the saved currency differs from the stored one: the amounts are not converted, so the user confirms the change
  const currencyChange = currencyBefore !== currencyAfter;
  const label = (id: number | null | undefined) => profiles.find((p) => p.id === id)?.label ?? `#${id}`;
  const dash = "—";
  const money = (v: number | null, cur: string) => (v === null ? dash : f.money(v, cur));

  const headerValue = (field: string, v: string | number | null) => {
    if (v === null || v === "") return dash;
    if (field === "purchasedAt") return f.date(String(v));
    if (MONEY_FIELDS.has(field) && typeof v === "number") return f.num(v, 2);
    return String(v);
  };
  const itemValue = (field: (typeof ITEM_FIELDS)[number], s: ItemSnap) => {
    const v = s[field];
    if (v === null || v === "") return dash;
    if (field === "profileId") return label(v as number);
    if (typeof v === "number" && field !== "quantity") return f.num(v, 2);
    return String(v);
  };
  const itemTitle = (s: ItemSnap) => `${label(s.profileId)}${s.variant ? ` · ${s.variant}` : ""}`;

  const created = plan.spoolsToCreate.reduce((a, c) => a + c.count, 0);
  const nothing = !plan.header.length && !plan.items.length;

  // cost rows: the items that stay or are new (in the input order), then the removed ones
  const costRows: { key: string; title: string; before: number | null | undefined; after: number | null | undefined; qty: number }[] = [];
  plan.costAfter.perItem.forEach((a, n) => {
    const b = plan.costBefore.perItem.find((x) => a.itemId !== null && x.itemId === a.itemId);
    const it = input.items[a.index ?? n];
    costRows.push({
      key: `a${n}`,
      title: `${label(it?.profileId)}${it?.variant ? ` · ${it.variant}` : ""}`,
      before: b ? b.effective : undefined,
      after: a.effective,
      qty: a.quantity,
    });
  });
  for (const b of plan.costBefore.perItem) {
    if (plan.costAfter.perItem.some((a) => a.itemId === b.itemId)) continue;
    const row = stored.find((s) => s.id === b.itemId);
    costRows.push({ key: `b${b.itemId}`, title: label(Number(row?.profileId)), before: b.effective, after: undefined, qty: b.quantity });
  }
  const totalOf = (c: CostSnap, cur: string) => money(c.total, cur);

  return (
    <form action={action} className="space-y-4" data-testid="purchase-update-review">
      <input type="hidden" name="id" value={purchaseId} />
      <input type="hidden" name="input" value={live.input} />
      <input type="hidden" name="fingerprint" value={plan.fingerprint} />
      <FormErrors errors={state.errors} />

      <section className="card">
        <h2 className="text-base font-semibold">{t("purchase.update.review.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("purchase.update.review.sub")}</p>
        {nothing && <p className="mt-3 text-sm">{t("purchase.update.review.nothing")}</p>}
      </section>

      {plan.warnings.length > 0 && (
        <section className="card" data-testid="purchase-review-warnings">
          <ul className="space-y-1 text-sm text-warn">
            {plan.warnings.map((w) => (
              <li key={w.key}>{t(w.key, w.params)}</li>
            ))}
          </ul>
        </section>
      )}

      {plan.header.length > 0 && (
        <section className="card" data-testid="purchase-review-header">
          <h3 className="mb-2 text-sm font-semibold">{t("purchase.update.review.header")}</h3>
          <DataTable>
            <thead>
              <tr>
                <th>{t("purchase.update.review.field")}</th>
                <th>{t("purchase.update.review.before")}</th>
                <th>{t("purchase.update.review.after")}</th>
              </tr>
            </thead>
            <tbody>
              {plan.header.map((h) => (
                <tr key={h.field}>
                  <td>{HEADER_LABEL[h.field] ? t(HEADER_LABEL[h.field]) : h.field}</td>
                  <td className="text-muted">{headerValue(h.field, h.before)}</td>
                  <td className="font-medium">{headerValue(h.field, h.after)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </section>
      )}

      {plan.items.length > 0 && (
        <section className="card" data-testid="purchase-review-items">
          <h3 className="mb-2 text-sm font-semibold">{t("purchase.update.review.items")}</h3>
          <ul className="space-y-2 text-sm">
            {plan.items.map((it, n) => (
              <li key={n} data-kind={it.kind}>
                <span className="badge mr-2">{t(KIND_LABEL[it.kind])}</span>
                <span className="font-medium">{itemTitle((it.after ?? it.before) as ItemSnap)}</span>
                {it.kind === "changed" && it.before && it.after && (
                  <ul className="mt-1 ml-4 list-disc text-xs text-muted">
                    {ITEM_FIELDS.filter((k) => it.before![k] !== it.after![k]).map((k) => (
                      <li key={k}>
                        {t(ITEM_LABEL[k])}: {itemValue(k, it.before as ItemSnap)} →{" "}
                        <span className="text-fg">{itemValue(k, it.after as ItemSnap)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(created > 0 || plan.spoolsToDelete.length > 0 || plan.spoolsToMove.length > 0) && (
        <section className="card" data-testid="purchase-review-spools">
          <h3 className="mb-2 text-sm font-semibold">{t("purchase.update.review.spools")}</h3>
          <ul className="space-y-1 text-sm">
            {created > 0 && <li data-testid="review-create">{t("purchase.update.review.create", { count: created })}</li>}
            {plan.spoolsToDelete.length > 0 && (
              <li data-testid="review-delete">
                {t("purchase.update.review.delete", { count: plan.spoolsToDelete.length })}{" "}
                <span className="mono">{plan.spoolsToDelete.map((s) => s.code).join(", ")}</span>
              </li>
            )}
            {plan.spoolsToMove.length > 0 && (
              <li data-testid="review-move">
                {t("purchase.update.review.move", { count: plan.spoolsToMove.length })}{" "}
                <span className="mono">{plan.spoolsToMove.map((s) => s.code).join(", ")}</span> → {label(plan.spoolsToMove[0].toProfileId)}
              </li>
            )}
          </ul>
        </section>
      )}

      <section className="card" data-testid="purchase-review-costs">
        <h3 className="mb-2 text-sm font-semibold">{t("purchase.update.review.costs")}</h3>
        <DataTable>
          <thead>
            <tr>
              <th>{t("purchase.update.review.perSpool")}</th>
              <th className="text-right">{t("purchase.update.review.before")}</th>
              <th className="text-right">{t("purchase.update.review.after")}</th>
            </tr>
          </thead>
          <tbody>
            {costRows.map((r) => (
              <tr key={r.key} className="tabular-nums">
                <td>{r.title}</td>
                <td className="text-right text-muted">{r.before === undefined ? dash : money(r.before, currencyBefore)}</td>
                <td className="text-right font-medium">{r.after === undefined ? dash : money(r.after, currencyAfter)}</td>
              </tr>
            ))}
            <tr className="font-semibold tabular-nums">
              <td>{t("purchase.update.review.total")}</td>
              <td className="text-right text-muted">{totalOf(plan.costBefore, currencyBefore)}</td>
              <td className="text-right">{totalOf(plan.costAfter, currencyAfter)}</td>
            </tr>
          </tbody>
        </DataTable>
      </section>

      {currencyChange && (
        <section className="card space-y-3" data-testid="purchase-currency-confirm">
          <p role="note" className="text-sm text-warn">
            {t("purchase.update.currency.note", { from: currencyBefore, to: currencyAfter })}
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="confirm_currency" value="on" required />
            <span>{t("purchase.update.currency.confirm", { to: currencyAfter })}</span>
          </label>
        </section>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Link href="/purchases" className="btn btn-ghost">
          {t("common.cancel")}
        </Link>
        <button type="button" className="btn" onClick={onBack}>
          {t("purchase.update.review.back")}
        </button>
        <button className="btn btn-primary" disabled={pending || plan.blocked.length > 0}>
          {pending ? t("common.saving") : t("purchase.update.review.confirm")}
        </button>
      </div>
    </form>
  );
}
