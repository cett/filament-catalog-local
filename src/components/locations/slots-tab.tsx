// The Slots tab of the Locations page: it reads its data; the cards and dialogs are the client's (slots-board.tsx).

import Link from "next/link";
import { Empty } from "@/components/empty";
import { SlotsBoard } from "@/components/locations/slots-board";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { slotsView } from "@/server/slot-view";

export async function SlotsTab() {
  const { t } = await getT();
  const view = slotsView();
  // with a printer there is always a group (its external holders), so this is a tree with neither a printer nor a slot
  if (view.groups.length === 0)
    return (
      <Empty title={t("slots.empty.title")}>
        <p>{t("slots.empty.body")}</p>
        <Link href="/locations" className="btn btn-primary mt-3">
          {t("slots.empty.link")}
        </Link>
      </Empty>
    );
  return <SlotsBoard view={view} today={todayIso()} />;
}
