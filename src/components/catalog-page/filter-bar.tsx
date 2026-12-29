import Link from "next/link";
import { Field } from "@/components/field";
import { FilterForm } from "@/components/filter-form";
import { Select } from "@/components/select";
import type { TFn } from "@/i18n/core";
import { FINISH_KINDS, MATERIAL_FAMILIES, PATTERNS, familyLabel, fieldOptionKey } from "@/lib/fields";
import type { PickerPlace } from "@/lib/location-rules";
import type { CatalogFilters, catalogFacets } from "@/server/catalog";
import { DEFAULT_PAGE_SIZE } from "@/lib/paging";

type Facets = ReturnType<typeof catalogFacets>;

/** The sort values; the label is catalog.sort.<value> (the default: catalog.sort.default). */
const SORTS = ["", "relevance", "updated", "name", "material", "color", "stock_desc", "stock_asc", "purchased", "nozzle"] as const;

/**
 * The filter bar of the catalog: the search, the basic row, the advanced details and the submit row. `view` is carried in a
 * hidden input so the filters keep the view; the "clear (n)" count and the advanced-details state are derived from `f` here,
 * because no other block reads them.
 */
export function FilterBar({
  f,
  view,
  size,
  facets,
  places,
  t,
  drawn,
}: {
  f: CatalogFilters;
  view: string;
  size: number;
  facets: Facets;
  /** The places the spool table can be narrowed to (empty outside the spool table): full path and spool count. */
  places: readonly Pick<PickerPlace, "id" | "path" | "spoolsTotal">[];
  t: TFn;
  drawn: string;
}) {
  const activeFilters = Object.entries(f).filter(([k, v]) => v && k !== "sort");
  const advancedOn = [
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
  ].some((k) => f[k as keyof CatalogFilters]);
  // the same two options for both tri-state markers
  const yesNo = [
    { value: "yes", label: t("catalog.filter.markerYes") },
    { value: "no", label: t("catalog.filter.markerNo") },
  ];
  return (
    <FilterForm action="/catalog" drawn={drawn} className="card mb-5 !p-4">
      <input type="hidden" name="view" value={view} />
      {size !== DEFAULT_PAGE_SIZE ? <input type="hidden" name="size" value={size} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Field
          className="sm:col-span-2 lg:col-span-2"
          label={
            <>
              {t("catalog.filter.search")} <span className="font-normal text-faint">{t("catalog.filter.searchHint")}</span>
            </>
          }
        >
          <input
            name="q"
            type="search"
            defaultValue={f.q}
            placeholder={t("catalog.filter.searchPlaceholder")}
            className="input"
            autoComplete="off"
          />
        </Field>
        <Field label={t("catalog.filter.manufacturer")}>
          <Select
            name="manufacturer"
            defaultValue={f.manufacturer}
            placeholder={t("common.all")}
            options={facets.manufacturers.map((m) => ({ value: m, label: familyLabel(t, m) }))}
          />
        </Field>
        <Field label={t("catalog.filter.material")}>
          <Select
            name="family"
            defaultValue={f.family}
            placeholder={t("common.all")}
            options={MATERIAL_FAMILIES.filter((m) => facets.families.includes(m)).map((m) => ({ value: m, label: familyLabel(t, m) }))}
          />
        </Field>
        <Field label={t("catalog.filter.status")}>
          <Select
            name="status"
            defaultValue={f.status}
            placeholder={t("common.all")}
            options={[
              { value: "instock", label: t("catalog.status.instock") },
              { value: "sealed", label: t("catalog.status.sealed") },
              { value: "open", label: t("catalog.status.open") },
              { value: "low", label: t("catalog.status.low") },
              { value: "empty", label: t("catalog.status.empty") },
              { value: "discarded", label: t("catalog.status.discarded") },
              { value: "none", label: t("catalog.status.none") },
            ]}
          />
        </Field>
        <Field label={t("catalog.filter.sort")}>
          <Select
            name="sort"
            defaultValue={f.sort}
            options={SORTS.map((v) => ({ value: v, label: t(`catalog.sort.${v || "default"}`) }))}
          />
        </Field>
      </div>
      <details className="mt-3" open={advancedOn || !!f.color || !!f.diameter}>
        <summary className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg">
          <span className="chev">▸</span> {t("catalog.filter.more")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Field label={t("catalog.filter.color")}>
            <input name="color" defaultValue={f.color} placeholder={t("catalog.filter.colorPlaceholder")} className="input" />
          </Field>
          <Field label={t("catalog.filter.diameter")}>
            <Select
              name="diameter"
              defaultValue={f.diameter}
              placeholder={t("common.all")}
              options={facets.diameters.map((d) => ({ value: String(d), label: <>{d} mm</> }))}
            />
          </Field>
          <Field label={t("catalog.filter.effect")}>
            <input name="effect" defaultValue={f.effect} placeholder={t("catalog.filter.effectPlaceholder")} className="input" />
          </Field>
          <Field label={t("field.finishKind")}>
            <Select
              name="finishKind"
              defaultValue={f.finishKind}
              placeholder={t("common.any")}
              options={FINISH_KINDS.filter((k) => facets.finishKinds.includes(k)).map((k) => ({
                value: k,
                label: t(fieldOptionKey("finishKind", k)),
              }))}
            />
          </Field>
          <Field label={t("field.pattern")}>
            <Select
              name="pattern"
              defaultValue={f.pattern}
              placeholder={t("common.any")}
              options={PATTERNS.filter((k) => facets.patterns.includes(k)).map((k) => ({
                value: k,
                label: t(fieldOptionKey("pattern", k)),
              }))}
            />
          </Field>
          <Field label={t("field.translucent")}>
            <Select name="translucent" defaultValue={f.translucent} placeholder={t("common.any")} options={yesNo} />
          </Field>
          <Field label={t("field.glow")}>
            <Select name="glow" defaultValue={f.glow} placeholder={t("common.any")} options={yesNo} />
          </Field>
          <Field label={t("catalog.filter.tags")}>
            <Select
              name="tags"
              defaultValue={f.tags}
              placeholder={t("common.all")}
              options={facets.tags.map((x) => ({ value: x, label: x }))}
            />
          </Field>
          <Field label={t("catalog.filter.from")}>
            <input type="date" name="from" defaultValue={f.from} className="input" />
          </Field>
          <Field label={t("catalog.filter.to")}>
            <input type="date" name="to" defaultValue={f.to} className="input" />
          </Field>
          <Field label={t("catalog.filter.seller")}>
            <Select
              name="seller"
              defaultValue={f.seller}
              placeholder={t("common.all")}
              options={facets.sellers.map((m) => ({ value: m, label: familyLabel(t, m) }))}
            />
          </Field>
          <Field label={t("catalog.filter.location")}>
            <Select
              name="location"
              defaultValue={f.location}
              placeholder={t("common.all")}
              options={facets.locations.map((m) => ({ value: m, label: familyLabel(t, m) }))}
            />
          </Field>
          {view === "spools" && (
            <Field label={t("catalog.filter.place")}>
              <Select
                name="place"
                defaultValue={f.place}
                placeholder={t("common.all")}
                options={places.map((p) => ({ value: String(p.id), label: `${p.path} (${p.spoolsTotal})` }))}
              />
            </Field>
          )}
          <Field
            label={
              <>
                {t("catalog.filter.nozzleMin")} <span className="font-normal text-faint">°C</span>
              </>
            }
          >
            <input
              name="nozzleMin"
              inputMode="numeric"
              defaultValue={f.nozzleMin}
              placeholder={t("catalog.filter.nozzleMinPlaceholder")}
              className="input"
            />
          </Field>
          <Field
            label={
              <>
                {t("catalog.filter.bedMax")} <span className="font-normal text-faint">°C</span>
              </>
            }
          >
            <input
              name="bedMax"
              inputMode="numeric"
              defaultValue={f.bedMax}
              placeholder={t("catalog.filter.bedMaxPlaceholder")}
              className="input"
            />
          </Field>
          <Field
            label={
              <>
                {t("catalog.filter.dryMax")} <span className="font-normal text-faint">°C</span>
              </>
            }
          >
            <input
              name="dryMax"
              inputMode="numeric"
              defaultValue={f.dryMax}
              placeholder={t("catalog.filter.dryMaxPlaceholder")}
              className="input"
            />
          </Field>
          <Field label={t("catalog.filter.chamber")}>
            <Select
              name="chamber"
              defaultValue={f.chamber}
              placeholder={t("common.any")}
              options={[
                { value: "yes", label: t("catalog.filter.chamberYes") },
                { value: "no", label: t("catalog.filter.chamberNo") },
              ]}
            />
          </Field>
          <Field label={t("field.abrasive")}>
            <Select
              name="abrasive"
              defaultValue={f.abrasive}
              placeholder={t("common.any")}
              options={[
                { value: "yes", label: t("catalog.filter.abrasiveYes") },
                { value: "no", label: t("catalog.filter.abrasiveNo") },
              ]}
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-muted">
            <input
              type="checkbox"
              name="demo"
              value="hide"
              defaultChecked={f.demo === "hide"}
              className="h-4 w-4 accent-[var(--color-accent)]"
            />{" "}
            {t("catalog.filter.hideDemo")}
          </label>
        </div>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-sm">
          {t("catalog.filter.submit")}
        </button>
        {activeFilters.length > 0 && (
          <Link href={`/catalog?view=${view}${size !== DEFAULT_PAGE_SIZE ? `&size=${size}` : ""}`} className="btn btn-ghost btn-sm">
            {t("catalog.filter.clear", { count: activeFilters.length })}
          </Link>
        )}
        <span className="ml-auto text-xs text-faint">{t("catalog.filter.tip")}</span>
      </div>
    </FilterForm>
  );
}
