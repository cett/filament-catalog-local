import Link from "next/link";
import { notFound } from "next/navigation";
import { updatePrintAction } from "@/app/actions";
import { Field } from "@/components/field";
import { ProjectDatalist } from "@/components/project-datalist";
import { Select } from "@/components/select";
import { StatusIcon } from "@/components/status-icon";
import { Flash, PageHeader, SpoolCodeLink } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat } from "@/lib/format";
import { listPrinterChoices, loadPrint, printCost, printSpools } from "@/server/prints";
import { PROJECT_LIST_ID, PROJECT_MAX } from "@/server/stock/print-project";
import { failReasonOptions } from "@/server/stock/print-waste";
import { getMoneyScope } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("prints.edit.title") };
}

export default async function EditPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { t, locale } = await getT();
  const print = /^\d+$/.test(id) ? loadPrint(Number(id)) : null;
  if (!print) notFound();
  const spools = printSpools(print.id);
  const cost = printCost(print.id);
  const printers = listPrinterChoices();
  return (
    <>
      <PageHeader
        eyebrow={t("prints.eyebrow")}
        title={
          <>
            {t("prints.edit.title")}{" "}
            <StatusIcon ok={!print.failed} label={print.failed ? t("prints.status.failed") : t("prints.status.ok")} />
          </>
        }
        sub={t("prints.edit.sub")}
      />
      <Flash ok={sp.ok} err={sp.err} />
      <form action={updatePrintAction} className="card max-w-xl space-y-4">
        <input type="hidden" name="id" value={print.id} />
        <Field label={t("prints.edit.name")}>
          <input name="name" defaultValue={print.name} className="input" maxLength={200} />
        </Field>
        <Field label={t("prints.project")}>
          <input
            name="project"
            defaultValue={print.project ?? ""}
            list={PROJECT_LIST_ID}
            className="input"
            maxLength={PROJECT_MAX}
            autoComplete="off"
          />
        </Field>
        <ProjectDatalist />
        <Field label={t("prints.edit.note")}>
          <textarea name="note" defaultValue={print.note ?? ""} className="input" rows={3} maxLength={2000} />
        </Field>
        {printers.length >= 2 ? (
          <Field label={t("prints.printer.label")}>
            <Select
              name="printer"
              defaultValue={print.printerProfileId ? String(print.printerProfileId) : ""}
              placeholder={t("prints.printer.none")}
              options={printers.map((p) => ({
                value: String(p.id),
                label: p.name?.trim() ? p.name : t("prints.printer.unnamed", { id: String(p.id) }),
              }))}
            />
          </Field>
        ) : null}
        <label className="flex items-center gap-2">
          <input type="checkbox" name="failed" value="1" defaultChecked={print.failed} />
          <span>{t("prints.edit.failed")}</span>
        </label>
        {/* both are here, the form works without JavaScript: the action reads the one the failed box allows */}
        <Field label={t("prints.waste.label")}>
          <input name="wasteG" defaultValue={print.wasteG ?? ""} className="input" inputMode="decimal" autoComplete="off" />
          <span className="mt-1 block text-xs text-muted">{t("prints.waste.hint")}</span>
        </Field>
        <Field label={t("prints.reason.label")}>
          <Select
            name="failReason"
            defaultValue={print.failReason ?? ""}
            placeholder={t("prints.reason.none")}
            options={failReasonOptions(t)}
          />
          <span className="mt-1 block text-xs text-muted">{t("prints.reason.hint")}</span>
        </Field>
        <div className="flex justify-end gap-2">
          <Link href="/prints" className="btn btn-ghost">
            {t("prints.edit.back")}
          </Link>
          <button type="submit" className="btn btn-primary">
            {t("prints.edit.save")}
          </button>
        </div>
      </form>
      {spools.length > 0 ? (
        <section className="card mt-4 max-w-xl">
          <h2 className="mb-2 font-medium">{t("prints.spools.title")}</h2>
          <ul className="space-y-1 text-sm">
            {spools.map((s) => (
              <li key={s.id}>
                <SpoolCodeLink profileId={s.profileId} spoolId={s.id} code={s.code} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm tabular-nums">
            <span className="text-muted">{t("prints.cost.label")}: </span>
            {cost ? (
              makeFormat(locale, getMoneyScope()).money(cost.amount, cost.currency)
            ) : (
              <span className="italic text-faint">{t("prints.cost.unknown")}</span>
            )}
          </p>
          <p className="mt-1 text-xs text-muted">{t("prints.cost.note")}</p>
          <div className="mt-3">
            <Link href={`/prints/${print.id}/recalc`} className="btn">
              {t("prints.recalc.button")}
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
