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
 */
export function EquipmentForms({ equipment, dryers = [], children }: { equipment: Equipment; dryers?: DryerRow[]; children?: ReactNode }) {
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

/**
 * One form. Without `row` it is the printer or the default dryer, with the clear button of today. With `row` it is one dryer of the list:
 * its id goes in a hidden field, "Legyen alapértelmezett" submits setDefault=yes, and "Törlés" removes it (no second confirmation).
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
}) {
  const t = useT();
  const [state, action, pending] = useActionState(save, INITIAL);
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
        {saved && clear && (
          <button type="submit" formAction={clear} formNoValidate className="btn btn-ghost" disabled={pending}>
            {t("equipment.clear")}
          </button>
        )}
        {row && remove && (
          <button type="submit" formAction={remove} formNoValidate className="btn btn-danger btn-sm ml-auto" disabled={pending}>
            {t("equipment.delete")}
          </button>
        )}
        {state.ok && !row && (
          <Link href="/tuttirial" className="link ml-auto text-sm">
            {t("equipment.openTuttirial")}
          </Link>
        )}
      </div>
    </form>
  );
}
