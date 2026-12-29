import { LocationTreeView, type TreeViewParams } from "@/components/locations/tree-view";
import { NewRootPlace } from "@/components/locations/new-root-place";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.locations") };
}

export default async function LocationsPage({ searchParams }: { searchParams: Promise<TreeViewParams> }) {
  const { t } = await getT();
  return (
    <>
      <PageHeader eyebrow={t("locations.eyebrow")} title={t("nav.locations")} sub={t("locations.sub")}>
        <NewRootPlace />
      </PageHeader>
      <LocationTreeView params={await searchParams} />
    </>
  );
}
