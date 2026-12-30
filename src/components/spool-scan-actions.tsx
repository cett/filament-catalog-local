"use client";

// The moves of a scanned spool: into a bag, back to the place it came from, and to a chosen place. Each one is an existing action
// of the table (the bulk dialogs and the move form); this only lays them out for a phone and names the home place.

import { useActionState, useState } from "react";
import { moveSpoolsBulkAction } from "@/app/spool-bulk-actions";
import { BagDialog, MoveDialog, type BagDefaults } from "@/components/catalog-page/spool-bulk";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import type { PickerPlace, PlaceChoice } from "@/lib/location-rules";

const NO_STATE: FormState = { errors: [] };

export function SpoolScanActions({
  code,
  spoolId,
  home,
  inBag,
  bagable,
  places,
  bagDefaults,
  returnTo,
}: {
  code: string;
  spoolId: number;
  /** the place the spool goes back to (the place it came from), when there is one and it is not where the spool is now */
  home: { id: number; path: string } | null;
  /** the spool is in a bag already: it is not offered a second one, as on the spool card */
  inBag: boolean;
  /** only a sealed or open spool goes into a bag: an empty or discarded one is offered the moves alone */
  bagable: boolean;
  places: readonly PickerPlace[];
  bagDefaults: BagDefaults;
  returnTo: string;
}) {
  const t = useT();
  const [open, setOpen] = useState<"move" | "bag" | null>(null);
  const [state, action, pending] = useActionState(moveSpoolsBulkAction, NO_STATE);
  const movePlaces = places.filter((p) => p.kind !== "slot");
  const bagPlaces = places.filter((p) => p.kind === "vacbag");
  const codes = JSON.stringify([code]);
  // the new bag starts as the table's does: under the place the domain picks for the spool
  const domainParent = bagDefaults.parents.get(spoolId);
  const start: PlaceChoice | null = domainParent === undefined ? null : domainParent === null ? { text: "" } : { locationId: domainParent };
  return (
    <div className="flex flex-col gap-2">
      {home && (
        <form action={action} className="contents">
          <input type="hidden" name="codes" value={codes} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="locationId" value={String(home.id)} />
          <button type="submit" className="btn btn-primary w-full justify-center" disabled={pending}>
            {t("scan.spool.returnHome", { path: home.path })}
          </button>
          <FormErrors errors={state.errors} />
        </form>
      )}
      {bagable && !inBag && (
        <button type="button" className="btn w-full justify-center" onClick={() => setOpen("bag")}>
          {t("scan.spool.intoBag")}
        </button>
      )}
      <button type="button" className="btn w-full justify-center" onClick={() => setOpen("move")}>
        {t("scan.spool.moveElsewhere")}
      </button>
      {open === "move" && <MoveDialog codes={[code]} places={movePlaces} returnTo={returnTo} onClose={() => setOpen(null)} />}
      {open === "bag" && (
        <BagDialog
          codes={[code]}
          places={movePlaces}
          bagPlaces={bagPlaces}
          start={start}
          names={bagDefaults.names}
          returnTo={returnTo}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
