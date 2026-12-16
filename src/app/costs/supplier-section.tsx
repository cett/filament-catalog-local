import { DataTable } from "@/components/data-table";
import { Section } from "@/components/ui";
import { coverageState } from "@/lib/coverage-value";
import type { TFn } from "@/i18n/core";
import type { makeFormat } from "@/lib/format";
import type { SupplierStats } from "@/server/stats/suppliers";
import type { SupplierView } from "./supplier-view";

// The Suppliers section: where you bought from, compared side by side. Read only, no combined score (the model excludes
// one on purpose; the UI must not add it). An unranked seller or cell is shown, never marked cheapest. Unknown is a dash in
// every cell, never a zero; a spend total missing some orders' value is "at least" its known part.

type F = ReturnType<typeof makeFormat>;

function periodText(from: string | null, to: string | null, f: F, t: TFn): string {
  if (from === null && to === null) return t("costs.period.all");
  if (from !== null && to !== null) return t("suppliers.period", { from: f.date(from), to: f.date(to) });
  if (from !== null) return t("suppliers.period.from", { from: f.date(from) });
  return t("suppliers.period.to", { to: f.date(to as string) });
}

function coverageText(used: number, total: number, key: "suppliers.coverage" | "suppliers.coverage.spools", f: F, t: TFn): string {
  return total > 0 ? t(key, { used: f.num(used), total: f.num(total) }) : "—";
}

function spendCell(s: SupplierStats, cur: string, f: F, t: TFn): string {
  const state = coverageState(s.orders, s.ordersWithValue);
  const value = state === "unknown" ? "—" : f.money(s.spend, cur);
  return state === "partly" ? t("suppliers.partial", { value }) : value;
}

function percentOrDash(v: number | null, f: F): string {
  return v === null ? "—" : `${f.num(v * 100, 0)} %`;
}

function shareCell(s: SupplierStats, f: F, t: TFn): string {
  const state = coverageState(s.orders, s.ordersWithValue);
  if (state === "unknown") return "—";
  const value = percentOrDash(s.spendShare, f);
  return state === "partly" && value !== "—" ? t("suppliers.partial", { value }) : value;
}

/** One seller's row of the sellers table: the unknown-seller row uses the same shape, with its own fixed label. */
function SellerRow({ s, cur, f, t }: { s: SupplierStats; cur: string; f: F; t: TFn }) {
  const kgCell = s.kgCost === null ? "—" : f.money(s.kgCost.costPerKg, cur);
  const kgCoverage = s.kgCost === null ? "—" : coverageText(s.kgCost.itemsUsed, s.kgCost.itemsTotal, "suppliers.coverage", f, t);
  const deliveryCell = s.meanDeliveryDays === null ? "—" : f.num(s.meanDeliveryDays, 1);
  const deliveryCoverage = coverageText(s.deliverySpoolsKnown, s.deliverySpoolsTotal, "suppliers.coverage.spools", f, t);
  return (
    <tr>
      <td className="min-w-[10rem]">{s.key === null ? t("suppliers.unknown.row") : s.name}</td>
      <td className="text-right tabular-nums">{f.num(s.orders)}</td>
      <td className="text-right tabular-nums">{spendCell(s, cur, f, t)}</td>
      <td className="text-right tabular-nums">{shareCell(s, f, t)}</td>
      <td className="text-right tabular-nums">{kgCell}</td>
      <td>{kgCoverage}</td>
      <td className="text-right tabular-nums">{percentOrDash(s.shippingRatio, f)}</td>
      <td className="text-right tabular-nums">{percentOrDash(s.discountRatio, f)}</td>
      <td className="text-right tabular-nums">{s.discountRatio === null ? "—" : percentOrDash(s.discountedOrderShare, f)}</td>
      <td className="text-right tabular-nums">{deliveryCell}</td>
      <td>{deliveryCoverage}</td>
    </tr>
  );
}

export function SupplierSection({ view, f, t }: { view: SupplierView; f: F; t: TFn }) {
  const cur = view.currency;

  if (!view.hasOrders) {
    return (
      <Section id="costs-suppliers" title={t("suppliers.title")} className="mb-6">
        <p className="text-sm text-muted">{t("suppliers.empty")}</p>
      </Section>
    );
  }

  const notes: string[] = [];
  if (view.excluded.otherCurrency > 0) {
    notes.push(t("suppliers.note.otherCurrency", { count: view.excluded.otherCurrency, n: f.num(view.excluded.otherCurrency) }));
  }
  if (view.excluded.demo > 0) notes.push(t("suppliers.note.demo", { count: view.excluded.demo, n: f.num(view.excluded.demo) }));
  if (view.excluded.undated > 0) notes.push(t("suppliers.note.undated", { count: view.excluded.undated, n: f.num(view.excluded.undated) }));

  const colMap = new Map<string, string>();
  for (const row of view.comparison) for (const c of row.cells) if (!colMap.has(c.sellerKey)) colMap.set(c.sellerKey, c.sellerName);
  const cols = [...colMap.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <Section id="costs-suppliers" title={t("suppliers.title")} className="mb-6">
      <p className="mb-1 text-sm text-muted">{t("suppliers.explain")}</p>
      <p className="mb-4 text-sm text-muted">{periodText(view.from, view.to, f, t)}</p>

      {view.sellers.length === 0 ? (
        <p className="text-sm text-muted">{t("suppliers.empty.period")}</p>
      ) : (
        <>
          <DataTable className="overflow-x-auto" tableClassName="min-w-[960px]">
            <thead>
              <tr>
                <th>{t("suppliers.col.seller")}</th>
                <th className="text-right">{t("suppliers.col.orders")}</th>
                <th className="text-right">{t("suppliers.col.spend")}</th>
                <th className="text-right">{t("suppliers.col.spendShare")}</th>
                <th className="text-right">{t("suppliers.col.perKg")}</th>
                <th>{t("suppliers.col.coverage")}</th>
                <th className="text-right">{t("suppliers.col.shippingRatio")}</th>
                <th className="text-right">{t("suppliers.col.discountRatio")}</th>
                <th className="text-right">{t("suppliers.col.discountedShare")}</th>
                <th className="text-right">{t("suppliers.col.deliveryDays")}</th>
                <th>{t("suppliers.col.deliveryCoverage")}</th>
              </tr>
            </thead>
            <tbody>
              {view.ranked.map((s) => (
                <SellerRow key={s.key} s={s} cur={cur} f={f} t={t} />
              ))}
              {view.few.length > 0 ? (
                <>
                  <tr>
                    <td colSpan={11} className="bg-raised/40 text-xs font-medium text-faint">
                      {t("suppliers.few.header", { min: f.num(view.minRankedOrders) })}
                    </td>
                  </tr>
                  {view.few.map((s) => (
                    <SellerRow key={s.key} s={s} cur={cur} f={f} t={t} />
                  ))}
                </>
              ) : null}
              {view.unknown ? <SellerRow s={view.unknown} cur={cur} f={f} t={t} /> : null}
            </tbody>
          </DataTable>
          <p className="mt-2 text-xs text-muted">{t("suppliers.note.allMaterials")}</p>
        </>
      )}
      {notes.length > 0 ? (
        <div className="mt-2 space-y-1 text-sm text-muted">
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      ) : null}

      <h3 className="mb-1 mt-6 font-medium">{t("suppliers.cmp.title")}</h3>
      <p className="mb-3 text-sm text-muted">{t("suppliers.cmp.explain")}</p>
      {view.comparison.length === 0 ? (
        <p className="text-sm text-muted">{t("suppliers.cmp.empty")}</p>
      ) : (
        <DataTable className="overflow-x-auto" tableClassName="min-w-[480px]">
          <thead>
            <tr>
              <th>{t("suppliers.col.material")}</th>
              {cols.map(([key, name]) => (
                <th key={key} className="text-right">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.comparison.map((row) => (
              <tr key={row.groupKey}>
                <td className="min-w-[10rem]">{row.label}</td>
                {cols.map(([key]) => {
                  const cell = row.cells.find((c) => c.sellerKey === key);
                  if (!cell) {
                    return (
                      <td key={key} className="text-right tabular-nums">
                        —
                      </td>
                    );
                  }
                  const isCheapest = row.cheapestKey === key;
                  return (
                    <td key={key} className="text-right tabular-nums">
                      {f.money(cell.kgCost.costPerKg, cur)}{" "}
                      {isCheapest ? <span className="badge badge-ok">{t("suppliers.cheapest")}</span> : null}
                      {!cell.ranked ? <span className="badge">{t("suppliers.few.label")}</span> : null}
                      <span className="block text-xs text-muted">
                        {coverageText(cell.kgCost.itemsUsed, cell.kgCost.itemsTotal, "suppliers.coverage", f, t)}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </Section>
  );
}
