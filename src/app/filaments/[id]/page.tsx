import Link from "next/link";
import { notFound } from "next/navigation";
import { addSourceAction, deleteProfileAction, deleteSourceAction } from "@/app/actions";
import { ExtLink, Flash, OriginBadge, Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { camelToSnake } from "@/lib/fields";
import { makeFormat, todayIso } from "@/lib/format";
import { FilamentDatasheet } from "@/components/filament-page/datasheet";
import { FilamentDocuments } from "@/components/filament-page/documents";
import { FilamentHeader } from "@/components/filament-page/header";
import { FilamentNotes } from "@/components/filament-page/notes";
import { FilamentPrintProfiles } from "@/components/filament-page/print-profiles";
import { FilamentPurchases } from "@/components/filament-page/purchases";
import { FilamentSpecs } from "@/components/filament-page/specs";
import { FilamentSpools } from "@/components/filament-page/spools";
import { getProfileFull } from "@/server/profiles";

type SP = Promise<{ ok?: string; err?: string }>;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { t } = await getT();
  const full = /^\d+$/.test(id) ? getProfileFull(Number(id)) : null;
  return {
    title: full
      ? `${full.profile.productName}${full.profile.colorName ? ` – ${full.profile.colorName}` : ""}`
      : t("filament.notFoundTitle"),
  };
}

export default async function FilamentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const { ok, err } = await searchParams;
  const { t, locale } = await getT();
  const fm = makeFormat(locale);
  const full = /^\d+$/.test(id) ? getProfileFull(Number(id)) : null;
  if (!full) notFound();
  const {
    profile: p,
    provenance: prov,
    spools,
    events,
    purchases,
    items,
    allItems,
    specs,
    sources,
    notes,
    printProfiles,
    documents,
    auditTrail,
  } = full;
  const O = (k: string) => <OriginBadge origin={prov[k]?.origin} />;
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const hidden = <input type="hidden" name="profileId" value={p.id} />;

  return (
    <>
      <nav className="mb-4 text-xs text-muted" aria-label={t("filament.breadcrumb")}>
        <Link href="/catalog" className="hover:text-fg">
          {t("nav.catalog")}
        </Link>{" "}
        <span className="text-faint">/</span> {p.manufacturer}
      </nav>
      <Flash ok={ok} err={err} />

      <FilamentHeader p={p} t={t} fm={fm} O={O} />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <FilamentSpools
            spools={spools}
            events={events}
            items={items}
            purchases={purchases}
            allItems={allItems}
            profileId={p.id}
            netWeightG={p.netWeightG}
            hidden={hidden}
            t={t}
            fm={fm}
          />

          <FilamentDatasheet p={p} prov={prov} sourceById={sourceById} O={O} t={t} fm={fm} />

          <FilamentSpecs specs={specs} sourceById={sourceById} t={t} fm={fm} />

          {/* ---- nyomtatási profilok ---- */}
          <FilamentPrintProfiles printProfiles={printProfiles} profileId={p.id} hidden={hidden} t={t} />

          <FilamentPurchases purchases={purchases} items={items} t={t} fm={fm} />
        </div>

        <div className="space-y-5">
          <FilamentNotes notes={notes} hidden={hidden} t={t} fm={fm} />

          <FilamentDocuments
            documents={documents}
            datasheetUrl={p.datasheetUrl}
            tdsUrl={p.tdsUrl}
            sdsUrl={p.sdsUrl}
            hidden={hidden}
            t={t}
          />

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
                      <OriginBadge origin={s.sourceType} compact={false} />{" "}
                      {t("filament.sources.retrieved", { date: fm.date(s.retrievedAt) })}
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
                  <input
                    type="date"
                    name="retrievedAt"
                    defaultValue={todayIso()}
                    className="input"
                    aria-label={t("filament.sources.dateAria")}
                  />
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

          <Section title={t("filament.audit.title")}>
            <p className="mb-3 text-xs text-faint">
              {t("filament.audit.dates", { created: fm.dateTime(p.createdAt), updated: fm.dateTime(p.updatedAt) })}
            </p>
            <ol className="space-y-2 border-l border-line pl-3 text-xs">
              {auditTrail.map((a) => (
                <li key={a.id}>
                  <span className="text-faint">{fm.dateTime(a.at)}</span>
                  <br />
                  <span className="text-muted">{a.summary}</span>
                </li>
              ))}
            </ol>
          </Section>

          <section className="card border-danger/25 no-print">
            <h2 className="mb-2 text-sm font-semibold text-danger">{t("filament.danger.title")}</h2>
            <p className="mb-3 text-xs text-muted">{t("filament.danger.text")}</p>
            <form action={deleteProfileAction}>
              <input type="hidden" name="id" value={p.id} />
              <button className="btn btn-danger btn-sm">{t("filament.danger.delete")}</button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
