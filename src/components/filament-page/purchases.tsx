import Link from "next/link";
import { DemoBadge, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** The purchases section (`#vasarlasok`): one row per purchase item of this profile, with the date, seller, price and source. */
export function FilamentPurchases({
  purchases,
  items,
  t,
  fm,
}: {
  purchases: ProfileFull["purchases"];
  items: ProfileFull["items"];
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <Section
      id="vasarlasok"
      title={t("filament.purchases.title", { count: purchases.length })}
      action={
        <Link href="/purchases/new" className="text-xs text-muted hover:text-fg no-print">
          {t("filament.purchases.new")}
        </Link>
      }
    >
      {purchases.length === 0 ? (
        <p className="text-sm text-faint">{t("filament.purchases.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t("common.date")}</th>
                <th>{t("filament.purchases.seller")}</th>
                <th>{t("filament.purchases.order")}</th>
                <th>{t("filament.purchases.qty")}</th>
                <th>{t("filament.purchases.unitPrice")}</th>
                <th>{t("filament.purchases.source")}</th>
              </tr>
            </thead>
            <tbody>
              {purchases.flatMap((pu) =>
                items
                  .filter((i) => i.purchaseId === pu.id)
                  .map((i) => (
                    <tr key={i.id}>
                      <td>{fm.date(pu.purchasedAt)}</td>
                      <td>
                        {pu.seller ?? "—"} {pu.isDemo && <DemoBadge />}
                      </td>
                      <td className="mono text-muted">{pu.orderReference ?? "—"}</td>
                      <td className="tabular-nums">
                        {i.quantity}
                        {i.variant ? <span className="text-faint"> · {i.variant}</span> : null}
                      </td>
                      <td className="tabular-nums">
                        {i.unitPrice != null ? (
                          fm.money(i.unitPrice, pu.currency)
                        ) : (
                          <span className="text-faint">{t("common.unknown")}</span>
                        )}
                      </td>
                      <td>
                        <span className="badge">
                          {t(
                            `purchase.source.${pu.sourceKind === "purchase_email" ? "email" : pu.sourceKind === "web" ? "web" : "manual"}`,
                          )}
                        </span>
                      </td>
                    </tr>
                  )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
