"use client";

import { useActionState, useState } from "react";
import { moveSpoolsBulkAction } from "@/app/spool-bulk-actions";
import { BagDialog, MoveDialog, type BagDefaults } from "@/components/catalog-page/spool-bulk";
import { FormErrors } from "@/components/form-errors";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import type { PickerPlace, PlaceChoice } from "@/lib/location-rules";

// The bag buttons of one spool card: move it, and either take it out of its bag (to the bag's place) or put it into a bag. The
// dialogs are the bulk ones, with the one code of the spool. The new bag starts as the table's does: under the place the domain
// picks for the spool, with the default name under that place.

const NO_STATE: FormState = { errors: [] };

export function SpoolBagActions({
  code,
  spoolId,
  bag,
  places,
  returnTo,
  bagable,
  bagDefaults,
}: {
  code: string;
  spoolId: number;
  /** the bag the spool is in, when it is in one */
  bag: { parentId: number | null } | null;
  places: readonly PickerPlace[];
  returnTo: string;
  /** only a sealed or open spool goes into a bag: an empty or discarded one is offered the move alone */
  bagable: boolean;
  /** the place the domain picks for a new bag of the spool, and the default names (the page reads them); absent: no place picked */
  bagDefaults?: BagDefaults;
}) {
  const t = useT();
  const [open, setOpen] = useState<"move" | "bag" | null>(null);
  const [state, action, pending] = useActionState(moveSpoolsBulkAction, NO_STATE);
  const movePlaces = places.filter((p) => p.kind !== "slot");
  const bagPlaces = places.filter((p) => p.kind === "vacbag");
  const codes = JSON.stringify([code]);
  const domainParent = bagDefaults?.parents.get(spoolId);
  const start: PlaceChoice | null =
    domainParent === undefined ? null : domainParent === null ? { text: "" } : { locationId: domainParent };
  return (
    <div className="flex flex-wrap items-start gap-2">
      <button type="button" className="btn btn-sm" onClick={() => setOpen("move")}>
        {t("catalog.bulk.move")}
      </button>
      {bag ? (
        <form action={action} className="contents">
          <input type="hidden" name="codes" value={codes} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="locationId" value={bag.parentId === null ? "" : String(bag.parentId)} />
          <button type="submit" className="btn btn-sm" disabled={pending}>
            {t("spool.bag.takeOut")}
          </button>
          <FormErrors errors={state.errors} />
        </form>
      ) : (
        bagable && (
          <button type="button" className="btn btn-sm" onClick={() => setOpen("bag")}>
            {t("catalog.bulk.toBag")}
          </button>
        )
      )}
      {open === "move" && <MoveDialog codes={[code]} places={movePlaces} returnTo={returnTo} onClose={() => setOpen(null)} />}
      {open === "bag" && (
        <BagDialog
          codes={[code]}
          places={movePlaces}
          bagPlaces={bagPlaces}
          start={start}
          names={bagDefaults?.names}
          returnTo={returnTo}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
