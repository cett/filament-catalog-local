import Link from "next/link";
import { FilterForm } from "@/components/filter-form";
import type { TFn } from "@/i18n/core";
import { MATERIAL_FAMILIES, familyLabel } from "@/lib/fields";
import type { CatalogFilters, catalogFacets } from "@/server/catalog";

type Facets = ReturnType<typeof catalogFacets>;

/** A rendezési módok értékei; a címke: catalog.sort.<érték> (az alapértelmezett: catalog.sort.default). */
const SORTS = ["", "relevance", "updated", "name", "material", "color", "stock_desc", "stock_asc", "purchased", "nozzle"] as const;

/**
 * The filter bar of the catalog: the search, the basic row, the advanced details and the submit row. `view` is carried in a
 * hidden input so the filters keep the view; the "clear (n)" count and the advanced-details state are derived from `f` here,
 * because no other block reads them.
 */
export function FilterBar({ f, view, facets, t }: { f: CatalogFilters; view: string; facets: Facets; t: TFn }) {
  const activeFilters = Object.entries(f).filter(([k, v]) => v && k !== "sort");
  const advancedOn = ["seller", "location", "effect", "from", "to", "nozzleMin", "bedMax", "dryMax", "chamber", "abrasive", "demo"].some(
    (k) => f[k as keyof CatalogFilters],
  );
  return (
    <FilterForm action="/catalog" className="card mb-5 !p-4">
      <input type="hidden" name="view" value={view} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="sm:col-span-2 lg:col-span-2">
          <span className="label">
            {t("catalog.filter.search")} <span className="font-normal text-faint">{t("catalog.filter.searchHint")}</span>
          </span>
          <input
            name="q"
            type="search"
            defaultValue={f.q}
            placeholder={t("catalog.filter.searchPlaceholder")}
            className="input"
            autoComplete="off"
          />
        </label>
        <label>
          <span className="label">{t("catalog.filter.manufacturer")}</span>
          <select name="manufacturer" defaultValue={f.manufacturer} className="input">
            <option value="">{t("common.all")}</option>
            {facets.manufacturers.map((m) => (
              <option key={m} value={m}>
                {familyLabel(t, m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">{t("catalog.filter.material")}</span>
          <select name="family" defaultValue={f.family} className="input">
            <option value="">{t("common.all")}</option>
            {MATERIAL_FAMILIES.filter((m) => facets.families.includes(m)).map((m) => (
              <option key={m} value={m}>
                {familyLabel(t, m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">{t("catalog.filter.status")}</span>
          <select name="status" defaultValue={f.status} className="input">
            <option value="">{t("common.all")}</option>
            <option value="instock">{t("catalog.status.instock")}</option>
            <option value="sealed">{t("catalog.status.sealed")}</option>
            <option value="open">{t("catalog.status.open")}</option>
            <option value="low">{t("catalog.status.low")}</option>
            <option value="empty">{t("catalog.status.empty")}</option>
            <option value="discarded">{t("catalog.status.discarded")}</option>
            <option value="none">{t("catalog.status.none")}</option>
          </select>
        </label>
        <label>
          <span className="label">{t("catalog.filter.sort")}</span>
          <select name="sort" defaultValue={f.sort} className="input">
            {SORTS.map((v) => (
              <option key={v} value={v}>
                {t(`catalog.sort.${v || "default"}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details className="mt-3" open={advancedOn || !!f.color || !!f.diameter}>
        <summary className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg">
          <span className="chev">▸</span> {t("catalog.filter.more")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label>
            <span className="label">{t("catalog.filter.color")}</span>
            <input name="color" defaultValue={f.color} placeholder={t("catalog.filter.colorPlaceholder")} className="input" />
          </label>
          <label>
            <span className="label">{t("catalog.filter.diameter")}</span>
            <select name="diameter" defaultValue={f.diameter} className="input">
              <option value="">{t("common.all")}</option>
              {facets.diameters.map((d) => (
                <option key={d} value={d}>
                  {d} mm
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">{t("catalog.filter.effect")}</span>
            <input name="effect" defaultValue={f.effect} placeholder={t("catalog.filter.effectPlaceholder")} className="input" />
          </label>
          <label>
            <span className="label">{t("catalog.filter.from")}</span>
            <input type="date" name="from" defaultValue={f.from} className="input" />
          </label>
          <label>
            <span className="label">{t("catalog.filter.to")}</span>
            <input type="date" name="to" defaultValue={f.to} className="input" />
          </label>
          <label>
            <span className="label">{t("catalog.filter.seller")}</span>
            <select name="seller" defaultValue={f.seller} className="input">
              <option value="">{t("common.all")}</option>
              {facets.sellers.map((m) => (
                <option key={m} value={m}>
                  {familyLabel(t, m)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">{t("catalog.filter.location")}</span>
            <select name="location" defaultValue={f.location} className="input">
              <option value="">{t("common.all")}</option>
              {facets.locations.map((m) => (
                <option key={m} value={m}>
                  {familyLabel(t, m)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">
              {t("catalog.filter.nozzleMin")} <span className="font-normal text-faint">°C</span>
            </span>
            <input
              name="nozzleMin"
              inputMode="numeric"
              defaultValue={f.nozzleMin}
              placeholder={t("catalog.filter.nozzleMinPlaceholder")}
              className="input"
            />
          </label>
          <label>
            <span className="label">
              {t("catalog.filter.bedMax")} <span className="font-normal text-faint">°C</span>
            </span>
            <input
              name="bedMax"
              inputMode="numeric"
              defaultValue={f.bedMax}
              placeholder={t("catalog.filter.bedMaxPlaceholder")}
              className="input"
            />
          </label>
          <label>
            <span className="label">
              {t("catalog.filter.dryMax")} <span className="font-normal text-faint">°C</span>
            </span>
            <input
              name="dryMax"
              inputMode="numeric"
              defaultValue={f.dryMax}
              placeholder={t("catalog.filter.dryMaxPlaceholder")}
              className="input"
            />
          </label>
          <label>
            <span className="label">{t("catalog.filter.chamber")}</span>
            <select name="chamber" defaultValue={f.chamber} className="input">
              <option value="">{t("common.any")}</option>
              <option value="yes">{t("catalog.filter.chamberYes")}</option>
              <option value="no">{t("catalog.filter.chamberNo")}</option>
            </select>
          </label>
          <label>
            <span className="label">{t("field.abrasive")}</span>
            <select name="abrasive" defaultValue={f.abrasive} className="input">
              <option value="">{t("common.any")}</option>
              <option value="yes">{t("catalog.filter.abrasiveYes")}</option>
              <option value="no">{t("catalog.filter.abrasiveNo")}</option>
            </select>
          </label>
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
          <Link href={`/catalog?view=${view}`} className="btn btn-ghost btn-sm">
            {t("catalog.filter.clear", { count: activeFilters.length })}
          </Link>
        )}
        <span className="ml-auto text-xs text-faint">{t("catalog.filter.tip")}</span>
      </div>
    </FilterForm>
  );
}
