import type { ReactNode } from "react";
import { deletePrintProfileAction } from "@/app/actions";
import { PrintProfileForm } from "@/components/filament-page/print-profile-form";
import { OriginBadge, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The print profiles section (`#profilok`): one card per saved profile with its settings and edit form, and the form for a
 * new one (open when there is none). `hidden` is the profileId input the page builds once for all its forms.
 */
export function FilamentPrintProfiles({
  printProfiles,
  profileId,
  hidden,
  t,
}: {
  printProfiles: ProfileFull["printProfiles"];
  profileId: number;
  hidden: ReactNode;
  t: T;
}) {
  return (
    <Section id="profilok" title={t("filament.pp.title", { count: printProfiles.length })}>
      <div className="grid gap-3 md:grid-cols-2">
        {printProfiles.map((pp) => (
          <article key={pp.id} className="rounded-xl border border-line bg-bg/40 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-medium">{pp.name}</h3>
                <p className="text-xs text-muted">
                  {[
                    pp.slicer,
                    pp.printer,
                    pp.nozzleDiameterMm ? `${pp.nozzleDiameterMm} mm ${pp.nozzleMaterial ?? ""}`.trim() : pp.nozzleMaterial,
                    pp.version,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </p>
              </div>
              <OriginBadge origin={pp.origin} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              {Object.entries(pp.settings).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-line/50 py-0.5">
                  <dt className="mono text-faint">{k}</dt>
                  <dd className="font-medium tabular-nums">{String(v)}</dd>
                </div>
              ))}
            </dl>
            {pp.notes && <p className="prose-pre mt-2 text-xs text-muted">{pp.notes}</p>}
            <details className="mt-3 no-print">
              <summary className="text-xs text-muted hover:text-fg">
                <span className="chev">▸</span> {t("filament.pp.edit")}
              </summary>
              <PrintProfileForm profileId={profileId} pp={pp} />
              <form action={deletePrintProfileAction} className="mt-2">
                {hidden}
                <input type="hidden" name="printProfileId" value={pp.id} />
                <button className="btn btn-danger btn-sm">{t("filament.pp.delete")}</button>
              </form>
            </details>
          </article>
        ))}
      </div>
      <details className="mt-4 no-print" open={printProfiles.length === 0}>
        <summary className="btn btn-sm inline-flex">
          <span className="chev">▸</span> {t("filament.pp.new")}
        </summary>
        <PrintProfileForm profileId={profileId} />
      </details>
    </Section>
  );
}
