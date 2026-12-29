"use client";

// The conversion page: what to do with each location text and which storage methods get bags, then a preview and an apply.
// The apply button works only on the preview of the very choice on screen; the server checks the fingerprint again.

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { applyLocationConvertAction, previewLocationConvertAction } from "@/app/location-actions";
import { DataTable } from "@/components/data-table";
import { FormErrors } from "@/components/form-errors";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import type { ConvertFormState } from "@/lib/location-convert-form";
import { joinLocationPath } from "@/lib/location-path";
import type { ConvertAction, ConvertPlan, ConvertStorageMethod, ConvertText } from "@/server/location-convert";

// Written out as literals on purpose: the i18n check finds a key only where its text appears in the source.
const ACTION_LABEL: Record<ConvertAction, string> = {
  new_root: "locations.convert.action.new_root",
  path: "locations.convert.action.path",
  existing: "locations.convert.action.existing",
  keep: "locations.convert.action.keep",
};
const SKIP_LABEL: Record<ConvertPlan["bagsSkipped"][number]["reason"], string> = {
  already_bagged: "locations.convert.skip.already_bagged",
  in_slot: "locations.convert.skip.in_slot",
  text_kept: "locations.convert.skip.text_kept",
};
const PROBLEM_LABEL: Record<ConvertPlan["problems"][number]["code"], string> = {
  slot_taken: "locations.convert.problem.slot_taken",
  under_slot: "locations.convert.problem.under_slot",
  name: "locations.convert.problem.name",
  path_too_long: "locations.convert.problem.path_too_long",
  unknown_location: "locations.convert.problem.unknown_location",
};

interface Choice {
  action: ConvertAction;
  locationId: number | null;
}

interface Props {
  texts: ConvertText[];
  methods: ConvertStorageMethod[];
  places: { id: number; path: string }[];
}

function Step({ n, title, note }: { n: number; title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/15 text-sm font-bold text-accent-soft"
      >
        {n}
      </span>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {note && <span className="text-xs text-muted">{note}</span>}
    </div>
  );
}

function Preview({ plan }: { plan: ConvertPlan }) {
  const t = useT();
  const stats = [
    { value: plan.counts.newPlaces, label: t("locations.convert.stat.places"), tone: "text-accent-soft" },
    { value: plan.counts.linkedSpools, label: t("locations.convert.stat.linked"), tone: "text-ok" },
    { value: plan.counts.bags, label: t("locations.convert.stat.bags"), tone: "text-teal" },
    { value: plan.counts.keptSpools, label: t("locations.convert.stat.kept"), tone: "text-muted" },
  ];
  const lines = [
    ...plan.newPlaces.map((p) => ({ key: `new-${p.path}`, tag: t("locations.convert.line.new"), tone: "badge-accent", text: p.path })),
    ...plan.links.map((l) => ({
      key: `link-${l.text}`,
      tag: t("locations.convert.line.link"),
      tone: "badge-ok",
      text: t("locations.convert.line.linkText", { text: l.text, path: l.path, count: l.spoolCodes.length }),
    })),
    ...plan.bags.map((b) => ({
      key: `bag-${b.spoolCode}`,
      tag: t("locations.convert.line.bag"),
      tone: "badge-teal",
      text: `${b.spoolCode} → ${b.path}`,
    })),
    ...plan.bagsSkipped.map((b) => ({
      key: `skip-${b.spoolCode}`,
      tag: t("locations.convert.line.skip"),
      tone: "badge-warn",
      text: `${b.spoolCode}: ${t(SKIP_LABEL[b.reason])}`,
    })),
    // one line for all of them: the status of a spool is not touched here
    ...(plan.sealedInSlots.length
      ? [
          {
            key: "sealed",
            tag: t("locations.convert.line.sealed"),
            tone: "badge-warn",
            text: t("locations.convert.line.sealedText", { codes: plan.sealedInSlots.map((s) => s.spoolCode).join(", ") }),
          },
        ]
      : []),
    ...plan.kept.map((k) => ({
      key: `keep-${k.text}`,
      tag: t("locations.convert.line.keep"),
      tone: "",
      text: t("locations.convert.line.keepText", { text: k.text, count: k.spools }),
    })),
  ];
  return (
    <div className="space-y-3.5">
      {plan.problems.length > 0 && (
        <FormErrors
          errors={plan.problems.map((p) => {
            const problem = t(PROBLEM_LABEL[p.code], { detail: p.detail });
            return p.text === null ? problem : t("locations.convert.problem.withText", { text: p.text, problem });
          })}
        />
      )}
      <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {stats.map((s) => (
          <li key={s.label} className="rounded-xl border border-line px-3.5 py-3">
            <span className={`block text-2xl font-bold ${s.tone}`}>{s.value}</span>
            <span className="text-xs text-muted">{s.label}</span>
          </li>
        ))}
      </ul>
      <ul className="space-y-1.5 text-sm">
        {lines.map((line) => (
          <li key={line.key} className="flex items-start gap-2.5">
            <span className={`badge ${line.tone}`}>{line.tag}</span>
            <span className="min-w-0 break-words">{line.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConvertBoard({ texts, methods, places }: Props) {
  const t = useT();
  const [changed, setChanged] = useState<Record<string, Choice>>({});
  const [ticked, setTicked] = useState<string[]>([]);
  const [state, dispatch, pending] = useActionState<ConvertFormState, { apply: boolean; fd: FormData }>(
    async (prev, { apply, fd }) => {
      if (!apply) return previewLocationConvertAction(prev, fd);
      const result = await applyLocationConvertAction(prev, fd);
      // what was carried out is not chosen any more: the page shows what is left
      if (result.done) {
        setChanged({});
        setTicked([]);
      }
      return result;
    },
    { errors: [] },
  );

  const choiceOf = (row: ConvertText): Choice => changed[row.text] ?? row.suggestion;
  const choose = (row: ConvertText, patch: Partial<Choice>) => setChanged({ ...changed, [row.text]: { ...choiceOf(row), ...patch } });
  // only what is still listed: a text that was taken over must not be sent again
  const choice = JSON.stringify({
    items: texts.map((row) => {
      const { action, locationId } = choiceOf(row);
      return { text: row.text, action, locationId: action === "existing" ? locationId : null };
    }),
    bagStorageMethods: methods.map((m) => m.text).filter((m) => ticked.includes(m)),
  });
  const missingTarget = texts.some((row) => choiceOf(row).action === "existing" && choiceOf(row).locationId === null);

  const review = state.review;
  const fresh = review !== undefined && review.choice === choice;
  const writes = fresh && review.plan.counts.linkedSpools + review.plan.counts.bags > 0;
  const applicable = writes && review.plan.problems.length === 0;

  const send = (apply: boolean) => {
    const fd = new FormData();
    fd.set("choice", choice);
    if (apply) fd.set("fingerprint", review!.plan.fingerprint);
    startTransition(() => dispatch({ apply, fd }));
  };

  const result = (row: ConvertText) => {
    const { action } = choiceOf(row);
    if (action === "new_root") return t("locations.convert.result.newRoot", { name: row.text });
    if (action === "path")
      return t("locations.convert.result.path", { path: joinLocationPath(row.text.split("/").map((level) => level.trim())) });
    return t("locations.convert.result.keep");
  };

  return (
    <div className="space-y-4">
      {state.done && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
          <span className="min-w-0 flex-1 basis-72">
            {t("locations.convert.done", {
              places: state.done.newPlaces,
              spools: state.done.linkedSpools,
              bags: state.done.bags,
              kept: state.done.keptSpools,
            })}
          </span>
          <Link href="/locations" className="btn btn-sm">
            {t("locations.convert.done.link")}
          </Link>
        </div>
      )}

      <section className="card min-w-0 space-y-3" aria-label={t("locations.convert.texts.title")}>
        <Step
          n={1}
          title={t("locations.convert.texts.title")}
          note={t("locations.convert.texts.count", { texts: texts.length, spools: texts.reduce((sum, row) => sum + row.spools, 0) })}
        />
        {texts.length === 0 ? (
          <p className="text-sm text-muted">{t("locations.convert.texts.none")}</p>
        ) : (
          <DataTable tableClassName="min-w-[760px]">
            <thead>
              <tr>
                <th scope="col">{t("locations.convert.col.text")}</th>
                <th scope="col">{t("locations.convert.col.spools")}</th>
                <th scope="col">{t("locations.convert.action")}</th>
                <th scope="col">{t("locations.convert.col.result")}</th>
              </tr>
            </thead>
            <tbody>
              {texts.map((row) => {
                const { action, locationId } = choiceOf(row);
                return (
                  <tr key={row.text}>
                    {/* the user's own text, a future place name: the look of a column header (small capitals, faint) is taken off */}
                    <th
                      scope="row"
                      className="mono static max-w-64 border-line/60 align-middle text-left text-sm font-normal normal-case tracking-normal text-fg [overflow-wrap:anywhere]"
                    >
                      {row.text}
                    </th>
                    <td className="mono">{row.spools}</td>
                    <td>
                      <Select
                        aria-label={`${t("locations.convert.action")}: ${row.text}`}
                        value={action}
                        onChange={(e) => choose(row, { action: e.target.value as ConvertAction })}
                        options={(Object.keys(ACTION_LABEL) as ConvertAction[])
                          // a text with "/" cannot be one name
                          .filter((a) => a !== "new_root" || !row.text.includes("/"))
                          .map((a) => ({ value: a, label: t(ACTION_LABEL[a]) }))}
                      />
                    </td>
                    <td className="max-w-96 [overflow-wrap:anywhere]">
                      {action === "existing" ? (
                        <Select
                          aria-label={`${t("locations.convert.target")}: ${row.text}`}
                          value={String(locationId ?? "")}
                          onChange={(e) => choose(row, { locationId: e.target.value === "" ? null : Number(e.target.value) })}
                          placeholder={t("locations.convert.target.placeholder")}
                          options={places.map((p) => ({ value: String(p.id), label: p.path }))}
                        />
                      ) : (
                        <span className={action === "keep" ? "text-muted" : undefined}>{result(row)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </section>

      <section className="card space-y-3" aria-label={t("locations.convert.bags.title")}>
        <Step n={2} title={t("locations.convert.bags.title")} />
        <p className="text-sm text-muted">{t(methods.length ? "locations.convert.bags.hint" : "locations.convert.bags.none")}</p>
        {methods.map((m) => (
          <label key={m.text} className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={ticked.includes(m.text)}
              onChange={(e) => setTicked(e.target.checked ? [...ticked, m.text] : ticked.filter((x) => x !== m.text))}
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{m.text}</span> · {t("locations.convert.bags.method", { count: m.spools })}
            </span>
          </label>
        ))}
      </section>

      <section className="card space-y-3.5" aria-label={t("locations.convert.preview.title")}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <Step n={3} title={t("locations.convert.preview.title")} />
          </div>
          <button type="button" className="btn" disabled={pending || missingTarget} onClick={() => send(false)}>
            {t("locations.convert.preview")}
          </button>
          <button type="button" className="btn btn-primary" disabled={pending || !applicable} onClick={() => send(true)}>
            {t("locations.convert.apply")}
          </button>
        </div>
        <FormErrors errors={state.errors} />
        {missingTarget && <p className="text-sm text-warn">{t("locations.convert.preview.missingTarget")}</p>}
        {review && !fresh && !state.done && (
          <p role="status" className="text-sm text-warn">
            {t("locations.convert.preview.stale")}
          </p>
        )}
        {!review && !state.done && <p className="text-sm text-muted">{t("locations.convert.preview.none")}</p>}
        {fresh && <Preview plan={review.plan} />}
      </section>
    </div>
  );
}
