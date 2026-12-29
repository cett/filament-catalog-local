"use client";

// The dialogs of the Locations page: new place, rename, move, delete. What they tell ahead (a taken name, a target that cannot
// be, a place that is not empty) is a convenience; the server action checks again and its error is shown in the dialog.

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useId, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createLocationAction, deleteLocationAction, moveLocationAction, renameLocationAction } from "@/app/location-actions";
import { Dialog } from "@/components/dialog";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import { joinLocationPath, LOCATION_KINDS, type LocationKind } from "@/lib/location-path";
import {
  goneList,
  LOCATION_LIMITS,
  moveTargets,
  nameProblem,
  namesTo,
  placeHref,
  subtreeOf,
  type NameProblem,
  type PlaceFormState,
  type PlaceRef,
} from "@/lib/location-rules";

const EMPTY: PlaceFormState = { errors: [] };

/** A button that opens a dialog and gets the focus back when the dialog closes. */
function Opener({
  label,
  className,
  disabled,
  children,
}: {
  label: string;
  className: string;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  // the button that opened the dialog, null while it is closed
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const close = () => {
    trigger?.focus();
    setTrigger(null);
  };
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={(e) => setTrigger(e.currentTarget)}>
        {label}
      </button>
      {/* in the body: inside a card (which has a backdrop filter) a fixed dialog would be placed against the card */}
      {trigger && createPortal(children(close), document.body)}
    </>
  );
}

function PlaceDialog({
  title,
  action,
  onClose,
  submitLabel,
  danger,
  blocked,
  children,
}: {
  title: string;
  action: (prev: PlaceFormState, fd: FormData) => Promise<PlaceFormState>;
  onClose: () => void;
  submitLabel: string;
  danger?: boolean;
  blocked?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const titleId = useId();
  const [state, submit, pending] = useActionState(async (prev: PlaceFormState, fd: FormData) => {
    const next = await action(prev, fd);
    if (next.done) {
      onClose();
      router.replace(placeHref(next.done), { scroll: false });
    }
    return next;
  }, EMPTY);
  // sent by hand: a form `action` would reset the fields after a refusal, and the user would type the name again
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => submit(fd));
  };
  return (
    // the panel is a grid item: without `min-w-0` a name that is one long word (or a cut-off one in the move list) widens it past
    // the screen; `anywhere` wraps such a word (`break-words` below this would undo it)
    <Dialog
      onClose={onClose}
      labelledBy={titleId}
      className="card w-full min-w-0 max-w-lg !bg-raised text-left shadow-2xl [overflow-wrap:anywhere]"
    >
      <form onSubmit={onSubmit} className="space-y-3.5">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <FormErrors errors={state.errors} />
        {children}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} disabled={blocked || pending}>
            {submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function useProblemText() {
  const t = useT();
  return (p: NameProblem): string => {
    const max = LOCATION_LIMITS.path;
    if (p.kind === "slash") return t("locations.name.slash");
    if (p.kind === "long") return t("locations.name.long", { max: LOCATION_LIMITS.name });
    if (p.kind === "taken") return t("locations.name.taken");
    if (p.kind === "path") return t("locations.name.path", { length: p.length, max });
    return t("locations.name.subpath", { path: p.path, length: p.path.length, max });
  };
}

/** The name and kind fields with the path they would give. `self`: the place being renamed, null for a new one. */
function NameFields({
  places,
  parentId,
  self,
  name,
  kind,
  onName,
  onKind,
}: {
  places: readonly PlaceRef[];
  parentId: number | null;
  self: number | null;
  name: string;
  kind: LocationKind;
  onName: (v: string) => void;
  onKind: (v: LocationKind) => void;
}) {
  const t = useT();
  const problemText = useProblemText();
  const problem = nameProblem(places, parentId, name, self);
  const path = joinLocationPath([...namesTo(places, parentId), name.trim() || "…"]);
  return (
    <>
      <Field label={t("locations.form.name")}>
        <input
          name="name"
          className="input"
          value={name}
          onChange={(e) => onName(e.target.value)}
          placeholder={t("locations.form.namePlaceholder")}
          autoComplete="off"
          aria-invalid={problem !== null}
        />
      </Field>
      <Field label={t("locations.form.kind")}>
        <Select
          name="kind"
          value={kind}
          onChange={(e) => onKind(e.target.value as LocationKind)}
          options={LOCATION_KINDS.map((k) => ({ value: k, label: t(`location.kind.${k}`) }))}
        />
      </Field>
      <p className="text-sm text-muted">
        {t("locations.field.path")}: <span className="text-fg">{path}</span>{" "}
        <span className="mono">{t("locations.pathLength", { length: path.length, max: LOCATION_LIMITS.path })}</span>
      </p>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problemText(problem)}
        </p>
      )}
    </>
  );
}

/** A dryer as the dialogs offer it; a null name: it has none. */
export interface DryerChoice {
  id: number;
  name: string | null;
}

/** The dryer of the place. No field while there is no dryer to choose: the form then says nothing about it. */
function DryerField({ dryers, value, onChange }: { dryers: readonly DryerChoice[]; value: string; onChange: (v: string) => void }) {
  const t = useT();
  if (dryers.length === 0) return null;
  return (
    <Field label={t("locations.form.dryer")}>
      <Select
        name="dryerId"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={[
          { value: "", label: t("locations.form.noDryer") },
          ...dryers.map((d) => ({ value: String(d.id), label: d.name ?? t("equipment.dryer.unnamed") })),
        ]}
      />
    </Field>
  );
}

function NewPlaceDialog({
  places,
  parent,
  dryers,
  onClose,
}: {
  places: readonly PlaceRef[];
  parent: PlaceRef | null;
  dryers: readonly DryerChoice[];
  onClose: () => void;
}) {
  const t = useT();
  const parentId = parent?.id ?? null;
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LocationKind>(parent ? "box" : "room");
  const [dryer, setDryer] = useState("");
  return (
    <PlaceDialog
      title={parent ? t("locations.dialog.newIn", { name: parent.name }) : t("locations.dialog.newRoot")}
      action={createLocationAction}
      onClose={onClose}
      submitLabel={t("locations.submit.create")}
      blocked={!name.trim() || nameProblem(places, parentId, name, null) !== null}
    >
      <input type="hidden" name="parentId" value={parentId ?? ""} />
      <NameFields places={places} parentId={parentId} self={null} name={name} kind={kind} onName={setName} onKind={setKind} />
      <DryerField dryers={dryers} value={dryer} onChange={setDryer} />
    </PlaceDialog>
  );
}

export function NewPlaceButton({
  places,
  parent,
  dryers = [],
  label,
  className,
  disabled,
}: {
  places: readonly PlaceRef[];
  parent: PlaceRef | null;
  dryers?: readonly DryerChoice[];
  label: string;
  className: string;
  disabled?: boolean;
}) {
  return (
    <Opener label={label} className={className} disabled={disabled}>
      {(close) => <NewPlaceDialog places={places} parent={parent} dryers={dryers} onClose={close} />}
    </Opener>
  );
}

interface NodeProps {
  places: readonly PlaceRef[];
  node: PlaceRef;
  /** the spools of the place and of everything below it, and how many of them are used up or thrown out */
  spools: { total: number; empty: number; discarded: number };
  onClose: () => void;
}

function RenameDialog({
  places,
  node,
  spools,
  dryers,
  dryerId,
  onClose,
}: NodeProps & { dryers: readonly DryerChoice[]; dryerId: number | null }) {
  const t = useT();
  const [name, setName] = useState(node.name);
  const [kind, setKind] = useState<LocationKind>(node.kind);
  const [dryer, setDryer] = useState(String(dryerId ?? ""));
  const unchanged = name.trim() === node.name && kind === node.kind && dryer === String(dryerId ?? "");
  return (
    <PlaceDialog
      title={t("locations.dialog.rename", { name: node.name })}
      action={renameLocationAction}
      onClose={onClose}
      submitLabel={t("common.save")}
      blocked={!name.trim() || unchanged || nameProblem(places, node.parentId, name, node.id) !== null}
    >
      <input type="hidden" name="id" value={node.id} />
      <NameFields places={places} parentId={node.parentId} self={node.id} name={name} kind={kind} onName={setName} onKind={setKind} />
      <DryerField dryers={dryers} value={dryer} onChange={setDryer} />
      <p className="text-sm text-muted">{t("locations.rename.note", { count: spools.total })}</p>
    </PlaceDialog>
  );
}

/** `initialTarget`: the new parent chosen already (a drop on the tree); null: none chosen yet. */
function MoveDialog({ places, node, spools, onClose, initialTarget = null }: NodeProps & { initialTarget?: string | null }) {
  const t = useT();
  const [target, setTarget] = useState<string | null>(initialTarget);
  return (
    <PlaceDialog
      title={t("locations.dialog.move", { name: node.name })}
      action={moveLocationAction}
      onClose={onClose}
      submitLabel={t("locations.action.move")}
      blocked={target === null}
    >
      <input type="hidden" name="id" value={node.id} />
      <p className="text-sm text-muted">
        {t("locations.move.intro", { places: subtreeOf(places, node.id).size - 1, count: spools.total })}
      </p>
      <fieldset className="max-h-80 min-w-0 overflow-y-auto rounded-lg border border-line-strong bg-bg/70 p-1">
        <legend className="sr-only">{t("locations.move.targets")}</legend>
        {moveTargets(places, node.id).map((target_) => {
          const value = String(target_.id ?? "");
          return (
            <label
              key={value}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${target_.block ? "text-faint" : "cursor-pointer hover:bg-raised"}`}
              style={{ paddingLeft: `${0.5 + target_.depth}rem` }}
            >
              <input
                type="radio"
                name="parentId"
                value={value}
                checked={target === value}
                disabled={target_.block !== null}
                onChange={() => setTarget(value)}
              />
              <span className="min-w-0 flex-1 truncate">{target_.name ?? t("locations.move.root")}</span>
              {target_.block && <span className="shrink-0 text-xs">{t(`locations.move.block.${target_.block}`)}</span>}
            </label>
          );
        })}
      </fieldset>
    </PlaceDialog>
  );
}

function DeleteDialog({ places, node, spools, onClose }: NodeProps) {
  const t = useT();
  const children = places.filter((p) => p.parentId === node.id).length;
  const empty = children === 0 && spools.total === 0;
  const gone = goneList(t, spools.empty, spools.discarded);
  return (
    <PlaceDialog
      title={t("locations.dialog.delete", { name: node.name })}
      action={deleteLocationAction}
      onClose={onClose}
      submitLabel={t("locations.action.delete")}
      danger
      blocked={!empty}
    >
      <input type="hidden" name="id" value={node.id} />
      {empty ? (
        <p className="text-sm">{t("locations.delete.confirm")}</p>
      ) : (
        <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {t("locations.delete.blocked", { places: children, count: spools.total })}
          {gone && ` ${t("locations.delete.gone", { list: gone })}`}
        </p>
      )}
    </PlaceDialog>
  );
}

/** The move window opened by a drop on the tree: the new parent is chosen already, and nothing is written before the user approves. */
export function MoveFromDrop({
  places,
  node,
  spools,
  target,
  onClose,
}: Omit<NodeProps, "onClose"> & { target: number | null; onClose: () => void }) {
  return createPortal(
    <MoveDialog places={places} node={node} spools={spools} onClose={onClose} initialTarget={String(target ?? "")} />,
    document.body,
  );
}

/** The buttons of the selected place. */
export function PlaceActions({
  places,
  node,
  spools,
  dryers = [],
  dryerId = null,
}: Omit<NodeProps, "onClose"> & { dryers?: readonly DryerChoice[]; dryerId?: number | null }) {
  const t = useT();
  const props = { places, node, spools };
  return (
    <div className="flex flex-wrap gap-2">
      <NewPlaceButton
        places={places}
        parent={node}
        dryers={dryers}
        label={t("locations.action.new")}
        className="btn"
        disabled={node.kind === "slot"}
      />
      <Opener label={t("locations.action.rename")} className="btn">
        {(close) => <RenameDialog {...props} dryers={dryers} dryerId={dryerId} onClose={close} />}
      </Opener>
      <Opener label={t("locations.action.move")} className="btn">
        {(close) => <MoveDialog {...props} onClose={close} />}
      </Opener>
      <Opener label={t("locations.action.delete")} className="btn btn-danger">
        {(close) => <DeleteDialog {...props} onClose={close} />}
      </Opener>
    </div>
  );
}
