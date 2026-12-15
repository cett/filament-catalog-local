import Link from "next/link";
import { notFound } from "next/navigation";
import { recalcPrintCostAction } from "@/app/actions";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat } from "@/lib/format";
import { loadPrint } from "@/server/prints";
import { planPrintCostRecalc, type PrintCostLineStatus } from "@/server/stock";
import { getMoneyScope } from "@/server/system-currency";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("prints.recalc.title") };
}

// Literal keys on purpose: the i18n check finds a key only where its text appears in the source.
const STATUS_KEY: Record<PrintCostLineStatus, string> = {
  changed: "prints.recalc.status.changed",
  filled: "prints.recalc.status.filled",
  same: "prints.recalc.status.same",
  "kept-unknown": "prints.recalc.status.keptUnknown",
  "kept-no-grams": "prints.recalc.status.keptNoGrams",
};

// Narrow screens: two columns, each cell names its column (the labels show below sm). From sm: one row of five columns, the
// header row shows the names. Neither layout puts two columns of text side by side in a box too narrow for its words.
const ROW = "grid grid-cols-2 gap-x-3 gap-y-1 py-2 text-sm sm:grid-cols-5 sm:gap-2 sm:py-1";
const LABEL = "text-muted sm:hidden";

/**
 * The review of the recalculation of one print at today's prices. It writes nothing: the plan is read here, and only the approval
 * (the form below, with the plan's fingerprint) saves it. A blocked plan or one with no change shows its message and no approval.
 */
export default async function RecalcPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const print = /^\d+$/.test(id) ? loadPrint(Number(id)) : null;
  if (!print) notFound();
  const { t, locale } = await getT();
  const fm = makeFormat(locale, getMoneyScope());
  const plan = planPrintCostRecalc(print.id);
  const money = (c: { amount: number; currency: string } | null) => (c ? fm.money(c.amount, c.currency) : t("prints.cost.unknown"));
  const canApprove = plan.changes > 0 && !plan.blocked;

  return (
    <>
      <PageHeader eyebrow={t("prints.eyebrow")} title={t("prints.recalc.title")} sub={t("prints.recalc.sub")} />
      <section className="card max-w-3xl space-y-4">
        {plan.lines.length === 0 ? (
          <p className="text-sm text-muted">{t("prints.recalc.nothing")}</p>
        ) : (
          <>
            <div className="space-y-1" data-testid="recalc-table">
              <div className="hidden text-xs font-medium text-muted sm:grid sm:grid-cols-5 sm:gap-2">
                <span>{t("prints.recalc.colDate")}</span>
                <span>{t("prints.recalc.colGrams")}</span>
                <span>{t("prints.recalc.colStatus")}</span>
                <span>{t("prints.recalc.colBefore")}</span>
                <span>{t("prints.recalc.colAfter")}</span>
              </div>
              {plan.lines.map((l) => (
                <div key={l.eventId} className={`${ROW} border-t border-line`}>
                  <span className="col-span-2 font-medium sm:col-span-1">{fm.date(l.at)}</span>
                  <span className="min-w-0 break-words tabular-nums">
                    <span className={LABEL}>{t("prints.recalc.colGrams")}: </span>
                    {l.grams === null ? "–" : l.grams}
                  </span>
                  <span className="min-w-0 break-words">
                    <span className={LABEL}>{t("prints.recalc.colStatus")}: </span>
                    {t(STATUS_KEY[l.status])}
                  </span>
                  <span className="min-w-0 break-words tabular-nums">
                    <span className={LABEL}>{t("prints.recalc.colBefore")}: </span>
                    {money(l.before)}
                  </span>
                  <span className="min-w-0 break-words tabular-nums">
                    <span className={LABEL}>{t("prints.recalc.colAfter")}: </span>
                    {money(l.after)}
                  </span>
                </div>
              ))}
              <div className={`${ROW} border-t border-line font-medium`}>
                <span className="col-span-2 sm:col-span-2">{t("prints.recalc.total")}</span>
                <span className="min-w-0 break-words tabular-nums">
                  <span className={LABEL}>{t("prints.recalc.colBefore")}: </span>
                  {money(plan.before)}
                </span>
                <span className="min-w-0 break-words tabular-nums">
                  <span className={LABEL}>{t("prints.recalc.colAfter")}: </span>
                  {money(plan.after)}
                </span>
              </div>
            </div>
            {plan.blocked ? (
              <p className="text-sm text-danger" role="alert">
                {t("prints.recalc.blocked")}
              </p>
            ) : plan.changes === 0 ? (
              <p className="text-sm text-muted">{t("prints.recalc.nothing")}</p>
            ) : (
              <p className="text-sm">{t("prints.recalc.warning")}</p>
            )}
          </>
        )}
        <div className="flex justify-end gap-2">
          <Link href={`/prints/${print.id}`} className="btn btn-ghost">
            {t("prints.recalc.back")}
          </Link>
          {canApprove ? (
            <form action={recalcPrintCostAction}>
              <input type="hidden" name="printId" value={print.id} />
              <input type="hidden" name="fingerprint" value={plan.fingerprint} />
              <button type="submit" className="btn btn-primary">
                {t("prints.recalc.confirm")}
              </button>
            </form>
          ) : null}
        </div>
      </section>
    </>
  );
}
