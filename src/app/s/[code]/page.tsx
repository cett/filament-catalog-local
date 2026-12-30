// What a scanned spool label opens: what the spool is, what is left on it, where it is, and recording a drying. Made for a
// phone. The drying goes through the event form of the filament page and its action: there is no second writer.

import Link from "next/link";
import { notFound } from "next/navigation";
import { addSpoolEventAction } from "@/app/actions";
import { EMPTY_EVENT_FORM, SpoolEventFields } from "@/components/filament-page/spool-event-fields";
import { OnceForm } from "@/components/once-form";
import { SpoolScanActions } from "@/components/spool-scan-actions";
import { DemoBadge, Flash, StatusBadge, StockValue, Swatch } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat, todayIso } from "@/lib/format";
import { placeScanPath, spoolScanPath } from "@/lib/label-content";
import { lastDryingLine } from "@/lib/last-drying";
import { pickerPlaces } from "@/server/location-view";
import { spoolByCode } from "@/server/labels";
import { locationPath, locationTree } from "@/server/locations";
import { bagNamesOf, bagParentsOf, bagsOfSpools } from "@/server/stock/spool-bags";
import { homeLocationsOf } from "@/server/stock/spool-move";

type Params = Promise<{ code: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { code } = await params;
  const { t } = await getT();
  return { title: spoolByCode(code)?.spool.code ?? t("scan.missing.spool") };
}

export default async function SpoolScanPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { code } = await params;
  const { ok, err } = await searchParams;
  const { t, locale } = await getT();
  const found = spoolByCode(code);
  if (!found) notFound();
  const { spool, profile } = found;
  const fm = makeFormat(locale);
  const where = spool.locationId === null ? spool.location : locationPath(spool.locationId);
  const here = spool.locationId === null ? null : (locationTree().find((n) => n.id === spool.locationId) ?? null);
  const lastDrying = lastDryingLine(spool, fm.date);
  // an empty or thrown out spool is not dried
  const usable = spool.status === "sealed" || spool.status === "open";
  // the form is off only when THIS page is the answer of a drying: the other moves on this page answer with a flash too
  const dried = ok !== undefined && ok === t("spool.eventAdded");

  // the moves of the spool card, for this spool: the bag rules, and the place it came from (a bag is not a place to go back to)
  const places = pickerPlaces();
  const inBag = bagsOfSpools([spool.id]).has(spool.id);
  const homeId = homeLocationsOf([spool.id]).get(spool.id) ?? null;
  // the place it came from may be the bag it was taken out of: that bag is the place to put it back into
  const homeText = homeId === null || homeId === spool.locationId ? null : locationPath(homeId);
  const bagDefaults = {
    parents: bagParentsOf([spool.id]),
    names: bagNamesOf([null, ...places.filter((pl) => pl.kind !== "vacbag").map((pl) => pl.id)]),
  };

  return (
    <div className="mx-auto max-w-xl space-y-4 break-words">
      <Flash ok={ok} err={err} />
      {/* the place the spool stands in (a bag or a slot too): the way back to it */}
      {here && (
        <Link href={placeScanPath(here.code)} className="link self-start text-sm">
          {`‹ ${here.name}`}
        </Link>
      )}
      <header className="card space-y-3">
        <div className="flex items-center gap-3">
          <Swatch hex={profile.colorHex} size={44} />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">{[profile.productName, profile.colorName].filter(Boolean).join(" · ")}</h1>
            <p className="text-sm text-muted">
              <span className="mono">{spool.code}</span>
              {" · "}
              {[profile.manufacturer, profile.materialFamily].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={spool.status} />
          {(spool.isDemo || profile.isDemo) && <DemoBadge />}
          <StockValue g={spool.stockG} basis={spool.stockBasis} />
        </div>
        <dl className="kv !grid-cols-[minmax(0,8rem)_minmax(0,1fr)]">
          <dt>{t("scan.where")}</dt>
          <dd>{where ?? "—"}</dd>
          <dt>{t("spool.lastDrying")}</dt>
          <dd>{lastDrying ?? "—"}</dd>
        </dl>
      </header>

      <SpoolScanActions
        code={spool.code}
        spoolId={spool.id}
        home={usable && homeId !== null && homeText !== null ? { id: homeId, path: homeText } : null}
        inBag={inBag}
        bagable={usable}
        places={places}
        bagDefaults={bagDefaults}
        returnTo={spoolScanPath(spool.code)}
      />

      {/* the drying comes last: the moves of the spool are what a phone is held for */}
      {usable && (
        <details className="card">
          <summary className="btn w-full justify-center">{t("scan.dryRecord")}</summary>
          {/* a second tap would record a second drying */}
          <OnceForm
            action={addSpoolEventAction}
            done={dried}
            error={err}
            submit={t("spool.event.submit")}
            className="mt-3 grid gap-2 sm:grid-cols-2"
          >
            <input type="hidden" name="profileId" value={profile.id} />
            <input type="hidden" name="spoolId" value={spool.id} />
            <input type="hidden" name="returnTo" value={spoolScanPath(spool.code)} />
            <SpoolEventFields
              t={t}
              values={{
                ...EMPTY_EVENT_FORM,
                type: "dry",
                at: todayIso(),
                dryTempC: profile.dryingTempC === null ? "" : String(profile.dryingTempC),
                dryHours: profile.dryingTimeH === null ? "" : String(profile.dryingTimeH),
              }}
            />
          </OnceForm>
        </details>
      )}

      <div className="grid gap-2">
        <Link href={`/filaments/${profile.id}#keszlet`} className="btn w-full justify-center">
          {t("scan.filament")}
        </Link>
        <Link href={`/locations/labels?spool=${spool.code}`} className="btn w-full justify-center">
          {t("labels.button")}
        </Link>
      </div>
    </div>
  );
}
