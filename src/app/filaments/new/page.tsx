import { CatalogFill } from "@/components/catalog-fill";
import { ProfileForm } from "@/components/profile-form";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { countryOptions } from "@/lib/field-display";
import { FIELDS } from "@/lib/fields";
import { loadCatalogSection, parseCatalogQuery, prefillForForm } from "@/server/catalogdb/section";
import { listProfileSuggestions } from "@/server/profile-suggestions";
import { getProfileFull } from "@/server/profiles";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("filament.new.title") };
}

export default async function NewFilamentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const from = typeof sp.from === "string" ? sp.from : undefined;
  const { t, locale } = await getT();
  const suggestions = listProfileSuggestions();
  // the catalogue section: opening the page asks the catalogue nothing (see loadCatalogSection); a search or a picked entry does
  const section = await loadCatalogSection(parseCatalogQuery(sp));
  const picked = section.kind === "on" && section.pick?.found ? section.pick.prefill : null;
  // „Másolás” – meglévő profilból indulva új változat (pl. másik szín) rögzítése
  // a picked catalogue entry is its own start: a copy source in the same address does not mix into it
  const src = !picked && from && /^\d+$/.test(from) ? getProfileFull(Number(from)) : null;
  const initial: Record<string, string> = { diameterMm: "1.75" };
  const origins: Record<string, string> = {};
  if (src) {
    for (const f of FIELDS) {
      const v = (src.profile as Record<string, unknown>)[f.key];
      if (v !== null && v !== undefined && !["sku", "colorName", "colorCode", "colorHex", "colorDescription"].includes(f.key))
        initial[f.key] = typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
      if (src.provenance[f.key] && initial[f.key] !== undefined) origins[f.key] = src.provenance[f.key].origin;
    }
  }
  // a picked catalogue entry fills the form (the same way a copy does) with every origin "secondary", and the density row
  const fill = picked ? prefillForForm(picked) : null;
  if (fill) {
    Object.assign(initial, fill.initial);
    Object.assign(origins, fill.origins);
  }
  return (
    <>
      <PageHeader
        eyebrow={t("common.manualEntry")}
        title={src ? t("filament.new.copyTitle") : t("filament.new.title")}
        sub={t("filament.new.sub")}
      />
      {section.kind === "on" && <CatalogFill section={section} />}
      <ProfileForm
        // a new entry (or a new search result) is a new form: the fields are uncontrolled, so only a new key shows new values
        key={picked ? `catalog:${picked.catalogId}` : (from ?? "new")}
        initial={initial}
        origins={origins}
        countries={countryOptions(locale)}
        suggestions={suggestions}
        catalog={picked ? { id: picked.catalogId, title: picked.source.title, retrievedAt: picked.source.retrievedAt ?? "" } : undefined}
        specs={
          fill
            ? fill.specs
            : (src?.specs ?? []).map((s) => ({
                key: s.key,
                label: s.label,
                value: String(s.valueNum ?? s.valueText ?? ""),
                unit: s.unit ?? "",
                testMethod: s.testMethod ?? "",
                origin: s.origin ?? "",
              }))
        }
      />
    </>
  );
}
