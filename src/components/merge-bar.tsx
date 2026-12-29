"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { Field } from "@/components/field";
import { useLocale, useT } from "@/i18n/client";
import { makeFormat } from "@/lib/format";
import { PROJECT_LIST_ID, PROJECT_MAX } from "@/server/stock/print-project";

/**
 * The header checkbox of the merge column: ticks or clears every print checkbox of the page. It clicks each one, not sets
 * it, so the form's change handler in MergeBar sees every change and counts the ticked prints again.
 */
export function SelectAll({ label }: { label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      onChange={(e) => {
        const target = e.currentTarget.checked;
        const boxes = e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? [];
        boxes.forEach((b) => {
          if (b.checked !== target) b.click();
        });
      }}
    />
  );
}

/** One print of the page, as the merge dialog needs it: prepared on the server, passed in as plain values. */
export interface MergeRow {
  id: number;
  label: string;
  unnamed: boolean;
  at: string;
  usedG: number;
  cost: { amount: number; currency: string } | null;
  printerProfileId: number | null;
  printerName: string | null;
  spools: { id: number; code: string }[];
}

/**
 * The merge form of the print list. The table is a server component passed in as children: its first column holds one
 * checkbox per print (name `ids`), and this bar counts the ticked ones. Two or more open the merge dialog, where one
 * ticked print is kept (name `target`) and the rest are merged into it through `action`. The same ticks take a project
 * through `projectAction`, from one ticked print on.
 */
export function MergeBar({
  action,
  projectAction,
  rows,
  children,
}: {
  action: (fd: FormData) => void | Promise<void>;
  projectAction: (mode: "set" | "clear", fd: FormData) => void | Promise<void>;
  rows: MergeRow[];
  children: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const f = makeFormat(locale);
  const formRef = useRef<HTMLFormElement>(null);
  const [ticked, setTicked] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);

  // A change on a checkbox reaches the form's change handler (React's onChange bubbles); the ticked ids are read from the DOM.
  // The rows change when the page or the filter changes, and the table is then a new one: the count is read again on every
  // new set of rows, and on mount (a restored page may still have ticked boxes).
  useEffect(() => {
    recount();
  }, [rows]);

  function recount() {
    const boxes = formRef.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? [];
    setTicked(
      Array.from(boxes)
        .filter((b) => b.checked)
        .map((b) => Number(b.value)),
    );
  }

  const chosen = useMemo(() => rows.filter((r) => ticked.includes(r.id)), [rows, ticked]);
  // the kept print: a named one wins over an unnamed one, then the earliest date (the list's own order is not assumed)
  const defaultTarget = useMemo(() => {
    const byName = [...chosen].sort((a, b) => Number(a.unnamed) - Number(b.unnamed) || a.at.localeCompare(b.at));
    return byName[0]?.id;
  }, [chosen]);

  const grams = chosen.reduce((a, r) => a + r.usedG, 0);
  const codes = Array.from(new Map(chosen.flatMap((r) => r.spools).map((s) => [s.id, s.code])).values());
  // the currencies of the known costs only: an unknown cost is judged by its own rule (every cost known), not by a currency
  const currencies = new Set(chosen.flatMap((r) => (r.cost ? [r.cost.currency] : [])));
  const costKnown = chosen.every((r) => r.cost) && currencies.size === 1;
  const cost = costKnown ? chosen.reduce((a, r) => a + (r.cost?.amount ?? 0), 0) : null;
  const printers = new Set(chosen.map((r) => r.printerProfileId));
  const printersDiffer = printers.size > 1;

  return (
    <form ref={formRef} action={action} onChange={recount}>
      {children}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {ticked.length >= 2 ? t("prints.merge.count", { count: f.num(ticked.length) }) : t("prints.merge.pickMore")}{" "}
          <span className="text-faint">{t("prints.merge.pageOnly")}</span>
        </p>
        <button ref={openButtonRef} type="button" className="btn" disabled={ticked.length < 2} onClick={() => setOpen(true)}>
          {t("prints.merge.open")}
        </button>
      </div>

      {open && (
        <Dialog
          onClose={() => {
            setOpen(false);
            openButtonRef.current?.focus();
          }}
          labelledBy="merge-dialog-title"
          describedBy="merge-dialog-hint"
          className="card w-full max-w-lg space-y-4"
        >
          <h2 id="merge-dialog-title" className="text-lg font-semibold">
            {t("prints.merge.dialogTitle")}
          </h2>
          <p id="merge-dialog-hint" className="text-sm text-muted">
            {t("prints.merge.hint")}
          </p>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm text-muted">{t("prints.merge.pick")}</legend>
            {chosen.map((r) => (
              <label key={r.id} className="flex items-start gap-3 rounded-lg border border-line p-2.5">
                <input type="radio" name="target" value={r.id} defaultChecked={r.id === defaultTarget} className="mt-1" />
                <span className="min-w-0">
                  <span className={r.unnamed ? "italic text-faint" : "font-medium"}>{r.label}</span>
                  <span className="block text-sm text-muted tabular-nums">
                    {f.date(r.at)} · {f.num(r.usedG, 1)} g
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">{t("prints.merge.preview.grams")}</dt>
            <dd className="tabular-nums">{f.num(grams, 1)} g</dd>
            <dt className="text-muted">{t("prints.merge.preview.spools")}</dt>
            <dd className="mono">{codes.join(", ") || "—"}</dd>
            <dt className="text-muted">{t("prints.merge.preview.cost")}</dt>
            <dd className="tabular-nums">{cost == null ? t("prints.cost.unknown") : f.money(cost, chosen[0].cost?.currency ?? "")}</dd>
            <dt className="text-muted">{t("prints.merge.preview.printer")}</dt>
            <dd>
              {printersDiffer
                ? t("prints.merge.printer")
                : chosen[0]?.printerProfileId == null
                  ? "—"
                  : chosen[0].printerName?.trim()
                    ? chosen[0].printerName
                    : t("prints.printer.unnamed", { id: String(chosen[0].printerProfileId) })}
            </dd>
          </dl>
          <div className="flex justify-end gap-3">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              {t("prints.merge.cancel")}
            </button>
            <button type="submit" className="btn btn-primary">
              {t("prints.merge.button")}
            </button>
          </div>
        </Dialog>
      )}

      {/* after the dialog on purpose: Enter submits with the form's first submit button, which in the open dialog must be Merge */}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label={t("prints.project.bulk")}>
          <input name="setProject" list={PROJECT_LIST_ID} className="input" maxLength={PROJECT_MAX} autoComplete="off" />
        </Field>
        {/* the mode goes in the call: React does not send the name of a button that has its own formAction */}
        <button type="submit" className="btn" disabled={ticked.length === 0} formAction={(fd) => projectAction("set", fd)}>
          {t("prints.project.set")}
        </button>
        <button type="submit" className="btn btn-ghost" disabled={ticked.length === 0} formAction={(fd) => projectAction("clear", fd)}>
          {t("prints.project.clear")}
        </button>
      </div>
    </form>
  );
}
