// The labels of the chosen places (?place=<id>) and spools (?spool=<code>), both repeatable: the choice of the size and the
// fields, the preview and the print.

import { notFound } from "next/navigation";
import { LabelPrinter } from "@/components/label-printer";
import { LabelUrlWarnings } from "@/components/label-url-warnings";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { labelUrlWarnings, resolveLabelBaseUrl } from "@/server/label-url";
import { LABEL_SELECTION_MAX, labelSelection } from "@/server/labels";
import { requestOrigin } from "@/server/request-origin";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("labels.title") };
}

type Param = string | string[] | undefined;
const list = (v: Param): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

export default async function LabelPage({ searchParams }: { searchParams: Promise<{ place?: Param; spool?: Param }> }) {
  const { place, spool } = await searchParams;
  const { t, locale } = await getT();
  const chosen = { places: list(place), spools: list(spool) };
  if (chosen.places.length === 0 && chosen.spools.length === 0) notFound();
  const base = resolveLabelBaseUrl(await requestOrigin())!;
  const selection = labelSelection(chosen, base, locale);

  return (
    <div className="label-page space-y-4">
      <PageHeader title={t("labels.title")} sub={t("labels.sub")} />
      {selection.tooMany !== null ? (
        <p role="alert" className="card text-warn">
          {t("labels.tooMany", { n: selection.tooMany, max: LABEL_SELECTION_MAX })}
        </p>
      ) : (
        <>
          {selection.missing > 0 && (
            <p role="alert" className="card text-sm text-warn">
              {t("labels.missing", { count: selection.missing })}
            </p>
          )}
          {selection.items.length > 0 && (
            <>
              <LabelUrlWarnings t={t} warnings={labelUrlWarnings(base)} />
              <LabelPrinter items={selection.items} />
            </>
          )}
        </>
      )}
    </div>
  );
}
