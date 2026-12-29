"use client";

import Link from "next/link";
import { useActionState } from "react";
import { applySpoolEventChangeAction } from "@/app/actions";
import { DataTable } from "@/components/data-table";
import { FormErrors } from "@/components/form-errors";
import { useLocale, useT } from "@/i18n/client";
import { spoolEventKey, spoolStatusKey } from "@/lib/fields";
import { useMoneyScope } from "@/components/money-scope";
import { makeFormat } from "@/lib/format";
import { EVENT_ROWS, changesNothing, type SpoolEventReview, type SpoolEventReviewState } from "@/lib/spool-event-review";
import { failReasonKey } from "@/server/stock/print-waste";
import type { EventSnapshot, EventView } from "@/server/stock";

// Written out as literals on purpose: the i18n check finds a key only where its text appears in the source.
const FIELD_LABEL: Record<string, string> = {
  status: "spool.event.review.field.status",
  remainingG: "spool.event.review.field.remainingG",
  remainingOrigin: "spool.event.review.field.remainingOrigin",
  lastMeasuredAt: "spool.event.review.field.lastMeasuredAt",
  openedAt: "spool.event.review.field.openedAt",
  moistureState: "spool.event.review.field.moistureState",
};
const TITLE = {
  edit: "spool.event.review.title.edit",
  delete: "spool.event.review.title.delete",
  add: "spool.event.review.title.add",
} as const;
const SUB = {
  edit: "spool.event.review.sub.edit",
  delete: "spool.event.review.sub.delete",
  add: "spool.event.review.sub.add",
} as const;
const CONFIRM = {
  edit: "spool.event.review.confirm.edit",
  delete: "spool.event.review.confirm.delete",
  add: "spool.event.review.confirm.add",
} as const;

const EVENT_ROW_LABEL: Record<(typeof EVENT_ROWS)[number], string> = {
  type: "spool.event.type",
  at: "common.date",
  remainingG: "spool.event.remaining",
  usedG: "spool.event.used",
  isEstimate: "spool.event.onlyEstimate",
  dryTempC: "field.dryingTempC",
  dryHours: "field.dryingTimeH",
  newStatus: "spool.event.newStatus",
  note: "common.note",
};

interface Props {
  profileId: number;
  spoolId: number;
  review: SpoolEventReview;
  /** `date · type` of every event of the spool by id, to name an event in the block message */
  eventNames: Record<number, string>;
  /** a catalog address the apply step returns to (the form was started there); the filament page otherwise */
  returnTo?: string;
  /** where "Cancel" goes (a page) ... */
  cancelHref?: string;
  /** ... or what it does (the inline editor closes the summary) */
  onCancel?: () => void;
  /** "Back to editing": the inline editor brings its form back; a page without one has no such button */
  onBack?: () => void;
}

/**
 * The second step of editing, deleting or back-dating an event: what is about to change, in the user's words, with nothing
 * written yet. The confirm button sends the change and the fingerprint of this very plan back; the server recomputes the plan
 * and refuses if it differs (and then shows a fresh summary next to the message).
 */
export function SpoolEventReviewPanel({ profileId, spoolId, review, eventNames, returnTo, cancelHref, onCancel, onBack }: Props) {
  const t = useT();
  const f = makeFormat(useLocale(), useMoneyScope());
  const [state, action, pending] = useActionState<SpoolEventReviewState, FormData>(applySpoolEventChangeAction, { errors: [] });
  // a refused confirmation brings a fresh summary of the current state next to its message
  const live = state.review ?? review;
  const { plan } = live;
  const dash = "\u2014"; // the empty value, as the other summaries show it
  const nothing = changesNothing(plan);
  const blocked = plan.blocked.length > 0;
  const named = (ids: number[]) => ids.map((id) => eventNames[id] ?? `#${id}`).join(", ");

  const g = (v: number | null) => (v === null ? dash : f.g(v));
  const viewValue = (k: (typeof EVENT_ROWS)[number], e: EventView | null): string => {
    if (!e) return dash;
    const v = e[k];
    if (v === null || v === "") return dash;
    if (k === "type") return t(spoolEventKey(String(v)));
    if (k === "at") return f.date(String(v));
    if (k === "newStatus") return t(spoolStatusKey(String(v)));
    if (k === "isEstimate") return v ? t("common.yes") : t("common.no");
    if (k === "remainingG" || k === "usedG") return g(v as number);
    return String(v);
  };
  const fieldValue = (field: string, v: string | number | null): string => {
    if (v === null || v === "") return dash;
    if (field === "status") return t(spoolStatusKey(String(v)));
    if (field === "remainingG") return g(v as number);
    if (field === "remainingOrigin") return v === "estimate" ? t("common.estimate") : t("spool.event.review.measured");
    if (field === "lastMeasuredAt" || field === "openedAt") return f.date(String(v));
    return String(v);
  };
  const snap = (s: EventSnapshot | null) => {
    if (!s) return dash;
    const delta = s.deltaG === null ? "" : `${s.deltaG > 0 ? "+" : ""}${f.num(s.deltaG)} g`;
    const rest = s.remainingG === null ? "" : `→ ${s.isEstimate ? "≈ " : ""}${f.num(s.remainingG)} g`;
    return [delta, rest].filter(Boolean).join(" ") || dash;
  };

  // the rows of the event table: an edit lists what differs, a delete what the event held, an add what it will hold
  const shown = plan.kind === "delete" ? plan.event.before : plan.event.after;
  const rows = EVENT_ROWS.filter((k) => {
    if (plan.kind === "edit") return (plan.event.before?.[k] ?? null) !== (plan.event.after?.[k] ?? null);
    const v = shown?.[k] ?? null;
    return v !== null && v !== "" && v !== false;
  });
  // the new print's own facts, the filled ones: they have no "before", as the print does not exist yet
  const facts = plan.print;
  const printRows: [label: string, value: string][] = [];
  if (facts?.failed) printRows.push([t("spool.use.failed"), t("common.yes")]);
  // one decimal, not the whole grams of g(): a waste of 12.5 g must not read as 13 g
  if (facts && facts.wasteG !== null) printRows.push([t("prints.waste.label"), `${f.num(facts.wasteG, 1)} g`]);
  if (facts?.failReason) printRows.push([t("prints.reason.label"), t(failReasonKey(facts.failReason))]);
  if (facts?.project) printRows.push([t("prints.project"), facts.project]);

  return (
    <form action={action} className="space-y-4" data-testid="spool-event-review">
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="spoolId" value={spoolId} />
      <input type="hidden" name="change" value={live.change} />
      <input type="hidden" name="fingerprint" value={plan.fingerprint} />
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      <FormErrors errors={state.errors} />

      <section className="card">
        <h2 className="text-base font-semibold">{t(TITLE[plan.kind], { code: plan.spool.code })}</h2>
        <p className="mt-1 text-sm text-muted">{t(SUB[plan.kind])}</p>
        {nothing && <p className="mt-3 text-sm">{t("spool.event.review.nothing")}</p>}
      </section>

      {blocked && (
        <section className="card" data-testid="spool-event-review-blocked">
          <p className="text-sm text-danger">
            {plan.event.id === null
              ? t("spool.event.review.blockedAdd", { events: named(plan.blocked[0].eventIds) })
              : t("spool.event.review.blocked", { event: named([plan.event.id]), events: named(plan.blocked[0].eventIds) })}
          </p>
        </section>
      )}

      {plan.drift.length > 0 && (
        <section className="card" data-testid="spool-event-review-drift">
          <p className="text-sm text-warn">{t("spool.event.review.drift")}</p>
          <ul className="mt-2 ml-4 list-disc text-xs text-muted">
            {plan.drift.map((d) => (
              <li key={d.field}>
                {t(FIELD_LABEL[d.field])}: {fieldValue(d.field, d.stored)} → <span className="text-fg">{fieldValue(d.field, d.after)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(rows.length > 0 || printRows.length > 0) && (
        <section className="card" data-testid="spool-event-review-event">
          <h3 className="mb-2 text-sm font-semibold">{t("spool.event.review.event")}</h3>
          <DataTable>
            <thead>
              <tr>
                <th>{t("spool.event.review.field")}</th>
                <th>{t("spool.event.review.before")}</th>
                <th>{t("spool.event.review.after")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => (
                <tr key={k}>
                  <td>{t(EVENT_ROW_LABEL[k])}</td>
                  <td className="text-muted">{viewValue(k, plan.event.before)}</td>
                  <td className="font-medium">{viewValue(k, plan.event.after)}</td>
                </tr>
              ))}
              {printRows.map(([label, value]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td className="text-muted">{dash}</td>
                  <td className="font-medium [overflow-wrap:anywhere]">{value}</td>
                </tr>
              ))}
              <tr className="tabular-nums">
                <td>{t("spool.event.review.snapshot")}</td>
                <td className="text-muted">{snap(plan.snapshot.before)}</td>
                <td className="font-medium">{snap(plan.snapshot.after)}</td>
              </tr>
            </tbody>
          </DataTable>
        </section>
      )}

      <section className="card" data-testid="spool-event-review-spool">
        <h3 className="mb-2 text-sm font-semibold">{t("spool.event.review.spool", { code: plan.spool.code })}</h3>
        <DataTable>
          <thead>
            <tr>
              <th>{t("spool.event.review.field")}</th>
              <th>{t("spool.event.review.before")}</th>
              <th>{t("spool.event.review.after")}</th>
            </tr>
          </thead>
          <tbody>
            {plan.fields.map((x) => (
              <tr key={x.field} data-changed={x.changed ? "yes" : "no"}>
                <td>{t(FIELD_LABEL[x.field])}</td>
                <td className="text-muted">{fieldValue(x.field, x.before)}</td>
                <td className={x.changed ? "font-medium" : "text-muted"}>{fieldValue(x.field, x.after)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </section>

      {plan.laterEvents.length > 0 && (
        <section className="card" data-testid="spool-event-review-later">
          <h3 className="mb-2 text-sm font-semibold">{t("spool.event.review.later")}</h3>
          <ul className="space-y-1 text-sm">
            {plan.laterEvents.map((e) => (
              <li key={e.id} className="tabular-nums">
                <span className="text-faint">{f.date(e.at)}</span> <span className="font-medium">{t(spoolEventKey(e.type))}</span>:{" "}
                <span className="text-muted">{snap(e.before)}</span> → <span>{snap(e.after)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t("common.cancel")}
          </button>
        ) : (
          <Link href={cancelHref ?? "/catalog"} className="btn btn-ghost">
            {t("common.cancel")}
          </Link>
        )}
        {onBack && (
          <button type="button" className="btn" onClick={onBack}>
            {t("spool.event.review.back")}
          </button>
        )}
        <button className={plan.kind === "delete" ? "btn btn-danger" : "btn btn-primary"} disabled={pending || blocked || nothing}>
          {pending ? t("common.saving") : t(CONFIRM[plan.kind])}
        </button>
      </div>
    </form>
  );
}
