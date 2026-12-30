// The labels of the chosen places (?place=<id>) and spools (?spool=<code>), both repeatable: the choice of the size and the
// fields, the preview and the print.

import Link from "next/link";
import { notFound } from "next/navigation";
import { LabelBaseUrlForm } from "@/components/label-base-url-form";
import { LabelPrinter } from "@/components/label-printer";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { getLabelBaseUrl } from "@/server/app-settings";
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
  const viewed = await requestOrigin();
  const base = resolveLabelBaseUrl(viewed)!;
  const selection = labelSelection(chosen, base, locale);

  return (
    <div className="label-page space-y-4">
      <nav aria-label={t("labels.title")} className="no-print mb-1.5 text-sm text-muted">
        <Link href="/locations" className="link">
          {t("nav.locations")}
        </Link>{" "}
        / {t("labels.title")}
      </nav>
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
            <LabelPrinter
              items={selection.items}
              address={<LabelBaseUrlForm embedded stored={getLabelBaseUrl()} viewed={viewed} warnings={labelUrlWarnings(base)} />}
            />
          )}
        </>
      )}
    </div>
  );
}
