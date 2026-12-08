"use client";

import { useActionState, useState } from "react";
import { previewSpoolEventChangeAction } from "@/app/actions";
import { FormErrors } from "@/components/form-errors";
import { SpoolEventFields, type EventFormValues } from "@/components/filament-page/spool-event-fields";
import { SpoolEventReviewPanel } from "@/components/filament-page/spool-event-review";
import { useT } from "@/i18n/client";
import type { SpoolEventReview, SpoolEventReviewState } from "@/lib/spool-event-review";

/** The form values back from the raw entries a failed preview returned (so the typed text is not lost). */
function valuesFromRaw(raw: Record<string, string>, fallback: EventFormValues): EventFormValues {
  return {
    type: raw.type ?? fallback.type,
    at: raw.at ?? fallback.at,
    remainingG: raw.remainingG ?? "",
    usedG: raw.usedG ?? "",
    isEstimate: raw.isEstimate === "on",
    dryTempC: raw.dryTempC ?? "",
    dryHours: raw.dryHours ?? "",
    newStatus: raw.newStatus ?? "",
    note: raw.note ?? "",
  };
}

interface Props {
  profileId: number;
  spoolId: number;
  eventId: number;
  /** the stored event as the form shows it */
  initial: EventFormValues;
  /** a status event whose status cannot be read from its note: the form says so and preselects no status */
  statusUnknown: boolean;
  /** `date · type` of every event of the spool by id (the block message names events) */
  eventNames: Record<number, string>;
}

/**
 * The Edit and Delete controls of one event of the log. Edit opens the form (the fields of the "record event" form, filled with
 * the stored event) and "Continue to the summary" writes nothing: the summary comes back and only its approval saves. Delete goes
 * straight to the summary. Hidden when printing, like the other controls.
 */
export function SpoolEventControls({ profileId, spoolId, eventId, initial, statusUnknown, eventNames }: Props) {
  const t = useT();
  const [state, formAction, pending] = useActionState<SpoolEventReviewState, FormData>(previewSpoolEventChangeAction, { errors: [] });
  const [editing, setEditing] = useState(false);
  // the summary that was closed again (Back, Cancel); a new preview is a new object, so it shows
  const [closed, setClosed] = useState<SpoolEventReview | null>(null);
  const review = state.review && state.review !== closed ? state.review : null;
  const close = () => {
    setClosed(state.review ?? null);
    setEditing(false);
  };
  // what the user typed last (a failed or a summarised edit), else the stored event; a delete preview carries no form values
  const values = state.values?.kind === "edit" ? valuesFromRaw(state.values, initial) : initial;
  const ids = (
    <>
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="spoolId" value={spoolId} />
      <input type="hidden" name="eventId" value={eventId} />
    </>
  );

  return (
    <>
      <span className="no-print ml-auto inline-flex gap-1">
        <button
          type="button"
          className="btn btn-sm"
          aria-expanded={editing && !review}
          onClick={() => (setClosed(state.review ?? null), setEditing(true))}
        >
          {t("spool.event.edit.button")}
        </button>
        <form action={formAction} onSubmit={() => setClosed(null)}>
          {ids}
          <input type="hidden" name="kind" value="delete" />
          <button className="btn btn-danger btn-sm" disabled={pending}>
            {t("spool.event.delete.button")}
          </button>
        </form>
      </span>
      {review ? (
        <div className="no-print w-full">
          <SpoolEventReviewPanel
            profileId={profileId}
            spoolId={spoolId}
            review={review}
            eventNames={eventNames}
            onCancel={close}
            onBack={review.plan.kind === "edit" ? () => (setClosed(state.review ?? null), setEditing(true)) : undefined}
          />
        </div>
      ) : (
        editing && (
          <form action={formAction} onSubmit={() => setClosed(null)} className="no-print mt-2 grid w-full gap-2 sm:grid-cols-6">
            {ids}
            <input type="hidden" name="kind" value="edit" />
            <div className="sm:col-span-6">
              <FormErrors errors={state.errors} />
              {statusUnknown && <p className="text-xs text-warn">{t("spool.event.edit.statusUnknown")}</p>}
            </div>
            <SpoolEventFields t={t} values={values} />
            <div className="flex items-end justify-end gap-2 sm:col-span-6">
              <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary btn-sm" disabled={pending}>
                {pending ? t("common.saving") : t("spool.event.edit.continue")}
              </button>
            </div>
          </form>
        )
      )}
    </>
  );
}
