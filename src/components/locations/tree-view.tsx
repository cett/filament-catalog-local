// The tree view of the Locations page, on its own: it reads its data and its own address parameters (?id=, ?page=, and the
// message of the last change), so the page around it only draws the header.

import Link from "next/link";
import { KindIcon } from "@/components/locations/kind-icon";
import { PlaceActions, NewPlaceButton } from "@/components/locations/place-dialogs";
import { PlaceSpools } from "@/components/locations/place-spools";
import { TreeDnd, type TreeDndItem } from "@/components/locations/tree-dnd";
import { Empty } from "@/components/empty";
import { Flash } from "@/components/ui";
import { getT } from "@/i18n/server";
import { LOCATION_PATH_MAX } from "@/lib/location-path";
import { goneList, placeRefOf } from "@/lib/location-rules";
import { placeDryers } from "@/server/dryer-view";
import { listDryers } from "@/server/equipment";
import { placeView } from "@/server/location-view";
import type { LocationNode } from "@/server/locations";
import { selectionKeyOf } from "@/lib/selection-key";

export interface TreeViewParams {
  id?: string;
  page?: string;
  ok?: string;
  err?: string;
}

const hrefOf = (id: number) => `/locations?id=${id}`;

export async function LocationTreeView({ params }: { params: TreeViewParams }) {
  const { t } = await getT();
  const view = placeView(Number(params.id) || null, Number(params.page) || 1);
  const places = view.nodes.map(placeRefOf);
  const items: TreeDndItem[] = view.nodes.map((n) => ({ place: placeRefOf(n), total: n.spoolsTotal }));
  const node = view.selected;
  const dryers = listDryers();
  const dryer = node ? placeDryers(view.nodes, dryers).get(node.id) : undefined;

  if (!node)
    return (
      <>
        <Flash ok={params.ok} err={params.err} />
        <Empty title={t("locations.empty.title")}>
          <p>{t("locations.empty.body")}</p>
          <div className="mt-3">
            <NewPlaceButton places={places} parent={null} dryers={dryers} label={t("locations.empty.add")} className="btn btn-primary" />
          </div>
        </Empty>
      </>
    );

  const childrenOf = new Map<number | null, LocationNode[]>();
  for (const n of view.nodes) childrenOf.set(n.parentId, [...(childrenOf.get(n.parentId) ?? []), n]);

  // the numbers of one tree row: a pair only when the two differ; the pair is read out as a sentence, not as two numbers
  const counts = (n: LocationNode) => {
    if (n.spoolsTotal === 0) return <span className="text-xs text-faint">{t("locations.tree.empty")}</span>;
    const sentence = t("locations.tree.counts", { direct: n.spoolsDirect, total: n.spoolsTotal });
    return (
      <span className="shrink-0 whitespace-nowrap text-xs text-muted" title={sentence}>
        <span aria-hidden="true" className="mono">
          {n.spoolsDirect === n.spoolsTotal ? n.spoolsTotal : `${n.spoolsDirect} · ${n.spoolsTotal}`}
        </span>
        <span className="sr-only">{sentence}</span>
      </span>
    );
  };

  const branch = (parentId: number | null, depth: number) => {
    const list = childrenOf.get(parentId);
    if (!list) return null;
    return (
      <ul>
        {list.map((n) => (
          <li key={n.id}>
            <Link
              href={hrefOf(n.id)}
              scroll={false}
              data-place-id={n.id}
              aria-current={n.id === node.id ? "page" : undefined}
              className={`flex items-center gap-2 rounded-lg py-1.5 pr-2.5 text-sm transition ${n.id === node.id ? "bg-accent/15 font-semibold text-accent-soft" : "hover:bg-raised"}`}
              style={{ paddingLeft: `${0.625 + depth * 1.1}rem` }}
            >
              <KindIcon kind={n.kind} />
              <span className="min-w-0 flex-1 truncate">{n.name}</span>
              {counts(n)}
            </Link>
            {branch(n.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  };

  // the place and everything below it, in the order of the tree, as the label page takes them
  const subtree = (id: number): string[] => [`place=${id}`, ...(childrenOf.get(id) ?? []).flatMap((n) => subtree(n.id))];

  const gone = goneList(t, view.empty, view.discarded);
  return (
    <>
      {/* the message carries a path, and a name can be one long word */}
      <div className="break-words">
        <Flash ok={params.ok} err={params.err} />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <TreeDnd places={places} items={items}>
          <section className="card !px-2.5 !py-4 min-w-0" aria-label={t("locations.tree.title")}>
            <div className="flex items-baseline justify-between gap-2 px-2.5 pb-2">
              <h2 className="h-eyebrow">{t("locations.tree.title")}</h2>
              <span className="text-[11px] text-faint">{t("locations.tree.legend")}</span>
            </div>
            {branch(null, 0)}
          </section>
        </TreeDnd>

        <div className="min-w-0 space-y-4">
          <section className="card space-y-3.5" aria-labelledby="place-name">
            <nav aria-label={t("locations.breadcrumb")} className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <span>{t("nav.locations")}</span>
              {view.chain.map((n) => (
                <span key={n.id} className="contents">
                  <span aria-hidden="true">/</span>
                  <Link href={hrefOf(n.id)} scroll={false} className="link min-w-0 break-words">
                    {n.name}
                  </Link>
                </span>
              ))}
              <span aria-hidden="true">/</span>
              <span className="min-w-0 break-words font-medium text-fg" aria-current="page">
                {node.name}
              </span>
            </nav>
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-soft">
                <KindIcon kind={node.kind} className="h-6 w-6" />
              </span>
              <h2 id="place-name" className="min-w-0 break-words text-xl font-semibold">
                {node.name}
              </h2>
              <span className="badge badge-accent">{t(`location.kind.${node.kind}`)}</span>
              <Link href={`/locations/labels?place=${node.id}`} className="btn btn-sm">
                {t("labels.button")}
              </Link>
              {view.children.length > 0 && (
                <Link href={`/locations/labels?${subtree(node.id).join("&")}`} className="btn btn-sm">
                  {t("labels.below")}
                </Link>
              )}
              {dryer && (
                <>
                  <span className="badge min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                    {dryer.name ?? t("equipment.dryer.unnamed")}
                  </span>
                  <Link href={`/equipment?place=${dryer.placeId}#dry-from`} className="link min-w-0 text-sm [overflow-wrap:anywhere]">
                    {/* an inherited dryer: the drying takes everything below the bound place, so that place is named */}
                    {dryer.placeId === node.id
                      ? t("locations.dry")
                      : t("slots.dry", { unit: view.nodes.find((n) => n.id === dryer.placeId)!.name })}
                  </Link>
                </>
              )}
            </div>
            {node.notes && <p className="prose-pre break-words text-sm text-muted">{node.notes}</p>}
            <dl className="kv !grid-cols-[minmax(0,7rem)_minmax(0,1fr)]">
              <dt>{t("locations.field.path")}</dt>
              <dd>
                {node.path}{" "}
                <span className="text-faint">{t("locations.pathLength", { length: node.path.length, max: LOCATION_PATH_MAX })}</span>
              </dd>
              <dt>{t("locations.field.code")}</dt>
              <dd>
                <span className="mono">{node.code}</span> <span className="text-faint">· {t("locations.code.hint")}</span>
              </dd>
              <dt>{t("locations.field.spools")}</dt>
              <dd>
                {t("locations.count", { direct: node.spoolsDirect, total: node.spoolsTotal })}
                {gone && <span className="text-faint">, {t("locations.count.gone", { list: gone })}</span>}
              </dd>
            </dl>
            <PlaceActions
              key={node.id}
              places={places}
              node={placeRefOf(node)}
              spools={{ total: node.spoolsTotal, empty: view.empty, discarded: view.discarded }}
              dryers={dryers}
              dryerId={node.dryerProfileId}
            />
            {node.kind === "slot" && <p className="text-sm text-muted">{t("locations.slotNote")}</p>}
          </section>

          {view.children.length > 0 && (
            <section aria-labelledby="place-children" className="space-y-2.5">
              <h3 id="place-children" className="h-eyebrow">
                {t("locations.children", { count: view.children.length })}
              </h3>
              <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {view.children.map((child) => (
                  <li key={child.id} className="min-w-0">
                    <Link href={hrefOf(child.id)} scroll={false} className="card card-hover block h-full !rounded-xl !px-3.5 !py-3">
                      <span className="flex items-center gap-2 font-semibold">
                        <KindIcon kind={child.kind} className="h-4 w-4 text-accent-soft" />
                        <span className="min-w-0 break-words">{child.name}</span>
                      </span>
                      <span className="text-xs text-muted">
                        {t(`location.kind.${child.kind}`)} · {t("locations.childSpools", { count: child.spoolsTotal })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <PlaceSpools view={view} resetKey={selectionKeyOf(params)} />
        </div>
      </div>
    </>
  );
}
