import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, OriginBadge } from "@/components/ui";
import { getT } from "@/i18n/server";
import { getMoneyScope } from "@/server/system-currency";
import { makeFormat } from "@/lib/format";
import { dryingAdviceMap } from "@/lib/drying-advice";
import { moistureOf } from "@/lib/drying";
import { moistureLine } from "@/components/drying-badge";
import { ProjectDatalist } from "@/components/project-datalist";
import { FilamentAudit } from "@/components/filament-page/audit";
import { FilamentDangerZone } from "@/components/filament-page/danger-zone";
import { FilamentDatasheet } from "@/components/filament-page/datasheet";
import { FilamentDocuments } from "@/components/filament-page/documents";
import { FilamentHeader } from "@/components/filament-page/header";
import { FilamentNotes } from "@/components/filament-page/notes";
import { FilamentPrintProfiles } from "@/components/filament-page/print-profiles";
import { FilamentPurchases } from "@/components/filament-page/purchases";
import { FilamentSources } from "@/components/filament-page/sources";
import { FilamentSpecs } from "@/components/filament-page/specs";
import { FilamentSpools } from "@/components/filament-page/spools";
import { getUploadMaxBytes } from "@/server/app-settings";
import { getDryingThresholds } from "@/server/drying-settings";
import { pickerPlaces } from "@/server/location-view";
import { getProfileFull } from "@/server/profiles";
import { bagNamesOf, bagParentsOf, bagsOfSpools } from "@/server/stock/spool-bags";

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
  const fm = makeFormat(locale, getMoneyScope());
  const full = /^\d+$/.test(id) ? getProfileFull(Number(id)) : null;
  if (!full) notFound();
  const {
    profile: p,
    provenance: prov,
    spools,
    events,
    moves,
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
  // One thresholds read and one clock per render, the same for every spool of the page.
  const thresholds = getDryingThresholds();
  const advice = dryingAdviceMap(p, spools, thresholds, new Date());
  const moisture = moistureOf(p, thresholds);
  // what a new bag of a spool starts with, as the table's bag dialog: the place the domain picks, and the default name under each
  // place (a bag is not a place for a bag)
  const places = pickerPlaces();
  const spoolIds = spools.map((s) => s.id);
  const bagDefaults = {
    parents: bagParentsOf(spoolIds),
    names: bagNamesOf([null, ...places.filter((pl) => pl.kind !== "vacbag").map((pl) => pl.id)]),
  };

  return (
    <>
      <nav className="mb-4 text-xs text-muted" aria-label={t("filament.breadcrumb")}>
        <Link href="/catalog" className="hover:text-fg">
          {t("nav.catalog")}
        </Link>{" "}
        <span className="text-faint">/</span> {p.manufacturer}
      </nav>
      <Flash ok={ok} err={err} />

      <FilamentHeader p={p} t={t} fm={fm} O={O} moisture={moisture ? moistureLine(t, moisture) : null} />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <FilamentSpools
            spools={spools}
            events={events}
            moves={moves}
            items={items}
            purchases={purchases}
            allItems={allItems}
            profileId={p.id}
            netWeightG={p.netWeightG}
            drying={{ tempC: p.dryingTempC, hours: p.dryingTimeH }}
            advice={advice}
            places={places}
            bags={bagsOfSpools(spoolIds)}
            bagDefaults={bagDefaults}
            hidden={hidden}
            t={t}
            fm={fm}
          />
          <ProjectDatalist />

          <FilamentDatasheet p={p} prov={prov} sourceById={sourceById} O={O} t={t} fm={fm} locale={locale} />

          <FilamentSpecs specs={specs} sourceById={sourceById} t={t} fm={fm} />

          <FilamentPrintProfiles printProfiles={printProfiles} profileId={p.id} hidden={hidden} t={t} />

          <FilamentPurchases purchases={purchases} items={items} t={t} fm={fm} />
        </div>

        <div className="min-w-0 space-y-5">
          <FilamentNotes notes={notes} hidden={hidden} t={t} fm={fm} />

          <FilamentDocuments
            documents={documents}
            datasheetUrl={p.datasheetUrl}
            tdsUrl={p.tdsUrl}
            sdsUrl={p.sdsUrl}
            hidden={hidden}
            maxMb={getUploadMaxBytes() / (1024 * 1024)}
            t={t}
          />

          <FilamentSources sources={sources} hidden={hidden} t={t} fm={fm} />

          <FilamentAudit createdAt={p.createdAt} updatedAt={p.updatedAt} auditTrail={auditTrail} t={t} fm={fm} />

          <FilamentDangerZone profileId={p.id} t={t} />
        </div>
      </div>
    </>
  );
}
