"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveProfileAction } from "@/app/actions";
import { Disclosure } from "@/components/disclosure";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { Select } from "@/components/select";
import { SwatchRow } from "@/components/swatch-row";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import {
  FIELDS,
  FIELD_GROUPS,
  ORIGINS,
  SPEC_PRESETS,
  familyLabel,
  fieldHintKey,
  fieldLabelKey,
  fieldOptionKey,
  groupLabelKey,
  originKey,
  type FieldDef,
} from "@/lib/fields";
import { previewHexes, typedEanWarnings } from "@/lib/profile-values";
import type { FormState } from "@/lib/form-state";

export interface SpecRow {
  key: string;
  label: string;
  value: string;
  unit: string;
  testMethod: string;
  origin: string;
}

interface Props {
  id?: number;
  initial: Record<string, string>;
  origins: Record<string, string>;
  specs: SpecRow[];
  /**
   * The country select's options (code + name in the UI language, sorted), computed by the SERVER page and passed down. The client
   * never asks Intl.DisplayNames for them: the browser's ICU names a few countries differently from the server's, so a client-side
   * list would not match the server HTML and React would reject the hydration.
   */
  countries: { value: string; label: string }[];
  /** Set when the form was filled from a catalogue entry: the save checks the "already there" rule again and writes the source row. */
  catalog?: { id: string; title: string; retrievedAt: string };
  /**
   * The values the form offers for a text field (its browser drop-down): computed by the SERVER page from the user's own earlier
   * profiles and passed down, so the client never reads the database. Without it the markup is what it was.
   */
  suggestions?: Record<string, string[]>;
}

const OPEN_BY_DEFAULT = new Set(["identity", "color", "physical", "print", "drying"]);

/** The data-origin choices (measured, estimate...) of the origin pickers, labelled in the caller's locale. */
const originOptionsFor = (t: ReturnType<typeof useT>) => ORIGINS.map((o) => ({ value: o, label: t(originKey(o)) }));

export function ProfileForm({ id, initial, origins, specs: initialSpecs, countries, catalog, suggestions }: Props) {
  const t = useT();
  const originOptions = originOptionsFor(t);
  const [state, action, pending] = useActionState<FormState, FormData>(saveProfileAction, { errors: [] });
  const [specs, setSpecs] = useState<SpecRow[]>(initialSpecs);
  const [hex, setHex] = useState(initial.colorHex ?? "");
  const val = (k: string) => state.values?.[`f.${k}`] ?? initial[k] ?? "";
  const org = (k: string) => state.values?.[`o.${k}`] ?? origins[k] ?? "";
  const setSpec = (i: number, patch: Partial<SpecRow>) => setSpecs((s) => s.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <form action={action} className="space-y-4" key={state.values ? JSON.stringify(state.errors) : "fresh"}>
      {id && <input type="hidden" name="id" value={id} />}
      {catalog && (
        <>
          <input type="hidden" name="catalogId" value={catalog.id} />
          <input type="hidden" name="catalogTitle" value={catalog.title} />
          <input type="hidden" name="catalogRetrievedAt" value={catalog.retrievedAt} />
        </>
      )}
      <input
        type="hidden"
        name="specs"
        value={JSON.stringify(
          specs
            .filter((s) => s.key.trim() && s.value.trim())
            .map((s) => ({
              key: s.key.trim(),
              label: s.label.trim() || s.key.trim(),
              value: s.value.trim(),
              unit: s.unit || null,
              testMethod: s.testMethod || null,
              origin: s.origin || null,
            })),
        )}
      />

      <FormErrors errors={state.errors} title={t("profile.form.error")} />

      <p className="rounded-xl border border-line bg-surface/60 px-4 py-3 text-xs leading-relaxed text-muted">
        {rich(t("profile.form.originNote"), [(c) => <strong className="text-fg">{c}</strong>])}
      </p>

      {FIELD_GROUPS.map((g) => {
        const fields = FIELDS.filter((f) => f.group === g.key);
        const filled = fields.filter((f) => val(f.key) !== "").length;
        return (
          <Disclosure
            key={g.key}
            title={t(groupLabelKey(g.key))}
            meta={t("profile.form.filled", { filled, total: fields.length })}
            open={OPEN_BY_DEFAULT.has(g.key) || filled > 0}
            bodyClassName="grid gap-x-4 gap-y-4"
            bodyClassNameAfter="sm:grid-cols-2 xl:grid-cols-3"
          >
            {fields.map((f) => (
              <FieldInput
                key={f.key}
                f={f}
                value={val(f.key)}
                origin={org(f.key)}
                countries={countries}
                suggestions={suggestions?.[f.key]}
                hex={f.type === "color" ? hex : undefined}
                onHex={f.type === "color" ? setHex : undefined}
              />
            ))}
          </Disclosure>
        );
      })}

      <Disclosure
        title={t("profile.form.specsTitle")}
        meta={t("common.rows", { count: specs.length })}
        open={specs.length > 0}
        bodyClassName="space-y-3"
      >
        {specs.map((s, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-line bg-bg/40 p-3 sm:grid-cols-12">
            <Field className="sm:col-span-3" label={t("profile.form.specLabel")}>
              <input
                className="input"
                list="spec-presets"
                value={s.label}
                aria-label={t("profile.form.specLabelAria")}
                onChange={(e) => {
                  const preset = SPEC_PRESETS.find((p) => p.label === e.target.value);
                  setSpec(
                    i,
                    preset
                      ? { label: preset.label, key: preset.key, unit: s.unit || preset.unit }
                      : {
                          label: e.target.value,
                          key: s.key && !SPEC_PRESETS.some((p) => p.key === s.key) ? s.key : slug(e.target.value),
                        },
                  );
                }}
              />
            </Field>
            <Field className="sm:col-span-2" label={t("specs.col.value")}>
              <input className="input" value={s.value} onChange={(e) => setSpec(i, { value: e.target.value })} />
            </Field>
            <Field className="sm:col-span-2" label={t("profile.form.specUnit")}>
              <input className="input" value={s.unit} onChange={(e) => setSpec(i, { unit: e.target.value })} placeholder="MPa, °C…" />
            </Field>
            <Field className="sm:col-span-2" label={t("specs.col.method")}>
              <input
                className="input"
                value={s.testMethod}
                onChange={(e) => setSpec(i, { testMethod: e.target.value })}
                placeholder="ISO 527…"
              />
            </Field>
            <Field className="sm:col-span-2" label={t("specs.col.origin")}>
              <Select
                className="input"
                value={s.origin}
                onChange={(e) => setSpec(i, { origin: e.target.value })}
                placeholder={t("profile.form.originNone")}
                options={originOptions}
              />
            </Field>
            <div className="flex items-end sm:col-span-1">
              <button
                type="button"
                className="btn btn-ghost btn-sm w-full"
                onClick={() => setSpecs((x) => x.filter((_, j) => j !== i))}
                aria-label={t("profile.form.rowDeleteAria", { label: s.label || t("profile.form.row") })}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
        <datalist id="spec-presets">
          {SPEC_PRESETS.map((p) => (
            <option key={p.key} value={p.label} />
          ))}
        </datalist>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setSpecs((s) => [...s, { key: "", label: "", value: "", unit: "", testMethod: "", origin: "" }])}
        >
          {t("profile.form.addSpec")}
        </button>
      </Disclosure>

      <div className="sticky bottom-3 z-20 flex items-center justify-end gap-2 rounded-xl border border-line-strong bg-raised/95 px-4 py-3 shadow-2xl backdrop-blur">
        <Link href={id ? `/filaments/${id}` : "/catalog"} className="btn btn-ghost">
          {t("common.cancel")}
        </Link>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? t("common.saving") : id ? t("profile.form.saveChanges") : t("profile.form.create")}
        </button>
      </div>
    </form>
  );
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);

function FieldInput({
  f,
  value,
  origin,
  countries,
  hex,
  onHex,
  suggestions,
}: {
  f: FieldDef;
  value: string;
  origin: string;
  countries: Props["countries"];
  hex?: string;
  onHex?: (v: string) => void;
  suggestions?: string[];
}) {
  const t = useT();
  const originOptions = originOptionsFor(t);
  const label = t(fieldLabelKey(f.key));
  const name = `f.${f.key}`;
  // only a flagged field offers its list, and only when there is one: the markup of every other field is unchanged
  const listId = f.suggest && suggestions && suggestions.length > 0 ? `sug-${f.key}` : undefined;
  // the hex list and the EAN list are typed text with a live preview / warning under the input
  const [text, setText] = useState(value);
  const typedList = f.type === "hexlist" || f.type === "eans";
  const badEans = f.type === "eans" ? typedEanWarnings(text) : [];
  const wide = f.type === "textarea";
  const common = { id: name, name, defaultValue: value, required: f.required, "aria-describedby": f.hint ? `${name}-hint` : undefined };
  return (
    <div className={wide ? "sm:col-span-2 xl:col-span-3" : ""}>
      <div className="label">
        <label htmlFor={name}>
          {label}
          {f.unit && <span className="ml-1 font-normal text-faint">({f.unit})</span>}
          {f.required && (
            <span className="ml-0.5 text-accent" aria-hidden="true">
              *
            </span>
          )}
        </label>
        <Select
          name={`o.${f.key}`}
          defaultValue={origin}
          aria-label={t("profile.form.originAria", { label })}
          className={`max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] ${origin === "estimate" ? "border-dashed border-warn/60 text-warn" : "border-line text-faint"} hover:text-fg`}
          placeholder={t("profile.form.originPick")}
          options={originOptions}
        />
      </div>
      {f.type === "textarea" ? (
        <textarea {...common} className="input" rows={3} />
      ) : f.type === "select" ? (
        <Select
          {...common}
          className="input"
          placeholder={t("common.choose")}
          options={f.options!.map((o) => ({
            value: o,
            label: f.key === "materialFamily" ? familyLabel(t, o) : t(fieldOptionKey(f.key, o)),
          }))}
        />
      ) : f.type === "country" ? (
        <Select {...common} className="input" placeholder={t("common.choose")} options={countries} />
      ) : f.type === "tristate" ? (
        <Select
          {...common}
          className="input"
          placeholder={t("common.unknown")}
          options={[
            { value: "yes", label: t("common.yes") },
            { value: "no", label: t("common.no") },
          ]}
        />
      ) : f.type === "color" ? (
        <div className="flex gap-2">
          <input
            type="color"
            aria-label={t("profile.form.colorPicker")}
            value={/^#[0-9a-fA-F]{6}$/.test(hex ?? "") ? hex : "#888888"}
            onChange={(e) => onHex?.(e.target.value)}
            className="h-[38px] w-12 cursor-pointer rounded-lg border border-line-strong bg-bg p-1"
          />
          <input
            id={name}
            name={name}
            value={hex}
            onChange={(e) => onHex?.(e.target.value)}
            placeholder="#RRGGBB"
            pattern="#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})"
            className="input mono"
          />
        </div>
      ) : (
        <input
          {...common}
          className={typedList ? "input mono" : "input"}
          type={f.type === "url" ? "url" : "text"}
          list={listId}
          inputMode={f.type === "number" ? "decimal" : undefined}
          placeholder={f.type === "url" ? "https://…" : f.type === "hexlist" ? "#RRGGBB, #RRGGBB" : undefined}
          // the hex and EAN lists are watched while typing (swatch preview, check digit warning); the input stays uncontrolled
          onChange={typedList ? (e) => setText(e.target.value) : undefined}
        />
      )}
      {listId && (
        <datalist id={listId}>
          {suggestions?.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      )}
      {f.type === "hexlist" && <SwatchRow hexes={previewHexes(text)} label={t("profile.form.hexesAria")} />}
      {badEans.length > 0 && (
        <p className="mt-1 text-[11px] text-warn" role="status">
          {t("profile.form.eanWarn", { codes: badEans.join(", ") })}
        </p>
      )}
      {f.hint && (
        <p id={`${name}-hint`} className="mt-1 text-[11px] text-faint">
          {t(fieldHintKey(f.key))}
        </p>
      )}
    </div>
  );
}
