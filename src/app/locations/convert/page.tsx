import Link from "next/link";
import { ConvertBoard } from "@/components/locations/convert-board";
import { PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { planLocationConvert } from "@/server/location-convert";
import { locationTree } from "@/server/locations";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("locations.convert.title") };
}

export default async function LocationConvertPage() {
  const { t } = await getT();
  // with no choice the plan only lists what there is to choose from
  const { texts, storageMethods } = planLocationConvert();
  return (
    <>
      <nav aria-label={t("locations.breadcrumb")} className="mb-2 flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <Link href="/locations" className="link">
          {t("nav.locations")}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{t("locations.convert.crumb")}</span>
      </nav>
      <PageHeader title={t("locations.convert.title")} sub={t("locations.convert.sub")} />
      <ConvertBoard texts={texts} methods={storageMethods} places={locationTree().map((n) => ({ id: n.id, path: n.path }))} />
    </>
  );
}
