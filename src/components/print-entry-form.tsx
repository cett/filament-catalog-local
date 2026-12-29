"use client";

import Link from "next/link";
import { useState } from "react";
import { Empty } from "@/components/empty";
import { Field } from "@/components/field";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import { PROJECT_LIST_ID, PROJECT_MAX } from "@/server/stock/print-project";
import { failReasonOptions } from "@/server/stock/print-waste";

// The most spool lines one print can have. The server checks the same limit (PRINT_ENTRY_MAX_LINES in server/stock/print-entry.ts).
const MAX_LINES = 20;

type Line = { spoolId: string; usedG: string };

/**
 * The multi-spool entry: a print's name, date, note and failed flag, and one line per spool with the grams used on it.
 * The lines travel as one JSON field; the action writes them all in one transaction, or none.
 */
export function PrintEntryForm({
  action,
  spools,
  printers,
  today,
}: {
  action: (fd: FormData) => void | Promise<void>;
  spools: { id: number; label: string }[];
  /** the printer profiles: one is set silently, two or more are a choice (the active one is the default) */
  printers: { id: number; name: string | null; active: boolean }[];
  today: string;
}) {
  const t = useT();
  const printerLabel = (p: { id: number; name: string | null }) =>
    p.name?.trim() ? p.name : t("prints.printer.unnamed", { id: String(p.id) });
  const defaultPrinter = printers.find((p) => p.active) ?? printers[0];
  const [lines, setLines] = useState<Line[]>([{ spoolId: "", usedG: "" }]);
  const [failed, setFailed] = useState(false);
  const set = (i: number, patch: Partial<Line>) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  if (spools.length === 0) return <Empty title={t("prints.new.none")} />;

  return (
    <form action={action} className="card max-w-2xl space-y-4">
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <Field label={t("prints.new.name")}>
        <input name="name" className="input" maxLength={2000} required />
      </Field>
      <Field label={t("prints.project")}>
        <input name="project" list={PROJECT_LIST_ID} className="input" maxLength={PROJECT_MAX} autoComplete="off" />
      </Field>
      <Field label={t("prints.new.at")}>
        <input name="at" type="date" defaultValue={today} className="input" required />
      </Field>
      <Field label={t("prints.new.note")}>
        <textarea name="note" className="input" rows={2} maxLength={2000} />
      </Field>
      {printers.length === 1 ? <input type="hidden" name="printer" value={String(printers[0].id)} /> : null}
      {printers.length >= 2 ? (
        <Field label={t("prints.printer.label")}>
          <Select
            name="printer"
            defaultValue={defaultPrinter ? String(defaultPrinter.id) : ""}
            placeholder={t("prints.printer.none")}
            options={printers.map((p) => ({ value: String(p.id), label: printerLabel(p) }))}
          />
        </Field>
      ) : null}
      <label className="flex items-center gap-2">
        <input type="checkbox" name="failed" value="1" checked={failed} onChange={(e) => setFailed(e.target.checked)} />
        <span>{t("prints.new.failed")}</span>
      </label>
      {failed ? (
        <Field label={t("prints.reason.label")}>
          <Select name="failReason" placeholder={t("prints.reason.none")} options={failReasonOptions(t)} />
          <span className="mt-1 block text-xs text-muted">{t("prints.reason.hint")}</span>
        </Field>
      ) : (
        <Field label={t("prints.waste.label")}>
          <input name="wasteG" className="input" inputMode="decimal" autoComplete="off" />
          <span className="mt-1 block text-xs text-muted">{t("prints.waste.hint")}</span>
        </Field>
      )}
      <fieldset className="space-y-2">
        <legend className="label">{t("prints.new.lines")}</legend>
        <p className="text-xs text-muted">{t("spool.use.gramsHint")}</p>
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <Field label={t("prints.new.spool")}>
              <Select
                value={l.spoolId}
                onChange={(e) => set(i, { spoolId: e.target.value })}
                required
                placeholder={t("prints.new.pick")}
                options={spools.map((s) => ({ value: String(s.id), label: s.label }))}
              />
            </Field>
            <Field label={t("prints.new.grams")}>
              <input className="input" inputMode="decimal" value={l.usedG} onChange={(e) => set(i, { usedG: e.target.value })} />
            </Field>
            {lines.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLines((xs) => xs.filter((_, j) => j !== i))}>
                {t("prints.new.removeLine")}
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="btn btn-sm"
          disabled={lines.length >= MAX_LINES}
          onClick={() => setLines((xs) => [...xs, { spoolId: "", usedG: "" }])}
        >
          {t("prints.new.addLine")}
        </button>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Link href="/prints" className="btn btn-ghost">
          {t("prints.new.back")}
        </Link>
        <button type="submit" className="btn btn-primary">
          {t("prints.new.save")}
        </button>
      </div>
    </form>
  );
}
