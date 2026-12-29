import Link from "next/link";
import { FilterBar } from "@/components/catalog-page/filter-bar";
import { ProfileCard } from "@/components/catalog-page/profile-card";
import { ProfilesTable } from "@/components/catalog-page/profiles-table";
import { SpoolBulkButtons } from "@/components/catalog-page/spool-bulk";
import { SelectionBar, SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import { SpoolsTable } from "@/components/catalog-page/spools-table";
import { ProjectDatalist } from "@/components/project-datalist";
import { EmptyStart } from "@/components/empty-start";
import { Empty, Flash, PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";
import { getMoneyScope } from "@/server/system-currency";
import { makeFormat } from "@/lib/format";
import { dryingAdviceMap, type DryingAdvice } from "@/lib/drying-advice";
import { parsePaging, setPaging, sliceOf } from "@/lib/paging";
import { queryOf } from "@/lib/query";
import { Pagination } from "@/components/pagination";
import { catalogFacets, filterCatalog, loadCatalog, spoolsInPlace, type CatalogFilters } from "@/server/catalog";
import { getLowStockG } from "@/server/app-settings";
import { getDryingThresholds } from "@/server/drying-settings";
import { locationPath, placeSubtreeIds } from "@/server/locations";
import { pickerPlaces } from "@/server/location-view";
import { selectionKeyOf } from "@/lib/selection-key";
import { bagNamesOf, bagParentsOf, bagsOfSpools } from "@/server/stock/spool-bags";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.catalog") };
}

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { t, locale } = await getT();
  const fm = makeFormat(locale, getMoneyScope());
  const f: CatalogFilters = Object.fromEntries(
    [
      "q",
      "manufacturer",
      "family",
      "color",
      "diameter",
      "status",
      "seller",
      "location",
      "place",
      "effect",
      "finishKind",
      "pattern",
      "translucent",
      "glow",
      "tags",
      "from",
      "to",
      "nozzleMin",
      "bedMax",
      "dryMax",
      "chamber",
      "abrasive",
      "demo",
      "sort",
    ].map((k) => [k, one(sp[k])]),
  );
  const view = ["cards", "table", "spools"].includes(one(sp.view)) ? one(sp.view) : "cards";
  // The place filter narrows the spool rows only: the other views drop it, and an unknown place filters nothing (so it is dropped too).
  if (view !== "spools") delete f.place;
  const placeId = /^\d+$/.test(f.place ?? "") ? Number(f.place) : null;
  const placeSubtree = placeSubtreeIds(placeId);
  const placeLabel = placeSubtree && placeId !== null ? locationPath(placeId) : null;
  if (!placeSubtree) delete f.place;
  // the places the spool table can be narrowed to, and the bulk actions' choices: read once for the spool table only
  const places = view === "spools" ? pickerPlaces() : [];
  const all = loadCatalog();
  const facets = catalogFacets(all);
  const rows = filterCatalog(all, f, getLowStockG());
  const qs = (patch: Record<string, string>, at: { page: number; size: number } = { page: 1, size: paging.size }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, view, ...patch })) if (v) p.set(k, v);
    setPaging(p, at);
    return `/catalog?${p.toString()}`;
  };
  const spoolRows = spoolsInPlace(
    rows.flatMap((r) =>
      r.spools
        .filter((s) => !f.status || !["sealed", "open", "empty", "discarded"].includes(f.status) || s.status === f.status)
        .map((s) => ({ s, p: r.profile })),
    ),
    placeSubtree,
  );
  const paging = parsePaging({ page: one(sp.page), size: one(sp.size) }, view === "spools" ? spoolRows.length : rows.length);
  const pageRows = sliceOf(rows, paging);
  const pageSpoolRows = sliceOf(spoolRows, paging);
  // One thresholds read and one clock per render: every spool of the page is judged against the same "now".
  const thresholds = getDryingThresholds();
  const now = new Date();
  const advice = new Map<number, DryingAdvice>();
  for (const r of rows) for (const [id, a] of dryingAdviceMap(r.profile, r.spools, thresholds, now)) advice.set(id, a);

  // what a new bag of the page's spools starts with: the place the domain would pick, and the default name under each place
  const bagDefaults =
    view === "spools"
      ? {
          parents: bagParentsOf(pageSpoolRows.map((r) => r.s.id)),
          names: bagNamesOf([null, ...places.filter((p) => p.kind !== "vacbag").map((p) => p.id)]),
        }
      : undefined;

  return (
    <>
      <PageHeader
        eyebrow={t("catalog.eyebrow")}
        title={t("nav.catalog")}
        sub={t("catalog.sub", {
          shown: rows.length,
          total: all.length,
          spools: rows.reduce((a, r) => a + r.activeCount, 0),
          stock: fm.g(rows.reduce((a, r) => a + r.stockG, 0)),
        })}
      >
        <div className="flex rounded-lg border border-line-strong p-0.5" role="group" aria-label={t("catalog.view.aria")}>
          {(["cards", "table", "spools"] as const).map((v) => (
            <Link
              key={v}
              href={qs({ view: v })}
              aria-current={view === v ? "true" : undefined}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${view === v ? "bg-accent text-[#1a0f05]" : "text-muted hover:text-fg"}`}
            >
              {t(`catalog.view.${v}`)}
            </Link>
          ))}
        </div>
        <Link href="/filaments/new" className="btn btn-primary">
          {t("nav.newFilament")}
        </Link>
      </PageHeader>
      {/* `one` gives "" for an absent parameter; Flash is given nothing then, not an empty message */}
      <Flash ok={one(sp.ok) || undefined} err={one(sp.err) || undefined} />

      <FilterBar f={f} view={view} size={paging.size} facets={facets} places={places} t={t} drawn={queryOf(sp)} />
      {placeLabel !== null && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="badge">{t("catalog.place.filter", { path: placeLabel })}</span>
          <Link className="link" href={qs({ place: "" })}>
            {t("catalog.place.clear")}
          </Link>
        </div>
      )}

      {all.length === 0 ? (
        <EmptyStart title={t("catalog.empty.none")} />
      ) : rows.length === 0 ? (
        <Empty title={t("catalog.empty.title")}>
          {rich(t("catalog.empty.hint"), [
            (c) => (
              <Link className="link" href="/filaments/new">
                {c}
              </Link>
            ),
          ])}
        </Empty>
      ) : view === "cards" ? (
        <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {pageRows.map((r) => (
            <ProfileCard key={r.profile.id} r={r} t={t} fm={fm} thresholds={thresholds} />
          ))}
        </div>
      ) : view === "table" ? (
        <ProfilesTable rows={pageRows} t={t} fm={fm} />
      ) : spoolRows.length === 0 ? (
        <Empty title={t("catalog.spools.empty")} />
      ) : (
        // keyed on the whole list: a page turn, a filter, or a finished bulk action (its message) starts the ticks over
        <SpoolSelectionProvider key={selectionKeyOf(sp)}>
          <SelectionBar>
            <SpoolBulkButtons
              rows={pageSpoolRows}
              places={places}
              returnTo={qs({}, paging)}
              bagOf={bagsOfSpools(pageSpoolRows.map((r) => r.s.id))}
              bagDefaults={bagDefaults}
            />
          </SelectionBar>
          <SpoolsTable spoolRows={pageSpoolRows} returnTo={qs({}, paging)} advice={advice} t={t} fm={fm} />
          <ProjectDatalist />
        </SpoolSelectionProvider>
      )}
      <Pagination paging={paging} href={(over) => qs({}, { page: over.page ?? 1, size: over.size ?? paging.size })} t={t} f={fm} />
    </>
  );
}
