import Link from "next/link";
import type { ReactNode } from "react";
import { addSpoolEventAction, deleteSpoolAction } from "@/app/actions";
import { Gauge } from "@/components/charts";
import { SpoolForm } from "@/components/filament-page/spool-form";
import { DemoBadge, Empty, Section, StatusBadge, StockValue } from "@/components/ui";
import { UsedForm } from "@/components/used-form";
import type { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";
import { SPOOL_EVENT_TYPES, SPOOL_STATUSES, spoolEventKey, spoolStatusKey } from "@/lib/fields";
import { todayIso, type makeFormat } from "@/lib/format";
import { spoolStock } from "@/server/catalog";
import type { ProfileFull } from "@/server/profiles";
import { spoolCost } from "@/server/stock";

type T = Awaited<ReturnType<typeof getT>>["t"];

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
  hidden: ReactNode;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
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
            return (
              <li key={s.id} className="rounded-xl border border-line bg-bg/40">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <span className="mono text-sm font-semibold">{s.code}</span>
                  <StatusBadge status={s.status} />
                  {s.isDemo && <DemoBadge />}
                  <span className="min-w-[9rem] flex-1">
                    <Gauge value={st.stockG} max={s.initialWeightG} basis={st.stockBasis} />
                  </span>
                  <span className="text-sm">
                    <StockValue g={st.stockG} basis={st.stockBasis} />
                    {s.initialWeightG != null && <span className="text-faint"> / {fm.g(s.initialWeightG)}</span>}
                  </span>
                  {(s.status === "sealed" || s.status === "open") && <UsedForm spoolId={s.id} profileId={profileId} code={s.code} />}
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
                      <label>
                        <span className="label">{t("spool.event.type")}</span>
                        <select name="type" className="input" defaultValue="measure">
                          {SPOOL_EVENT_TYPES.map((x) => (
                            <option key={x} value={x}>
                              {t(spoolEventKey(x))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span className="label">{t("common.date")}</span>
                        <input type="date" name="at" defaultValue={todayIso()} className="input" required />
                      </label>
                      <label>
                        <span className="label">{t("spool.event.remaining")}</span>
                        <input
                          name="remainingG"
                          inputMode="decimal"
                          className="input"
                          placeholder={t("spool.event.remainingPlaceholder")}
                        />
                      </label>
                      <label>
                        <span className="label">{t("spool.event.used")}</span>
                        <input name="usedG" inputMode="decimal" className="input" placeholder={t("spool.event.usedPlaceholder")} />
                      </label>
                      <label>
                        <span className="label">{t("spool.event.dry")}</span>
                        <span className="flex gap-1">
                          <input
                            name="dryTempC"
                            inputMode="decimal"
                            className="input"
                            placeholder="°C"
                            aria-label={t("field.dryingTempC")}
                          />
                          <input
                            name="dryHours"
                            inputMode="decimal"
                            className="input"
                            placeholder="h"
                            aria-label={t("field.dryingTimeH")}
                          />
                        </span>
                      </label>
                      <label>
                        <span className="label">{t("spool.event.newStatus")}</span>
                        <select name="newStatus" className="input">
                          <option value="">—</option>
                          {SPOOL_STATUSES.map((x) => (
                            <option key={x} value={x}>
                              {t(spoolStatusKey(x))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sm:col-span-4">
                        <span className="label">{t("common.note")}</span>
                        <input name="note" className="input" />
                      </label>
                      <label className="flex items-center gap-2 self-end pb-2 text-xs text-muted">
                        <input type="checkbox" name="isEstimate" className="h-4 w-4 accent-[var(--color-accent)]" />{" "}
                        {t("spool.event.onlyEstimate")}
                      </label>
                      <div className="flex items-end">
                        <button className="btn btn-primary btn-sm w-full">{t("spool.event.submit")}</button>
                      </div>
                    </form>
                    {evs.length > 0 && (
                      <ol className="mt-3 space-y-1 border-l border-line pl-3 text-xs">
                        {evs.map((e) => (
                          <li key={e.id} className="flex flex-wrap gap-x-2 text-muted">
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
                          </li>
                        ))}
                      </ol>
                    )}
                  </details>
                  <details className="w-full">
                    <summary className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg">
                      <span className="chev">▸</span> {t("spool.editSummary")}
                    </summary>
                    <SpoolForm s={s} profileId={profileId} />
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
        <SpoolForm profileId={profileId} defaultWeight={netWeightG} />
      </details>
    </Section>
  );
}
