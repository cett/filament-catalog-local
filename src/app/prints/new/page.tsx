import { addPrintEntryAction } from "@/app/actions";
import { PrintEntryForm } from "@/components/print-entry-form";
import { ProjectDatalist } from "@/components/project-datalist";
import { Flash, PageHeader } from "@/components/ui";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { listPrinterChoices, listSpoolChoices } from "@/server/prints";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("prints.new.title") };
}

export default async function NewPrintPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { t } = await getT();
  return (
    <>
      <PageHeader eyebrow={t("prints.eyebrow")} title={t("prints.new.title")} sub={t("prints.new.sub")} />
      <Flash ok={sp.ok} err={sp.err} />
      <PrintEntryForm action={addPrintEntryAction} spools={listSpoolChoices()} printers={listPrinterChoices()} today={todayIso()} />
      <ProjectDatalist />
    </>
  );
}
