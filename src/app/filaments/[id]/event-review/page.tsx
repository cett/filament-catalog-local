import Link from "next/link";
import { notFound } from "next/navigation";
import { SpoolEventReviewPanel } from "@/components/filament-page/spool-event-review";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { spoolEventKey } from "@/lib/fields";
import { getMoneyScope } from "@/server/system-currency";
import { makeFormat } from "@/lib/format";
import { runForm } from "@/server/action";
import { getProfileFull } from "@/server/profiles";
import { changeText, parseChange } from "@/server/spool-event-form";
import { planSpoolEventChange } from "@/server/stock";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("spool.event.review.page") };
}

/** The same catalog addresses the add action may return to (see SAFE_RETURN in the actions). */
const SAFE_RETURN = /^\/catalog(\?[A-Za-z0-9_=&%.,+-]*)?$/;

type SP = Promise<{ spool?: string; change?: string; returnTo?: string }>;

/**
 * The summary of a new event that is dated before a stored one: it recalculates the later events and the spool, so the add form
 * sends the user here instead of writing. Opening the page writes nothing; the plan is computed from the change in the address
 * and only the approval on this page saves it. A broken or stale address shows the error, never a half summary.
 */
export default async function EventReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const { spool, change, returnTo } = await searchParams;
  const { t, locale } = await getT();
  const fm = makeFormat(locale, getMoneyScope());
  const full = /^\d+$/.test(id) ? getProfileFull(Number(id)) : null;
  const spoolId = Number(spool);
  const row = full?.spools.find((s) => s.id === spoolId);
  if (!full || !row) notFound();

  const home = `/filaments/${full.profile.id}#keszlet`;
  const ret = returnTo && SAFE_RETURN.test(returnTo) ? returnTo : undefined;
  // the plan of the change in the address; a broken or refused change is the translated message, never a half summary
  const r = await runForm(() => {
    const parsed = parseChange(change ?? "");
    return { plan: planSpoolEventChange(spoolId, parsed), text: changeText(parsed) };
  }, {});
  const plan = r.failed ? null : r.value.plan;
  const text = r.failed ? "" : r.value.text;
  const error = r.failed ? r.failed.errors.join(" · ") : null;
  const eventNames = Object.fromEntries(
    full.events.filter((e) => e.spoolId === spoolId).map((e) => [e.id, `${fm.date(e.at)} · ${t(spoolEventKey(e.type))}`]),
  );

  return (
    <>
      <PageHeader eyebrow={row.code} title={t("spool.event.review.page")} sub={t("spool.event.review.pageSub")} />
      {plan ? (
        <SpoolEventReviewPanel
          profileId={full.profile.id}
          spoolId={spoolId}
          review={{ plan, change: text }}
          eventNames={eventNames}
          returnTo={ret}
          cancelHref={ret ?? home}
        />
      ) : (
        <section className="card" role="alert">
          <p className="text-sm text-danger">{error}</p>
          <Link href={ret ?? home} className="btn mt-3 inline-flex">
            {t("spool.event.review.backToSpool")}
          </Link>
        </section>
      )}
    </>
  );
}
