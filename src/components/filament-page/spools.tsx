import Link from "next/link";
import type { ReactNode } from "react";
import { addSpoolEventAction, deleteSpoolAction } from "@/app/actions";
import { Gauge } from "@/components/charts";
import { SpoolEventControls } from "@/components/filament-page/spool-event-controls";
import { EMPTY_EVENT_FORM, SpoolEventFields } from "@/components/filament-page/spool-event-fields";
import { SpoolForm } from "@/components/filament-page/spool-form";
import { DryingBadge, noticeOf } from "@/components/drying-badge";
import { DemoBadge, Empty, Section, StatusBadge, StockValue } from "@/components/ui";
import { UsedForm } from "@/components/used-form";
import type { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";
import { spoolEventKey } from "@/lib/fields";
import type { DryingAdvice } from "@/lib/drying-advice";
import type { PickerPlace } from "@/lib/location-rules";
import { todayIso, type makeFormat } from "@/lib/format";
import { lastDryingLine } from "@/lib/last-drying";
import { spoolStock } from "@/server/catalog";
import type { ProfileFull } from "@/server/profiles";
import { eventFormValues } from "@/server/spool-event-form";
import { spoolCost } from "@/server/stock";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** A stored number as the text of an input: empty when nothing is stored (the input then shows its placeholder). */
const numText = (v: number | null) => (v == null ? "" : String(v));

/**
 * The stock section (`#keszlet`): the spools of the profile with their gauge, cost, event log and edit forms, and the form
 * for a spool bought without a purchase. `hidden` is the profileId input the page builds once for all its forms.
 */
export function FilamentSpools({
  spools,
  events,
  items,
  purchases,
  allItems,
  profileId,
  netWeightG,
  drying,
  advice,
  places,
  hidden,
  t,
  fm,
}: {
  spools: ProfileFull["spools"];
  events: ProfileFull["events"];
  items: ProfileFull["items"];
  purchases: ProfileFull["purchases"];
  allItems: ProfileFull["allItems"];
  profileId: number;
  netWeightG: number | null;
  /** the drying the profile suggests (its own fields): the dry inputs of the event form start from it */
  drying: { tempC: number | null; hours: number | null };
  /** the drying advice of the spools that have some, by spool id (the others are absent) */
  advice: ReadonlyMap<number, DryingAdvice>;
  /** the storage places, for the location picker of the spool forms */
  places: readonly PickerPlace[];
  hidden: ReactNode;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  const dryDefaults = {
    ...EMPTY_EVENT_FORM,
    type: "measure",
    at: todayIso(),
    dryTempC: numText(drying.tempC),
    dryHours: numText(drying.hours),
  };
  const active = spools.filter((s) => s.status === "sealed" || s.status === "open");
  const stock = active.map(spoolStock);
  const stockG = stock.reduce((a, s) => a + (s.stockG ?? 0), 0);

  return (
    <Section
      id="keszlet"
      title={
        <>
          {t("filament.stock.title")}{" "}
          <span className="ml-2 text-sm font-normal text-muted">
            {t("filament.stock.summary", { count: active.length, g: fm.g(stockG) })}
            {stock.some((s) => s.stockBasis === "estimate") ? ` ${t("filament.stock.partialEstimate")}` : ""}
            {stock.some((s) => s.stockG === null)
              ? ` ${t("filament.stock.unmeasured", { n: stock.filter((s) => s.stockG === null).length })}`
              : ""}
          </span>
        </>
      }
    >
      {spools.length === 0 ? (
        <Empty title={t("filament.stock.empty")}>
          {rich(t("filament.stock.emptyHint"), [
            (c) => (
              <Link className="link" href="/purchases/new">
                {c}
              </Link>
            ),
          ])}
        </Empty>
      ) : (
        <ul className="space-y-3">
          {spools.map((s) => {
            const st = spoolStock(s);
            const item = items.find((i) => i.id === s.purchaseItemId);
            const pu = item ? purchases.find((x) => x.id === item.purchaseId) : undefined;
            const cost =
              item && pu
                ? spoolCost(
                    item,
                    pu,
                    allItems.filter((i) => i.purchaseId === pu.id),
                  )
                : null;
            const evs = events.filter((e) => e.spoolId === s.id);
            const dries = evs.filter((e) => e.type === "dry").length;
            const lastDrying = lastDryingLine(s, fm.date);
            return (
              <li key={s.id} id={`keszlet-${s.id}`} className="rounded-xl border border-line bg-bg/40">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <span className="mono text-sm font-semibold">{s.code}</span>
                  <StatusBadge status={s.status} />
                  <DryingBadge advice={advice.get(s.id) ?? null} t={t} fm={fm} />
                  {s.isDemo && <DemoBadge />}
                  <span className="min-w-[9rem] flex-1">
                    <Gauge value={st.stockG} max={s.initialWeightG} basis={st.stockBasis} />
                  </span>
                  <span className="text-sm">
                    <StockValue g={st.stockG} basis={st.stockBasis} />
                    {s.initialWeightG != null && <span className="text-faint"> / {fm.g(s.initialWeightG)}</span>}
                  </span>
                  {(s.status === "sealed" || s.status === "open") && (
                    <UsedForm spoolId={s.id} profileId={profileId} code={s.code} drying={noticeOf(advice.get(s.id))} />
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line/60 px-4 py-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-faint">{t("spool.purchased")}</dt>
                    <dd>
                      {fm.date(pu?.purchasedAt)}
                      {pu?.seller ? ` · ${pu.seller}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("spool.receivedOpened")}</dt>
                    <dd>
                      {fm.date(s.receivedAt)} / {fm.date(s.openedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("spool.location")}</dt>
                    <dd>{[s.location, s.storageMethod].filter(Boolean).join(" · ") || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("spool.lastMeasured")}</dt>
                    <dd>
                      {fm.date(s.lastMeasuredAt)} · {dries}×
                    </dd>
                  </div>
                  {lastDrying && (
                    <div>
                      <dt className="text-faint">{t("spool.lastDrying")}</dt>
                      <dd>{lastDrying}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-faint">{t("spool.price")}</dt>
                    <dd>{cost?.unitPrice != null ? fm.money(cost.unitPrice, cost.currency) : t("common.unknown")}</dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("spool.effectivePrice")}</dt>
                    <dd>
                      {cost?.effective != null ? (
                        <>
                          {fm.money(cost.effective, cost.currency)}{" "}
                          {cost.computed && (
                            <span
                              className="badge badge-estimate !px-1.5 !text-[10px] !leading-4"
                              title={t("spool.computedTitle", {
                                ship: fm.num(cost.shippingPerSpool, 2),
                                disc: fm.num(cost.discountPerSpool, 2),
                              })}
                            >
                              {t("common.computed")}
                            </span>
                          )}
                        </>
                      ) : (
                        t("common.notComputable")
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("spool.moisture")}</dt>
                    <dd>{s.moistureState ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-faint">{t("common.note")}</dt>
                    <dd>{s.notes ?? "—"}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line/60 px-4 py-2.5 no-print">
                  <details className="group w-full">
                    <summary className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg">
                      <span className="chev">▸</span> {t("spool.event.summary", { count: evs.length })}
                    </summary>
                    <form action={addSpoolEventAction} className="mt-3 grid gap-2 sm:grid-cols-6">
                      {hidden}
                      <input type="hidden" name="spoolId" value={s.id} />
                      <SpoolEventFields t={t} values={dryDefaults} />
                      <div className="flex items-end">
                        <button className="btn btn-primary btn-sm w-full">{t("spool.event.submit")}</button>
                      </div>
                    </form>
                    {evs.length > 0 && (
                      <ol className="mt-3 space-y-1 border-l border-line pl-3 text-xs">
                        {evs.map((e) => (
                          <li key={e.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
                            <span className="tabular-nums text-faint">{fm.date(e.at)}</span>
                            <span className="font-medium text-fg">{t(spoolEventKey(e.type))}</span>
                            {e.deltaG != null && (
                              <span className="tabular-nums">
                                {e.deltaG > 0 ? "+" : ""}
                                {fm.num(e.deltaG)} g
                              </span>
                            )}
                            {e.remainingG != null && (
                              <span className="tabular-nums">
                                → {e.isEstimate ? "≈ " : ""}
                                {fm.num(e.remainingG)} g{e.isEstimate ? ` (${t("common.estimate")})` : ""}
                              </span>
                            )}
                            {e.dryTempC != null && (
                              <span>
                                {e.dryTempC} °C{e.dryHours != null ? ` · ${e.dryHours} h` : ""}
                              </span>
                            )}
                            {e.note && <span>— {e.note}</span>}
                            <SpoolEventControls
                              // the state of the editor starts over when the event or the spool it feeds has changed (a saved change)
                              key={[
                                e.id,
                                e.type,
                                e.at,
                                e.deltaG,
                                e.remainingG,
                                e.note,
                                e.dryTempC,
                                e.dryHours,
                                s.status,
                                s.remainingG,
                                s.remainingOrigin,
                                s.lastMeasuredAt,
                                s.openedAt,
                                s.moistureState,
                                evs.length,
                              ].join("|")}
                              profileId={profileId}
                              spoolId={s.id}
                              eventId={e.id}
                              {...eventFormValues(e)}
                              eventNames={Object.fromEntries(evs.map((x) => [x.id, `${fm.date(x.at)} · ${t(spoolEventKey(x.type))}`]))}
                            />
                          </li>
                        ))}
                      </ol>
                    )}
                  </details>
                  <details className="w-full">
                    <summary className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg">
                      <span className="chev">▸</span> {t("spool.editSummary")}
                    </summary>
                    <SpoolForm s={s} profileId={profileId} places={places} />
                    <form action={deleteSpoolAction} className="mt-2">
                      {hidden}
                      <input type="hidden" name="spoolId" value={s.id} />
                      <button className="btn btn-danger btn-sm">{t("spool.delete")}</button>
                    </form>
                  </details>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <details className="mt-4 no-print">
        <summary className="btn btn-sm inline-flex">
          <span className="chev">▸</span> {t("spool.addWithoutPurchase")}
        </summary>
        <SpoolForm profileId={profileId} defaultWeight={netWeightG} places={places} />
      </details>
    </Section>
  );
}
