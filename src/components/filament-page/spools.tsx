import Link from "next/link";
import type { ReactNode } from "react";
import { addSpoolEventAction, deleteSpoolAction } from "@/app/actions";
import { AuditSourceBadge } from "@/components/audit-source-badge";
import { Gauge } from "@/components/charts";
import type { BagDefaults } from "@/components/catalog-page/spool-bulk";
import { SpoolBagActions } from "@/components/filament-page/spool-bag-actions";
import { SpoolEventControls } from "@/components/filament-page/spool-event-controls";
import { EMPTY_EVENT_FORM, SpoolEventFields } from "@/components/filament-page/spool-event-fields";
import { SpoolForm } from "@/components/filament-page/spool-form";
import { SpoolHistoryList, type HistoryRow } from "@/components/filament-page/spool-history";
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
import { localDayOf, mergeHistory } from "@/lib/spool-history";
import { spoolStock } from "@/server/catalog";
import type { ProfileFull } from "@/server/profiles";
import { eventFormValues } from "@/server/spool-event-form";
import { spoolCost } from "@/server/stock";
import type { BagOf } from "@/server/stock/spool-bags";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** A stored number as the text of an input: empty when nothing is stored (the input then shows its placeholder). */
const numText = (v: number | null) => (v == null ? "" : String(v));

/** The text key of each reason a place move has (the column's values). */
const MOVE_REASON_KEY = {
  move: "spool.move.reason.move",
  swap: "spool.move.reason.swap",
  replaced: "spool.move.reason.replaced",
  container: "spool.move.reason.container",
  undo: "spool.move.reason.undo",
} as const;

/** The bag line of a spool card: the bag it is in and since when, the other spools of that bag, and the bag buttons. */
function BagLine({
  bag,
  code,
  spoolId,
  places,
  returnTo,
  bagable,
  bagDefaults,
  t,
  fm,
}: {
  bag: BagOf | null;
  code: string;
  spoolId: number;
  bagable: boolean;
  places: readonly PickerPlace[];
  returnTo: string;
  bagDefaults?: BagDefaults;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line/60 px-4 py-3 text-sm">
      {bag && (
        <span>
          {bag.since && bag.days !== null
            ? t("spool.bag.in", { name: bag.name, date: fm.date(bag.since.slice(0, 10)), days: bag.days })
            : t("spool.bag.inName", { name: bag.name })}
        </span>
      )}
      {bag && bag.mates.length > 0 && <span className="text-muted">{t("spool.bag.mates", { codes: bag.mates.join(", ") })}</span>}
      <SpoolBagActions
        code={code}
        spoolId={spoolId}
        bag={bag}
        places={places}
        returnTo={returnTo}
        bagable={bagable}
        bagDefaults={bagDefaults}
      />
    </div>
  );
}

/**
 * The stock section (`#keszlet`): the spools of the profile with their gauge, cost, event log and edit forms, and the form
 * for a spool bought without a purchase. `hidden` is the profileId input the page builds once for all its forms.
 */
export function FilamentSpools({
  spools,
  events,
  moves,
  items,
  purchases,
  allItems,
  profileId,
  netWeightG,
  drying,
  advice,
  places,
  bags,
  bagDefaults,
  hidden,
  t,
  fm,
}: {
  spools: ProfileFull["spools"];
  events: ProfileFull["events"];
  moves: ProfileFull["moves"];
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
  /** the bag of each spool that is in one (the others are absent) */
  bags: ReadonlyMap<number, BagOf>;
  /** what a new bag of a spool starts with: the place the domain picks, and the default names (the page reads them); absent: none */
  bagDefaults?: BagDefaults;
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
            // the place changes and the events of this spool as one list: newest day first, the moves first on a day
            const history: HistoryRow[] = mergeHistory(
              moves.filter((m) => m.spoolId === s.id),
              evs,
            ).map((h) =>
              h.kind === "move"
                ? {
                    kind: "move",
                    key: `move-${h.row.id}`,
                    node: (
                      <>
                        <span className="tabular-nums text-faint">{fm.date(localDayOf(h.row.at))}</span>
                        <span className="font-medium text-fg">{t("spool.move.title")}</span>
                        <span className="tabular-nums">
                          {h.row.fromPath ?? t("spool.move.none")} → {h.row.toPath ?? t("spool.move.none")}
                        </span>
                        <span>{t(MOVE_REASON_KEY[h.row.reason])}</span>
                        <AuditSourceBadge source={h.row.source} actor={h.row.actor} t={t} />
                      </>
                    ),
                  }
                : {
                    kind: "event",
                    key: `event-${h.row.id}`,
                    node: (
                      <>
                        <span className="tabular-nums text-faint">{fm.date(h.row.at)}</span>
                        <span className="font-medium text-fg">{t(spoolEventKey(h.row.type))}</span>
                        {h.row.deltaG != null && (
                          <span className="tabular-nums">
                            {h.row.deltaG > 0 ? "+" : ""}
                            {fm.num(h.row.deltaG)} g
                          </span>
                        )}
                        {h.row.remainingG != null && (
                          <span className="tabular-nums">
                            → {h.row.isEstimate ? "≈ " : ""}
                            {fm.num(h.row.remainingG)} g{h.row.isEstimate ? ` (${t("common.estimate")})` : ""}
                          </span>
                        )}
                        {h.row.dryTempC != null && (
                          <span>
                            {h.row.dryTempC} °C{h.row.dryHours != null ? ` · ${h.row.dryHours} h` : ""}
                          </span>
                        )}
                        {h.row.note && <span>— {h.row.note}</span>}
                        <SpoolEventControls
                          // the state of the editor starts over when the event or the spool it feeds has changed (a saved change)
                          key={[
                            h.row.id,
                            h.row.type,
                            h.row.at,
                            h.row.deltaG,
                            h.row.remainingG,
                            h.row.note,
                            h.row.dryTempC,
                            h.row.dryHours,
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
                          eventId={h.row.id}
                          {...eventFormValues(h.row)}
                          eventNames={Object.fromEntries(evs.map((x) => [x.id, `${fm.date(x.at)} · ${t(spoolEventKey(x.type))}`]))}
                        />
                      </>
                    ),
                  },
            );
            const lastDrying = lastDryingLine(s, fm.date);
            return (
              <li key={s.id} id={`keszlet-${s.id}`} className="rounded-xl border border-line bg-bg/40">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <span className="mono text-sm font-semibold">{s.code}</span>
                  <StatusBadge status={s.status} />
                  <DryingBadge advice={advice.get(s.id) ?? null} t={t} fm={fm} />
                  {s.isDemo && <DemoBadge />}
                  <Link href={`/locations/labels?spool=${s.code}`} className="link no-print text-xs">
                    {t("labels.button")}
                  </Link>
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
                <BagLine
                  bag={bags.get(s.id) ?? null}
                  code={s.code}
                  spoolId={s.id}
                  places={places}
                  returnTo={`/filaments/${profileId}`}
                  bagable={s.status === "sealed" || s.status === "open"}
                  bagDefaults={bagDefaults}
                  t={t}
                  fm={fm}
                />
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
                    {history.length > 0 && (
                      <SpoolHistoryList
                        rows={history}
                        labels={{
                          show: t("spool.history.filter.label"),
                          all: t("spool.history.filter.all"),
                          move: t("spool.history.filter.move"),
                          event: t("spool.history.filter.event"),
                          empty: t("spool.history.empty"),
                        }}
                      />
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
