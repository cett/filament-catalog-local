// The "Fill from the catalogue" section of the New filament page (a server component: it only shows what `loadCatalogSection`
// decided). The search is a plain GET form (a real navigation, no script, no typing-time requests): the address says what was
// asked, and a reload asks the same thing. Every value shown comes from a file we do not control, so it is shown as plain text
// (React escapes it), and the only links are the fixed project link and links to the app's own profiles.
import Link from "next/link";
import { Field } from "@/components/field";
import { Select } from "@/components/select";
import { Section, Swatch, ProfileLink } from "@/components/ui";
import { getT } from "@/i18n/server";
import { rich } from "@/i18n/rich";
import { MATERIAL_FAMILIES, familyLabel } from "@/lib/fields";
import { fmtDateTime, fmtG, fmtNum } from "@/lib/format";
import { MIN_QUERY_LENGTH } from "@/server/catalogdb/search";
import type { CatalogEntry } from "@/server/catalogdb/validate";
import type { CatalogQuery, CatalogRow, CatalogSection } from "@/server/catalogdb/section";

type On = Extract<CatalogSection, { kind: "on" }>;

/** The project the data comes from (the attribution link of the section). */
export const SPOOLMANDB_PROJECT_URL = "https://github.com/Donkie/SpoolmanDB";

/** The page address with the given query values; empty values are left out. */
function pageHref(q: Partial<CatalogQuery>, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: q.q, manufacturer: q.manufacturer, family: q.family, ...extra }))
    if (v !== undefined && v !== "") p.set(k, v);
  if (q.page && q.page > 1) p.set("page", String(q.page));
  const s = p.toString();
  return s ? `/filaments/new?${s}` : "/filaments/new";
}

/** The colour of a result row: the single colour, or the first of the list. `Swatch` accepts a plain #RGB or #RRGGBB only. */
const rowHex = (e: CatalogEntry): string | null => {
  const h = e.color_hexes?.[0] ?? e.color_hex;
  return h ? `#${h}` : null;
};

export async function CatalogFill({ section }: { section: On }) {
  const { t, locale } = await getT();
  const { query, status } = section;
  const pick = section.pick;
  const found = pick && pick.found ? pick.prefill : null;
  const hasFilters = section.manufacturers.length > 0;
  const needsRefresh = status === "stale" || status === "unavailable" || status === "invalid";
  const back = pageHref(query);

  return (
    <Section title={t("catalogFill.title")} id="katalogus" className="mb-4">
      <p className="mb-3 text-xs leading-relaxed text-muted">{t("catalogFill.intro")}</p>

      {status === "stale" && section.fetchedAt !== null && (
        <p role="status" className="mb-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {t("catalogFill.state.stale", { date: fmtDateTime(new Date(section.fetchedAt).toISOString(), locale) })}
        </p>
      )}
      {status === "unavailable" && (
        <p role="status" className="mb-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {t("catalogFill.state.unavailable")}
        </p>
      )}
      {status === "invalid" && (
        <p role="status" className="mb-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {t("catalogFill.state.invalid")}
        </p>
      )}

      {found ? (
        <div className="rounded-xl border border-line bg-surface/60 px-4 py-3 text-sm">
          <p className="font-medium">
            {t("catalogFill.picked.title", { name: [found.values.manufacturer, found.values.productName].filter(Boolean).join(" ") })}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">{t("catalogFill.picked.note")}</p>
          {found.omitted.length > 0 && (
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {t("catalogFill.picked.omitted", { list: found.omitted.map((k) => t(`catalogFill.omitted.${k}`)).join(", ") })}
            </p>
          )}
          <p className="mt-2">
            <Link href={back} className="link text-xs">
              {query.q ? t("catalogFill.picked.back") : t("catalogFill.picked.newSearch")}
            </Link>
          </p>
        </div>
      ) : (
        <>
          {pick && !pick.found && (status === "ok" || status === "stale") && (
            <p role="alert" className="mb-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {t("catalogFill.pickMissing")}
            </p>
          )}

          <form method="get" action="/filaments/new" className="flex flex-wrap items-end gap-3">
            <Field label={t("catalogFill.q.label")} htmlFor="catalog-q" className="min-w-48 flex-1">
              <input
                id="catalog-q"
                name="q"
                defaultValue={query.q}
                className="input"
                placeholder={t("catalogFill.q.placeholder")}
                autoComplete="off"
                maxLength={200}
              />
            </Field>
            {hasFilters && (
              <Field label={t("catalogFill.manufacturer.label")} htmlFor="catalog-manufacturer">
                <Select
                  id="catalog-manufacturer"
                  name="manufacturer"
                  defaultValue={query.manufacturer}
                  placeholder={t("catalogFill.manufacturer.all")}
                  options={section.manufacturers.map((m) => ({ value: m, label: m }))}
                />
              </Field>
            )}
            <Field label={t("catalogFill.family.label")} htmlFor="catalog-family">
              <Select
                id="catalog-family"
                name="family"
                defaultValue={query.family}
                placeholder={t("catalogFill.family.all")}
                options={MATERIAL_FAMILIES.map((f) => ({ value: f, label: familyLabel(t, f) }))}
              />
            </Field>
            <button type="submit" className="btn btn-primary">
              {t("catalogFill.search")}
            </button>
            {needsRefresh && (
              <button type="submit" name="refresh" value="1" className="btn">
                {t("catalogFill.refresh")}
              </button>
            )}
          </form>

          {section.tooShort && (
            <p role="status" className="mt-3 text-sm text-muted">
              {t("catalogFill.tooShort", { min: MIN_QUERY_LENGTH })}
            </p>
          )}

          {section.results && <Results section={section} />}
        </>
      )}

      <p className="mt-3 text-[11px] text-faint">
        {rich(t("catalogFill.source"), [
          (c) => (
            <a className="link" href={SPOOLMANDB_PROJECT_URL} target="_blank" rel="noopener noreferrer nofollow">
              {c}
            </a>
          ),
        ])}
      </p>
    </Section>
  );
}

async function Results({ section }: { section: On }) {
  const { t, locale } = await getT();
  const r = section.results!;
  const { query, status } = section;
  if (r.total === 0) {
    // nothing was searched when the catalogue is unreachable or not a catalogue: only the error line above speaks, "no such product"
    // would contradict it
    if (status === "unavailable" || status === "invalid") return null;
    return (
      <p role="status" className="mt-4 text-sm text-muted">
        {t("catalogFill.results.none")}
      </p>
    );
  }
  const at = (page: number) => pageHref({ ...query, page });
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs text-muted" role="status">
        {t("catalogFill.results.count", { count: r.total })}
      </p>
      <ul className="divide-y divide-line rounded-xl border border-line" aria-label={t("catalogFill.results.aria")}>
        {r.rows.map((row) => (
          <Row key={row.entry.id} row={row} query={{ ...query, page: r.page }} locale={locale} />
        ))}
      </ul>
      {r.pages > 1 && (
        <nav className="mt-3 flex items-center justify-between gap-3 text-sm" aria-label={t("catalogFill.page.aria")}>
          {r.page > 1 ? (
            <Link href={at(r.page - 1)} className="btn btn-sm">
              {t("catalogFill.page.prev")}
            </Link>
          ) : (
            <span />
          )}
          <span className="text-xs text-muted">{t("catalogFill.page.of", { page: r.page, pages: r.pages })}</span>
          {r.page < r.pages ? (
            <Link href={at(r.page + 1)} className="btn btn-sm">
              {t("catalogFill.page.next")}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}

async function Row({ row, query, locale }: { row: CatalogRow; query: CatalogQuery; locale: "hu" | "en" }) {
  const { t } = await getT();
  const { entry, decision } = row;
  const details = [
    entry.material,
    entry.diameter !== null ? `${fmtNum(entry.diameter, 2, locale)} mm` : null,
    entry.weight !== null ? fmtG(entry.weight, locale) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5" data-catalog-id={entry.id} data-decision={decision.kind}>
      <Swatch hex={rowHex(entry)} size={28} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {entry.manufacturer} {entry.name}
        </p>
        <p className="truncate text-xs text-muted">{details}</p>
        {decision.kind === "review" && (
          <p className="mt-1 text-xs text-warn">
            {t("catalogFill.row.similar")}{" "}
            {decision.candidates.map((c, i) => (
              <span key={c.id}>
                {i > 0 && ", "}
                <ProfileLink id={c.id} className="underline">
                  {c.label}
                </ProfileLink>
              </span>
            ))}
          </p>
        )}
      </div>
      {decision.kind === "match" ? (
        <p className="text-xs">
          <span className="badge badge-ok">{t("catalogFill.row.exists")}</span>{" "}
          <ProfileLink id={decision.profile.id} className="underline">
            {decision.profile.label}
          </ProfileLink>
        </p>
      ) : (
        <Link href={pageHref(query, { catalog: entry.id })} className="btn btn-sm">
          {t("catalogFill.pick")}
        </Link>
      )}
    </li>
  );
}
