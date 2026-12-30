"use client";

import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import { moveSpoolsBulkAction } from "@/app/spool-bulk-actions";
import { SelectionBar, SpoolSelectionProvider, useSelection } from "@/components/catalog-page/spool-selection";
import { FormErrors } from "@/components/form-errors";
import { PlacePicker } from "@/components/locations/place-picker";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import { spoolLabelsPath } from "@/lib/label-content";
import type { PickerPlace, PlaceChoice } from "@/lib/location-rules";

// The spool list of the Locations page: the ticks of its rows, and the bar that moves the ticked spools to a place the user picks
// or opens their labels. The target starts empty and the move waits for a pick; a slot is never offered (the Slots tab loads
// them). The list is server-rendered; it goes in as the children of the selection.

const NO_STATE: FormState = { errors: [] };
const placeField = (choice: PlaceChoice) => ("locationId" in choice ? String(choice.locationId) : "");

export function PlaceSpoolsSelection({
  rows,
  places,
  returnTo,
  resetKey,
  children,
}: {
  /** the spools of the list: the id and the code of each, the codes are what the move sends */
  rows: readonly { id: number; code: string }[];
  /** the places the target picker offers (a slot is loaded from the Slots tab, so the picker drops it) */
  places: readonly PickerPlace[];
  returnTo: string;
  /** a new key when the page comes back with a message: the ticks start over */
  resetKey: string;
  children: ReactNode;
}) {
  return (
    <SpoolSelectionProvider key={resetKey}>
      <SelectionBar>
        <PlaceMoveBar rows={rows} places={places} returnTo={returnTo} />
      </SelectionBar>
      {children}
    </SpoolSelectionProvider>
  );
}

function PlaceMoveBar({
  rows,
  places,
  returnTo,
}: {
  rows: readonly { id: number; code: string }[];
  places: readonly PickerPlace[];
  returnTo: string;
}) {
  const t = useT();
  const { ids } = useSelection();
  const codes = rows.filter((r) => ids.has(r.id)).map((r) => r.code);
  const [state, action, pending] = useActionState(moveSpoolsBulkAction, NO_STATE);
  // null until the user picks: "No place" is a pick too, but a move must not go to a place nobody chose
  const [choice, setChoice] = useState<PlaceChoice | null>(null);
  const offered = places.filter((p) => p.kind !== "slot");
  return (
    <form action={action} className="flex w-full flex-wrap items-end gap-3">
      <input type="hidden" name="codes" value={JSON.stringify(codes)} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="locationId" value={choice ? placeField(choice) : ""} />
      <div className="min-w-[16rem] flex-1">
        <PlacePicker
          places={offered}
          value={choice ?? { text: "" }}
          onChange={setChoice}
          label={t("catalog.bulk.moveTo")}
          hint={t("catalog.bulk.moveNoSlot")}
        />
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={pending || codes.length === 0 || choice === null}>
        {t("locations.bulk.move", { n: codes.length })}
      </button>
      {codes.length > 0 && (
        <Link href={spoolLabelsPath(codes)} className="btn btn-sm">
          {t("labels.title")}
        </Link>
      )}
      <div className="w-full">
        <FormErrors errors={state.errors} />
      </div>
    </form>
  );
}
