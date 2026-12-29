// The label of one place (?place=<id>) or one spool (?spool=<code>): a preview at its real size and the print button.

import { notFound } from "next/navigation";
import { LabelSheet } from "@/components/label-sheet";
import { LabelUrlWarnings } from "@/components/label-url-warnings";
import { PrintButton } from "@/components/print-button";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { LABEL_SIZE_MM } from "@/lib/label-content";
import { spoolByCode, labelOf, type LabelTarget } from "@/server/labels";
import { labelUrlWarnings, resolveLabelBaseUrl } from "@/server/label-url";
import { locationTree } from "@/server/locations";
import { requestOrigin } from "@/server/request-origin";

// On paper only the label is left, one to a page. The rules live in this page and not in the global sheet: the page size must
// not follow the user to any other page.
const PRINT_CSS = `@media print {
  @page { size: ${LABEL_SIZE_MM.width}mm ${LABEL_SIZE_MM.height}mm; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; min-height: 0; }
  body > a, main > :not(.label-page), .label-page > :not(.label-sheet) { display: none !important; }
  main { margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .label-sheet { outline: 0 !important; margin: 0 !important; break-inside: avoid; }
}`;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("labels.title") };
}

/** What the address names, when it names exactly one thing that exists. */
function targetOf(place: string | undefined, spool: string | undefined): LabelTarget | null {
  if (place !== undefined && spool === undefined)
    return locationTree().some((n) => String(n.id) === place) ? { locationId: Number(place) } : null;
  if (spool !== undefined && place === undefined) return spoolByCode(spool) ? { spoolCode: spool } : null;
  return null;
}

export default async function LabelPage({ searchParams }: { searchParams: Promise<{ place?: string; spool?: string }> }) {
  const { place, spool } = await searchParams;
  const { t, locale } = await getT();
  const target = targetOf(place, spool);
  if (!target) notFound();
  const base = resolveLabelBaseUrl(await requestOrigin())!;
  const label = labelOf(target, base, locale);

  return (
    <div className="label-page space-y-4">
      <style>{PRINT_CSS}</style>
      <PageHeader title={t("labels.title")} sub={t("labels.sub")} />
      <LabelSheet label={label} qrAlt={t("labels.qrAlt", { url: label.url })} />
      <dl className="card text-sm">
        <dt className="text-faint">{t("labels.address")}</dt>
        <dd className="mono break-all">{label.url}</dd>
      </dl>
      <LabelUrlWarnings t={t} warnings={labelUrlWarnings(base)} />
      <div className="flex flex-wrap items-center gap-3">
        <PrintButton label={t("labels.print")} />
        <p className="text-sm text-muted">{t("labels.printHelp")}</p>
      </div>
    </div>
  );
}
