import type { ReactNode } from "react";
import { addSourceAction, deleteSourceAction } from "@/app/actions";
import { ExtLink, OriginBadge, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import { camelToSnake } from "@/lib/fields";
import { todayIso, type makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The sources section (`#forrasok`): the sources of the profile with their delete form, and the form for a new one (retrieved
 * today by default). `hidden` is the profileId input the page builds once for all its forms.
 */
export function FilamentSources({
  sources,
  hidden,
  t,
  fm,
}: {
  sources: ProfileFull["sources"];
  hidden: ReactNode;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <Section id="forrasok" title={t("filament.sources.title", { count: sources.length })}>
      {sources.length === 0 ? (
        <p className="mb-3 text-sm text-faint">{t("filament.sources.empty")}</p>
      ) : (
        <ul className="mb-4 space-y-3">
          {sources.map((s) => (
            <li key={s.id} className="rounded-xl border border-line bg-bg/40 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{s.title ?? t("filament.sources.noTitle")}</p>
                <form action={deleteSourceAction} className="no-print">
                  {hidden}
                  <input type="hidden" name="sourceId" value={s.id} />
                  <button className="text-xs text-faint hover:text-danger" aria-label={t("filament.sources.deleteAria")}>
                    ✕
                  </button>
                </form>
              </div>
              <p className="mt-0.5 text-xs">
                <ExtLink href={s.url} />
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <OriginBadge origin={s.sourceType} compact={false} /> {t("filament.sources.retrieved", { date: fm.date(s.retrievedAt) })}
              </p>
              {s.excerpt && (
                <blockquote className="mt-2 border-l-2 border-line-strong pl-2.5 text-xs italic text-muted">
                  {t("filament.sources.quote", { text: s.excerpt })}
                </blockquote>
              )}
              {s.fields.length > 0 && <p className="mono mt-2 text-[10.5px] text-faint">{s.fields.join(" · ")}</p>}
            </li>
          ))}
        </ul>
      )}
      <details className="no-print">
        <summary className="btn btn-sm inline-flex">
          <span className="chev">▸</span> {t("filament.sources.add")}
        </summary>
        <form action={addSourceAction} className="mt-3 space-y-2">
          {hidden}
          <input
            name="title"
            required
            className="input"
            placeholder={t("filament.sources.titlePlaceholder")}
            aria-label={t("filament.sources.titlePlaceholder")}
          />
          <input name="url" type="url" className="input" placeholder="https://…" aria-label={t("filament.sources.urlAria")} />
          <div className="flex gap-2">
            <select name="sourceType" className="input" aria-label={t("filament.sources.typeAria")}>
              <option value="manufacturer">{t("filament.sources.type.manufacturer")}</option>
              <option value="seller">{t("filament.sources.type.seller")}</option>
              <option value="secondary">{t("filament.sources.type.secondary")}</option>
              <option value="own">{t("filament.sources.type.own")}</option>
            </select>
            <input type="date" name="retrievedAt" defaultValue={todayIso()} className="input" aria-label={t("filament.sources.dateAria")} />
          </div>
          <input
            name="fields"
            className="input mono"
            placeholder={t("filament.sources.fieldsPlaceholder", { example: `${camelToSnake("nozzleTempMinC")}, density` })}
            aria-label={t("filament.sources.fieldsAria")}
          />
          <textarea
            name="excerpt"
            className="input"
            rows={2}
            maxLength={600}
            placeholder={t("filament.sources.excerptPlaceholder")}
            aria-label={t("filament.sources.excerptAria")}
          />
          <button className="btn btn-primary btn-sm">{t("common.save")}</button>
        </form>
      </details>
    </Section>
  );
}
