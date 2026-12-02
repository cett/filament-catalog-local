import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteProfileAction } from "@/app/actions";
import { Flash, OriginBadge, Section } from "@/components/ui";
import { getT } from "@/i18n/server";

import { makeFormat } from "@/lib/format";
import { FilamentDatasheet } from "@/components/filament-page/datasheet";
import { FilamentDocuments } from "@/components/filament-page/documents";
import { FilamentHeader } from "@/components/filament-page/header";
import { FilamentNotes } from "@/components/filament-page/notes";
import { FilamentPrintProfiles } from "@/components/filament-page/print-profiles";
import { FilamentPurchases } from "@/components/filament-page/purchases";
import { FilamentSources } from "@/components/filament-page/sources";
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

          <FilamentSources sources={sources} hidden={hidden} t={t} fm={fm} />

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
