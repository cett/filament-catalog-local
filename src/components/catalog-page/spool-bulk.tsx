"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { bagSpoolsBulkAction, moveSpoolsBulkAction, openBagsBulkAction } from "@/app/spool-bulk-actions";
import { Dialog } from "@/components/dialog";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { PlacePicker } from "@/components/locations/place-picker";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import type { PickerPlace, PlaceChoice } from "@/lib/location-rules";
import type { BagOf } from "@/server/stock/spool-bags";
import { useSelection } from "./spool-selection";
import type { SpoolRow } from "./spools-table";

// The bulk actions of the catalog's spool table: the buttons of the selection bar, and one dialog each (move, into a bag, open the
// bags). Each dialog is a form that sends the ticked spool codes; the server action does the rest and goes back to the table.

const NO_STATE: FormState = { errors: [] };
const placeField = (choice: PlaceChoice) => ("locationId" in choice ? String(choice.locationId) : "");

/**
 * Returns the mark for a form's submit. Once a send has gone through, the dialog closes: the bulk actions redirect back on success,
 * so a send that is no longer pending and has returned no errors is done. A refusal comes back as errors and the dialog stays
 * open with them.
 */
function useCloseOnSend(state: FormState, pending: boolean, close: () => void): () => void {
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current || pending) return;
    sent.current = false;
    if (state.errors.length === 0) close();
  }, [pending, state, close]);
  return () => {
    sent.current = true;
  };
}

type Open = "move" | "bag" | "open" | null;

/** The bulk buttons of the selection bar and the dialog they open. The ticked rows are read from the table's rows. */
export function SpoolBulkButtons({
  rows,
  places,
  returnTo,
  bagOf = new Map(),
}: {
  rows: readonly SpoolRow[];
  places: readonly PickerPlace[];
  returnTo: string;
  /** the bag of each spool that is in one (the server reads it): the other spools of the bag and its place */
  bagOf?: ReadonlyMap<number, BagOf>;
}) {
  const t = useT();
  const { ids, clear } = useSelection();
  const [open, setOpen] = useState<Open>(null);
  // a finished send clears the ticks too: the same message back twice would not change the table's key
  const finish = () => {
    clear();
    setOpen(null);
  };
  const picked = rows.filter((r) => ids.has(r.s.id));
  const codes = picked.map((r) => r.s.code);
  // the bags the ticked spools are in, by the place id, with the text the spool keeps of it
  const bags = new Map<number, string>();
  for (const r of picked) if (r.s.locationKind === "vacbag" && r.s.locationId !== null) bags.set(r.s.locationId, r.s.location ?? "");
  // a new bag starts under the place the first ticked spool is in (a bag or a slot is not offered: its own place is the bag's)
  const first = picked[0]?.s;
  const startPlace: PlaceChoice =
    first?.locationId != null && first.locationKind !== "vacbag" && first.locationKind !== "slot"
      ? { locationId: first.locationId }
      : { text: "" };
  // each ticked bag with every spool in it (the ticked and the others) and the place its spools go to when it is opened
  const openBags: OpenBag[] = [...bags].map(([id, text]) => {
    const mine = picked.map((r) => bagOf.get(r.s.id)).find((b) => b?.bagId === id);
    const inBag = picked.filter((r) => r.s.locationId === id).map((r) => r.s.code);
    const parentId = mine?.parentId ?? null;
    const target = parentId === null ? t("picker.clear") : (places.find((p) => p.id === parentId)?.path ?? "");
    return { id, text, codes: [...new Set([...inBag, ...(mine?.mates ?? [])])], target };
  });
  const close = () => setOpen(null);
  const movePlaces = places.filter((p) => p.kind !== "slot");
  const bagPlaces = places.filter((p) => p.kind === "vacbag");

  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => setOpen("move")}>
        {t("catalog.bulk.move")}
      </button>
      <button type="button" className="btn btn-sm" onClick={() => setOpen("bag")}>
        {t("catalog.bulk.toBag")}
      </button>
      {bags.size > 0 && (
        <button type="button" className="btn btn-sm" onClick={() => setOpen("open")}>
          {t("catalog.bulk.openBags")}
        </button>
      )}
      {open === "move" && <MoveDialog codes={codes} places={movePlaces} returnTo={returnTo} onClose={close} onDone={finish} />}
      {open === "bag" && (
        <BagDialog
          codes={codes}
          places={movePlaces}
          bagPlaces={bagPlaces}
          start={startPlace}
          returnTo={returnTo}
          onClose={close}
          onDone={finish}
        />
      )}
      {open === "open" && <OpenDialog bags={openBags} returnTo={returnTo} onClose={close} onDone={finish} />}
    </>
  );
}

/** The move dialog: the ticked codes, or one code from a spool card. */
export function MoveDialog({
  codes,
  places,
  returnTo,
  onClose,
  onDone,
}: {
  codes: string[];
  places: readonly PickerPlace[];
  returnTo: string;
  onClose: () => void;
  /** what a finished send does; the dialog closes by `onClose` when it is not given */
  onDone?: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [state, action, pending] = useActionState(moveSpoolsBulkAction, NO_STATE);
  const markSent = useCloseOnSend(state, pending, onDone ?? onClose);
  // null until the user picks: "No place" is a pick too, but the dialog must not send a move the user has not chosen
  const [choice, setChoice] = useState<PlaceChoice | null>(null);
  return (
    <Dialog onClose={onClose} labelledBy={titleId} className="card w-full max-w-lg animate-fade !p-6 shadow-2xl">
      <form action={action} onSubmit={markSent} className="grid gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("catalog.bulk.moveTitle", { n: codes.length })}
        </h2>
        <input type="hidden" name="codes" value={JSON.stringify(codes)} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="locationId" value={choice ? placeField(choice) : ""} />
        <PlacePicker
          places={places}
          value={choice ?? { text: "" }}
          onChange={setChoice}
          label={t("catalog.bulk.moveTo")}
          hint={t("catalog.bulk.moveNoSlot")}
        />
        <FormErrors errors={state.errors} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t("catalog.bulk.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending || choice === null}>
            {t("catalog.bulk.move")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The into-a-bag dialog: a new bag or an existing one, for the ticked codes or one code from a spool card. */
export function BagDialog({
  codes,
  places,
  bagPlaces,
  start,
  returnTo,
  onClose,
  onDone,
}: {
  codes: string[];
  places: readonly PickerPlace[];
  bagPlaces: readonly PickerPlace[];
  start: PlaceChoice;
  returnTo: string;
  onClose: () => void;
  /** what a finished send does; the dialog closes by `onClose` when it is not given */
  onDone?: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [state, action, pending] = useActionState(bagSpoolsBulkAction, NO_STATE);
  const markSent = useCloseOnSend(state, pending, onDone ?? onClose);
  const [mode, setMode] = useState<"new" | "existing">("new");
  // null until the user picks a place: then the form sends no parent, and the domain puts the bag where the spool is
  const [choice, setChoice] = useState<PlaceChoice | null>(null);
  const [bagId, setBagId] = useState(bagPlaces[0] ? String(bagPlaces[0].id) : "");
  return (
    <Dialog onClose={onClose} labelledBy={titleId} className="card w-full max-w-lg animate-fade !p-6 shadow-2xl">
      <form action={action} onSubmit={markSent} className="grid gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("catalog.bulk.bagTitle", { n: codes.length })}
        </h2>
        <input type="hidden" name="codes" value={JSON.stringify(codes)} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="mode" value="new" checked={mode === "new"} onChange={() => setMode("new")} />
            {t("catalog.bulk.bagNew")}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="mode"
              value="existing"
              checked={mode === "existing"}
              onChange={() => setMode("existing")}
              disabled={bagPlaces.length === 0}
            />
            {t("catalog.bulk.bagExisting")}
          </label>
        </div>
        {mode === "new" ? (
          <>
            <Field label={t("catalog.bulk.bagName")}>
              <input name="name" className="input" placeholder={t("catalog.bulk.bagNamePlaceholder")} />
            </Field>
            {choice && <input type="hidden" name="parentId" value={placeField(choice)} />}
            <PlacePicker
              places={places.filter((p) => p.kind !== "vacbag")}
              value={choice ?? start}
              onChange={setChoice}
              label={t("catalog.bulk.bagPlace")}
              hint={choice === null ? t("catalog.bulk.bagPlaceDefault") : undefined}
            />
          </>
        ) : (
          <Field label={t("catalog.bulk.bagPick")}>
            <Select
              name="bagId"
              value={bagId}
              onChange={(e) => setBagId(e.target.value)}
              options={bagPlaces.map((p) => ({
                value: String(p.id),
                label: t("catalog.bulk.bagCount", { path: p.path, n: p.spoolsDirect }),
              }))}
            />
          </Field>
        )}
        {bagPlaces.length === 0 && <p className="text-sm text-muted">{t("catalog.bulk.bagNone")}</p>}
        <FormErrors errors={state.errors} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t("catalog.bulk.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t("catalog.bulk.bagSubmit")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A bag to open: its id and the text it has, every spool code in it, and the place its spools go to. */
interface OpenBag {
  id: number;
  text: string;
  codes: string[];
  target: string;
}

function OpenDialog({
  bags,
  returnTo,
  onClose,
  onDone,
}: {
  bags: readonly OpenBag[];
  returnTo: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [state, action, pending] = useActionState(openBagsBulkAction, NO_STATE);
  const markSent = useCloseOnSend(state, pending, onDone ?? onClose);
  return (
    <Dialog onClose={onClose} labelledBy={titleId} className="card w-full max-w-lg animate-fade !p-6 shadow-2xl">
      <form action={action} onSubmit={markSent} className="grid gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("catalog.bulk.openTitle")}
        </h2>
        <input type="hidden" name="bagIds" value={JSON.stringify(bags.map((b) => b.id))} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <ul className="grid gap-3 text-sm">
          {bags.map((b) => (
            <li key={b.id} className="grid gap-1">
              <span className="font-medium">{b.text}</span>
              <ul className="list-disc pl-5 text-muted">
                {b.codes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
              <span className="text-xs text-muted">{t("catalog.bulk.openTo", { place: b.target })}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">{t("catalog.bulk.openWarn")}</p>
        <FormErrors errors={state.errors} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t("catalog.bulk.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t("catalog.bulk.openSubmit")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
