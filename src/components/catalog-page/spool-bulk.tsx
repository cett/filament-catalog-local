"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { bagSpoolsBulkAction, moveSpoolsBulkAction, openBagsBulkAction } from "@/app/spool-bulk-actions";
import { Dialog } from "@/components/dialog";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { PlacePicker } from "@/components/locations/place-picker";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import type { FormState } from "@/lib/form-state";
import { spoolLabelsPath } from "@/lib/label-content";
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

/** The start of a new bag: the parent the domain picks per spool (null: the top level), and the default name under each parent. */
export interface BagDefaults {
  parents: ReadonlyMap<number, number | null>;
  names: ReadonlyMap<number | null, string>;
}

/** The place a choice names: a place of the tree, or null for "no place". */
const parentOfChoice = (c: PlaceChoice): number | null => ("locationId" in c ? c.locationId : null);

/** The bulk buttons of the selection bar and the dialog they open. The ticked rows are read from the table's rows. */
export function SpoolBulkButtons({
  rows,
  places,
  returnTo,
  bagOf = new Map(),
  bagDefaults,
}: {
  rows: readonly SpoolRow[];
  places: readonly PickerPlace[];
  returnTo: string;
  /** the bag of each spool that is in one (the server reads it): the other spools of the bag and its place */
  bagOf?: ReadonlyMap<number, BagOf>;
  /** what a new bag starts with (the server reads it): the place the domain picks for each spool, and the default name under each place */
  bagDefaults?: BagDefaults;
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
  // the place the bag dialog starts with is the one the domain would pick for the first ticked spool (the server reads it: a slot's
  // home, a bag's parent); without that read, the spool's own place
  const first = picked[0]?.s;
  const domainParent = first ? bagDefaults?.parents.get(first.id) : undefined;
  const startPlace: PlaceChoice =
    domainParent !== undefined
      ? domainParent === null
        ? { text: "" }
        : { locationId: domainParent }
      : first?.locationId != null && first.locationKind !== "vacbag" && first.locationKind !== "slot"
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
      {codes.length > 0 && (
        <Link href={spoolLabelsPath(codes)} className="btn btn-sm">
          {t("labels.title")}
        </Link>
      )}
      {open === "move" && <MoveDialog codes={codes} places={movePlaces} returnTo={returnTo} onClose={close} onDone={finish} />}
      {open === "bag" && (
        <BagDialog
          codes={codes}
          places={movePlaces}
          bagPlaces={bagPlaces}
          start={startPlace}
          names={bagDefaults?.names ?? new Map()}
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
          {t("catalog.bulk.moveTitle", { count: codes.length })}
        </h2>
        <p className="text-sm text-muted">{t("catalog.bulk.codes", { codes: codes.join(", ") })}</p>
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
  names = new Map(),
  returnTo,
  onClose,
  onDone,
}: {
  codes: string[];
  places: readonly PickerPlace[];
  bagPlaces: readonly PickerPlace[];
  /** the place the new bag starts under: the domain's pick, sent as it is unless the user changes it; null: none picked, so the
   *  form sends no parent and the domain puts the bag where the spool is */
  start: PlaceChoice | null;
  /** the default name of a new bag under each place (null: the top level) */
  names?: ReadonlyMap<number | null, string>;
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
  // the place of the new bag: the domain's pick at the start (null: none, the form sends no parent)
  const [choice, setChoice] = useState<PlaceChoice | null>(start);
  // the name starts as the default name of the place; a name the user typed stays, and a default follows a changed place
  const suggested = (c: PlaceChoice | null) => (c === null ? "" : (names.get(parentOfChoice(c)) ?? ""));
  const [name, setName] = useState(() => suggested(start));
  const pickPlace = (c: PlaceChoice) => {
    if (name === suggested(choice)) setName(suggested(c));
    setChoice(c);
  };
  const [bagId, setBagId] = useState(bagPlaces[0] ? String(bagPlaces[0].id) : "");
  return (
    <Dialog onClose={onClose} labelledBy={titleId} className="card w-full max-w-lg animate-fade !p-6 shadow-2xl">
      <form action={action} onSubmit={markSent} className="grid gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("catalog.bulk.bagTitle", { count: codes.length })}
        </h2>
        <p className="text-sm text-muted">{t("catalog.bulk.bagExplain")}</p>
        <input type="hidden" name="codes" value={JSON.stringify(codes)} />
        <input type="hidden" name="returnTo" value={returnTo} />
        {mode === "new" && choice !== null && <input type="hidden" name="parentId" value={placeField(choice)} />}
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
              <input
                name="name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("catalog.bulk.bagNamePlaceholder")}
              />
            </Field>
            <PlacePicker
              places={places.filter((p) => p.kind !== "vacbag")}
              value={choice ?? { text: "" }}
              onChange={pickPlace}
              label={t("catalog.bulk.bagPlace")}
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
                label: t("catalog.bulk.bagCount", { path: p.path, count: p.spoolsDirect }),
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
