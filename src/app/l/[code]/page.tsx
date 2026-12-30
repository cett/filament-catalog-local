// What a scanned place label opens: where the place is, what is inside it, and every spool in it or below it. Made for a phone.

import Link from "next/link";
import { notFound } from "next/navigation";
import { KindIcon } from "@/components/locations/kind-icon";
import { DemoBadge, StatusBadge, StockValue, Swatch } from "@/components/ui";
import { getT } from "@/i18n/server";
import { spoolScanPath, placeScanPath } from "@/lib/label-content";
import { goneList } from "@/lib/location-rules";
import { joinLocationPath } from "@/lib/location-path";
import { chainOf, subtreeSpools } from "@/server/location-view";
import { locationTree } from "@/server/locations";

type Params = Promise<{ code: string }>;

/** The place of a code, whatever its case; null when no place has it. */
function placeOf(code: string) {
  const nodes = locationTree();
  const wanted = code.toUpperCase();
  return { nodes, node: nodes.find((n) => n.code === wanted) ?? null };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { code } = await params;
  const { t } = await getT();
  return { title: placeOf(code).node?.name ?? t("scan.missing.place") };
}

export default async function PlaceScanPage({ params }: { params: Params }) {
  const { code } = await params;
  const { t } = await getT();
  const { nodes, node } = placeOf(code);
  if (!node) notFound();
  const chain = chainOf(node, new Map(nodes.map((n) => [n.id, n])));
  const children = nodes.filter((n) => n.parentId === node.id);
  const spools = subtreeSpools(nodes, node);
  const gone = goneList(t, spools.filter((s) => s.status === "empty").length, spools.filter((s) => s.status === "discarded").length);

  return (
    <div className="mx-auto max-w-xl space-y-4 break-words">
      <header className="card space-y-2">
        {chain.length > 0 && <p className="text-sm text-muted">{joinLocationPath(chain.map((n) => n.name))}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-soft">
            <KindIcon kind={node.kind} className="h-6 w-6" />
          </span>
          <h1 className="min-w-0 text-xl font-semibold">{node.name}</h1>
          <span className="badge badge-accent">{t(`location.kind.${node.kind}`)}</span>
        </div>
        <p className="text-sm text-muted">
          <span className="mono">{node.code}</span>
        </p>
        <p className="text-sm">
          {t("locations.count", { direct: node.spoolsDirect, total: node.spoolsTotal })}
          {gone && <span className="text-faint">, {t("locations.count.gone", { list: gone })}</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/locations?id=${node.id}`} className="btn btn-sm">
            {t("scan.openPlace")}
          </Link>
          <Link href={`/locations/labels?place=${node.id}`} className="btn btn-sm">
            {t("labels.button")}
          </Link>
        </div>
      </header>

      {children.length > 0 && (
        <section className="space-y-2" aria-labelledby="scan-places">
          <h2 id="scan-places" className="h-eyebrow">
            {t("scan.subplaces")}
          </h2>
          <ul className="space-y-2">
            {children.map((child) => (
              <li key={child.id}>
                <Link href={placeScanPath(child.code)} className="card card-hover flex items-center gap-2 !rounded-xl !px-3.5 !py-3">
                  <KindIcon kind={child.kind} className="h-4 w-4 shrink-0 text-accent-soft" />
                  <span className="min-w-0 flex-1 font-semibold">{child.name}</span>
                  <span className="shrink-0 text-xs text-muted">{t("locations.childSpools", { count: child.spoolsTotal })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2" aria-labelledby="scan-spools">
        <h2 id="scan-spools" className="h-eyebrow">
          {t("scan.spools", { count: spools.length })}
        </h2>
        {spools.length === 0 ? (
          <p className="text-sm text-muted">{t("locations.spools.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {spools.map((s) => (
              <li key={s.id}>
                <Link href={spoolScanPath(s.code)} className="card card-hover flex items-center gap-3 !rounded-xl !px-3.5 !py-3">
                  <Swatch hex={s.profile.colorHex} size={28} />
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-1 text-sm">
                    <span>
                      <span className="mono font-semibold">{s.code}</span> · {s.profile.materialFamily}
                      {s.profile.colorName ? ` · ${s.profile.colorName}` : ""}
                    </span>
                    <span className="text-xs text-muted">{s.below.length === 0 ? t("locations.here") : joinLocationPath(s.below)}</span>
                    <span className="flex flex-wrap gap-1">
                      <StatusBadge status={s.status} />
                      {s.profile.isDemo && <DemoBadge />}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm">
                    <StockValue g={s.stockG} basis={s.stockBasis} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-faint">{t("scan.labelNote")}</p>
    </div>
  );
}
