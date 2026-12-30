"use client";

// Reference slice: see docs/reference-slice.md

import Link from "next/link";
import { type ReactNode, useActionState, useState } from "react";
import {
  addDryerAction,
  clearDryerAction,
  clearPrinterAction,
  deleteDryerAction,
  saveDryerAction,
  savePrinterAction,
  updateDryerAction,
} from "@/app/equipment-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { CardTitle } from "@/components/card-title";
import { SavedNote } from "@/components/saved-note";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import {
  DRYER_FIELDS,
  PRINTER_FIELDS,
  TRISTATE_OPTIONS,
  equipmentLabelKey,
  type DryerProfile,
  type EquipFieldDef,
  type Equipment,
  type EquipmentKind,
  type PrinterProfile,
} from "@/lib/equipment";
import type { TFn } from "@/i18n/core";
import type { FormState } from "@/lib/form-state";

const INITIAL: FormState = { ok: false, errors: [] };

/** One dryer of the list, as the page reads it: its id, whether it is the default one, and its stored fields. */
export type DryerRow = DryerProfile & { id: number; isDefault: boolean };

/** A mentett érték űrlap-szöveggé (tristate: yes / no / üres). */
function initial(v: unknown, f: EquipFieldDef): string {
  if (v === null || v === undefined) return "";
  if (f.type === "tristate") return v === true ? "yes" : v === false ? "no" : "";
  return String(v);
}

/**
 * A felszerelés-űrlapok: a nyomtató, az alapértelmezett szárító, a többi szárító (soronként egy kártya) és az új szárító.
 * Mezőik a PRINTER_FIELDS / DRYER_FIELDS leírásból épülnek, a validáció a szerveren fut.
 * `children`: további kártya(k) ugyanabban a rácsban (a szárítási küszöbök kártyája).
 * `places`: the storage places bound to a dryer; each dryer card names its own.
 */
export function EquipmentForms({
  equipment,
  dryers = [],
  places = [],
  children,
}: {
  equipment: Equipment;
  dryers?: DryerRow[];
  places?: { id: number; path: string; dryerId: number }[];
  children?: ReactNode;
}) {
  const t = useT();
  // törlés után (a mentett profil eltűnik) az űrlap üresen újraindul: a `ver` a `key`-ben újrakezdi; mentéskor nem indul újra, így a „Mentve.” üzenet látszik
  const defaultId = dryers.find((x) => x.isDefault)?.id ?? null;
  const [addOpen, setAddOpen] = useState(false);
  const [seen, setSeen] = useState({ p: equipment.printer !== null, d: equipment.dryer !== null, pv: 0, dv: 0, did: defaultId, dr: 0 });
  const p = equipment.printer !== null;
  const d = equipment.dryer !== null;
  if (seen.p !== p || seen.d !== d || seen.did !== defaultId)
    setSeen({
      p,
      d,
      pv: seen.pv + (seen.p && !p ? 1 : 0),
      dv: seen.dv + (seen.d && !d ? 1 : 0),
      did: defaultId,
      // the default form is rebuilt only when the default moves from one saved dryer to another: the first dryer saved (no default
      // before) keeps its form, so its "Saved." note stays
      dr: seen.dr + (seen.did !== null && defaultId !== null && seen.did !== defaultId ? 1 : 0),
    });
  const others = dryers.filter((x) => !x.isDefault);
  // what a dryer card shows about its places; the heir is the dryer that takes over when the default one is removed
  const boundTo = (dryerId: number): BoundInfo => ({
    places: places.filter((x) => x.dryerId === dryerId),
    name: dryers.find((x) => x.id === dryerId)?.name ?? null,
    heir: dryerId === defaultId ? (others[0] ?? null) : undefined,
  });
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <KindForm
        key={`p-${seen.pv}`}
        kind="printer"
        fields={PRINTER_FIELDS}
        saved={equipment.printer}
        save={savePrinterAction}
        clear={clearPrinterAction}
      />
      <KindForm
        key={`d-${seen.dv}-${seen.dr}`}
        kind="dryer"
        fields={DRYER_FIELDS}
        saved={equipment.dryer}
        save={saveDryerAction}
        clear={clearDryerAction}
        bound={defaultId === null ? undefined : boundTo(defaultId)}
      />
      {others.map((row) => (
        <KindForm
          key={`row-${row.id}`}
          kind="dryer"
          fields={DRYER_FIELDS}
          saved={row}
          save={updateDryerAction}
          row={row}
          remove={deleteDryerAction}
          bound={boundTo(row.id)}
        />
      ))}
      {defaultId !== null && (
        // the add form is mounted only while the panel is open: a closed one would still be in the page, with the same
        // labels as the saved dryer cards
        <details className="card" onToggle={(e) => setAddOpen(e.currentTarget.open)}>
          <summary className="link cursor-pointer text-sm">{t("equipment.dryer.new")}</summary>
          <div className="mt-4">
            {addOpen && (
              <KindForm
                key="new-dryer"
                kind="dryer"
                fields={DRYER_FIELDS}
                saved={null}
                save={addDryerAction}
                title={t("equipment.dryer.new")}
                idPrefix="dryer-new"
              />
            )}
          </div>
        </details>
      )}
      {children}
    </div>
  );
}

/** The places of one dryer; `heir` is given for the default dryer only (null: no other dryer is left after it). */
interface BoundInfo {
  places: { id: number; path: string }[];
  name: string | null;
  heir?: DryerRow | null;
}

/**
 * One form. Without `row` it is the printer or the default dryer, with the clear button of today. With `row` it is one dryer of the list:
 * its id goes in a hidden field, "Legyen alapértelmezett" submits setDefault=yes, and "Törlés" removes it.
 * A saved dryer (`bound` given) names its places, and its removal is asked again in the card, saying what goes with it.
 */
function KindForm({
  kind,
  fields,
  saved,
  save,
  clear,
  row,
  remove,
  title,
  idPrefix,
  bound,
}: {
  kind: EquipmentKind;
  fields: readonly EquipFieldDef[];
  saved: PrinterProfile | DryerProfile | null | DryerRow;
  save: (prev: FormState, fd: FormData) => Promise<FormState>;
  clear?: () => Promise<void>;
  row?: DryerRow;
  remove?: (fd: FormData) => Promise<void>;
  title?: string;
  /** the element-id prefix, when two forms of one kind are on the page (the add form beside the default card) */
  idPrefix?: string;
  bound?: BoundInfo;
}) {
  const t = useT();
  const [state, action, pending] = useActionState(save, INITIAL);
  const [asking, setAsking] = useState(false);
  // the two removals: the default dryer is cleared, a dryer of the list is deleted
  const removal = row ? remove : saved ? clear : undefined;
  const removalLabel = row ? t("equipment.delete") : t("equipment.clear");
  const rec = (saved ?? {}) as unknown as Record<string, unknown>;
  const value = (f: EquipFieldDef) => state.values?.[f.key] ?? initial(rec[f.key], f);
  const prefix = row ? `${kind}-${row.id}` : (idPrefix ?? kind);
  const id = (k: string) => `eq-${prefix}-${k}`;

  return (
    <form action={action} className="card space-y-4" aria-busy={pending}>
      <CardTitle>{title ?? (row ? (row.name ?? t("equipment.dryer.unnamed")) : t(`equipment.${kind}.title`))}</CardTitle>
      {row && <input type="hidden" name="id" value={row.id} />}
      <FormErrors errors={state.errors} title={t("equipment.errors")} />
      {state.ok && <SavedNote>{t("equipment.saved")}</SavedNote>}
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field
            key={f.key}
            className={f.key === "name" || f.key === "buildVolume" ? "sm:col-span-2" : ""}
            label={t(equipmentLabelKey(kind, f.key))}
            htmlFor={id(f.key)}
            unit={f.unit}
            hint={t(`equipment.help.${kind}.${f.key}`)}
            hintId={id(`${f.key}-help`)}
          >
            {f.type === "tristate" ? (
              <Select
                id={id(f.key)}
                name={f.key}
                className="input"
                defaultValue={value(f)}
                aria-describedby={id(`${f.key}-help`)}
                options={TRISTATE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
              />
            ) : (
              <input
                id={id(f.key)}
                name={f.key}
                className="input"
                defaultValue={value(f)}
                autoComplete="off"
                aria-describedby={id(`${f.key}-help`)}
                inputMode={f.type === "number" ? "decimal" : f.type === "int" ? "numeric" : "text"}
              />
            )}
          </Field>
        ))}
      </div>
      {bound && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted [overflow-wrap:anywhere]">
          <span>{t("equipment.dryer.bound")}</span>
          {bound.places.map((p) => (
            <Link key={p.id} href={`/locations?id=${p.id}`} className="link">
              {p.path}
            </Link>
          ))}
          {bound.places.length === 0 ? (
            <>
              <span>
                {t("equipment.dryer.boundNone")}{" "}
                {rich(t("equipment.dryer.boundAny"), [
                  (c) => (
                    <Link href="/locations" className="link">
                      {c}
                    </Link>
                  ),
                ])}
              </span>
              <button type="button" className="btn btn-sm ml-auto" disabled>
                {t("equipment.dryer.dryFrom")}
              </button>
            </>
          ) : (
            <Link href={`/equipment?place=${bound.places[0].id}#dry-from`} className="btn btn-sm ml-auto">
              {t("equipment.dryer.dryFrom")}
            </Link>
          )}
        </div>
      )}
      {/* only the printer and the default dryer: a blank save of those removes the profile; a dryer of the list or a new one does not */}
      {!row && !idPrefix && <p className="text-xs text-faint">{t("equipment.blankHint")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {t("equipment.save")}
        </button>
        {row && !row.isDefault && (
          <button type="submit" name="setDefault" value="yes" className="btn btn-ghost" disabled={pending}>
            {t("equipment.dryer.makeDefault")}
          </button>
        )}
        {removal &&
          !asking &&
          (bound ? (
            <button
              type="button"
              className={row ? "btn btn-danger btn-sm ml-auto" : "btn btn-ghost"}
              disabled={pending}
              onClick={() => setAsking(true)}
            >
              {removalLabel}
            </button>
          ) : (
            <button type="submit" formAction={removal} formNoValidate className="btn btn-ghost" disabled={pending}>
              {removalLabel}
            </button>
          ))}
        {state.ok && !row && (
          <Link href="/tuttirial" className="link ml-auto text-sm">
            {t("equipment.openTuttirial")}
          </Link>
        )}
      </div>
      {asking && bound && removal && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 px-3 py-2.5 text-sm">
          <p className="min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]">{removalText(t, bound)}</p>
          <button type="button" className="btn btn-sm" onClick={() => setAsking(false)}>
            {t("common.cancel")}
          </button>
          {/* the card stays when the default dryer is cleared and another takes over, so the question is put away by hand */}
          <button
            type="submit"
            formAction={async (fd) => {
              await removal(fd);
              setAsking(false);
            }}
            formNoValidate
            className="btn btn-danger btn-sm"
            disabled={pending}
          >
            {removalLabel}
          </button>
        </div>
      )}
    </form>
  );
}

/** What removing a dryer does, in the words of the question: who takes over, and which places lose their link. */
function removalText(t: TFn, bound: BoundInfo): string {
  const name = bound.name ?? t("equipment.dryer.unnamed");
  const unbound = bound.places.length
    ? ` ${t("equipment.dryer.confirm.unbind", { places: bound.places.map((p) => p.path).join(", ") })}`
    : "";
  if (bound.heir === undefined) return `${t("equipment.dryer.confirm.delete", { name })}${unbound}`;
  const head = bound.heir
    ? t("equipment.dryer.confirm.heir", { name, heir: bound.heir.name ?? t("equipment.dryer.unnamed") })
    : t("equipment.dryer.confirm.last", { name });
  return `${head}${unbound}`;
}
