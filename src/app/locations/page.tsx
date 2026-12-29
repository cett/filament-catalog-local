import Link from "next/link";
import { LocationTreeView, type TreeViewParams } from "@/components/locations/tree-view";
import { NewRootPlace } from "@/components/locations/new-root-place";
import { SlotsTab } from "@/components/locations/slots-tab";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.locations") };
}

const TABS = [
  { key: "tree", href: "/locations" },
  { key: "slots", href: "/locations?tab=slots" },
] as const;

export default async function LocationsPage({ searchParams }: { searchParams: Promise<TreeViewParams & { tab?: string }> }) {
  const { t } = await getT();
  const params = await searchParams;
  const tab = params.tab === "slots" ? "slots" : "tree";
  return (
    <>
      <PageHeader eyebrow={t("locations.eyebrow")} title={t("nav.locations")} sub={t(tab === "slots" ? "slots.sub" : "locations.sub")}>
        {tab === "tree" && <NewRootPlace />}
      </PageHeader>
      <div role="tablist" aria-label={t("locations.tabs")} className="mb-5 flex gap-1 border-b border-line">
        {TABS.map(({ key, href }) => (
          <Link
            key={key}
            href={href}
            role="tab"
            aria-selected={tab === key}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${tab === key ? "border-accent font-semibold text-fg" : "border-transparent font-medium text-muted hover:text-fg"}`}
          >
            {t(`locations.tab.${key}`)}
          </Link>
        ))}
      </div>
      {tab === "slots" ? <SlotsTab /> : <LocationTreeView params={params} />}
    </>
  );
}
