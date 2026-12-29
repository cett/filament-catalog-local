"use client";

// The drying started from a place bound to a dryer: its spools ticked, others added by hand, a temperature and a time offered
// from the profiles of the ticked ones. What it warns about ahead is a convenience: the server action checks again.

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { dryAtPlaceAction } from "@/app/equipment-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { SavedNote } from "@/components/saved-note";
import { useT } from "@/i18n/client";
import { suggestDrying } from "@/lib/dry-suggestion";
import type { DryFormState } from "@/lib/form-state";
import { matchesPlaceSearch } from "@/lib/location-rules";
import type { DryFromView, DrySpool } from "@/server/dryer-view";

const INITIAL: DryFormState = { errors: [] };
/** The most spools one drying takes (the domain's DRY_BATCH_MAX). */
const MAX_SPOOLS = 50;

const numberOf = (text: string): number => (text.trim() === "" ? NaN : Number(text.trim().replace(",", ".")));

/** What one drying is made of: the ticked codes and the four values. Two equal ones would record the same drying twice. */
const signatureOf = (codes: readonly unknown[], ...values: unknown[]): string => JSON.stringify([codes, ...values]);

const Dot = ({ hex }: { hex: string | null }) => (
  <span
    aria-hidden="true"
    className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/30 bg-raised"
    style={hex ? { background: hex } : undefined}
  />
);

/** Code and name, and under them where the spool stands. */
function SpoolText({ spool }: { spool: DrySpool }) {
  const t = useT();
  return (
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="mono">{spool.code}</span> {spool.name}
      <br />
      <span className="text-xs text-muted">{spool.where || t("picker.none")}</span>
    </span>
  );
}

function DryForm({ view, today }: { view: DryFromView & { selected: NonNullable<DryFromView["selected"]> }; today: string }) {
  const t = useT();
  const { id, maxC, capacity, inside } = view.selected;
  // the last drying that was recorded: the same one cannot be sent again by another click
  const [recorded, setRecorded] = useState<string | null>(null);
  const [state, submit, pending] = useActionState(async (prev: typeof INITIAL, fd: FormData) => {
    const next = await dryAtPlaceAction(prev, fd);
    if (next.done) setRecorded(signatureOf(fd.getAll("code"), ...["dryTempC", "dryHours", "at", "note"].map((k) => fd.get(k))));
    return next;
  }, INITIAL);
  const [ticked, setTicked] = useState(() => new Set(inside));
  const [added, setAdded] = useState<string[]>([]);
  // null: the value offered for the ticked spools
  const [temp, setTemp] = useState<string | null>(null);
  const [hours, setHours] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");

  const listed = new Set([...inside, ...added]);
  const rows = view.spools.filter((s) => listed.has(s.code));
  const chosen = rows.filter((s) => ticked.has(s.code));
  const offered = suggestDrying(chosen, maxC);
  const tempText = temp ?? String(offered.tempC ?? "");
  const hoursText = hours ?? String(offered.hours ?? "");
  const others = view.spools.filter((s) => !listed.has(s.code));
  const found = others.filter((s) => matchesPlaceSearch(`${s.code} ${s.name} ${s.material}`, query));

  const tooHot = maxC !== null && numberOf(tempText) > maxC;
  const badDate = date === "" || date > today;
  const tooMany = chosen.length > MAX_SPOOLS;
  const errors = [
    ...(tooHot ? [t("dryFrom.tooHot", { max: maxC! })] : []),
    ...(badDate ? [t("location.error.dryFuture")] : []),
    ...(tooMany ? [t("location.error.dryCount", { count: chosen.length, max: MAX_SPOOLS })] : []),
  ];
  const warnings = [
    ...(!badDate && date < today ? [t("dryFrom.past", { date })] : []),
    ...(capacity !== null && chosen.length > capacity ? [t("dryFrom.capacity", { count: chosen.length, capacity })] : []),
    ...(offered.mixed ? [t("dryFrom.mixed")] : []),
    ...(offered.capped ? [t("dryFrom.capped", { max: maxC! })] : []),
    ...(offered.noTemp > 0 ? [t("dryFrom.noTemp", { count: offered.noTemp })] : []),
  ];
  const current = signatureOf(
    chosen.map((s) => s.code),
    tempText,
    hoursText,
    date,
    note,
  );
  const blocked =
    pending || current === recorded || chosen.length === 0 || errors.length > 0 || !(numberOf(tempText) > 0) || !(numberOf(hoursText) > 0);

  const toggle = (code: string) => {
    const next = new Set(ticked);
    if (!next.delete(code)) next.add(code);
    setTicked(next);
  };
  const add = (code: string) => {
    setAdded([...added, code]);
    setTicked(new Set(ticked).add(code));
    setQuery("");
  };
  // sent by hand: a form `action` would reset the fields, and a refused drying would have to be put together again
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => submit(fd));
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4" aria-busy={pending}>
      <input type="hidden" name="placeId" value={id} />
      <p className="text-xs text-muted">
        {inside.length > 0 ? t("dryFrom.preselected", { count: inside.length }) : t("dryFrom.nothingThere")}
      </p>
      <ul>
        {rows.map((s) => (
          <li key={s.code}>
            <label
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${ticked.has(s.code) ? "bg-accent/10" : ""}`}
            >
              <input type="checkbox" name="code" value={s.code} checked={ticked.has(s.code)} onChange={() => toggle(s.code)} />
              <Dot hex={s.colorHex} />
              <SpoolText spool={s} />
              <span className="badge shrink-0">
                {[s.material, s.tempC === null ? null : `${s.tempC} °C`, s.hours === null ? null : `${s.hours} h`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </label>
          </li>
        ))}
      </ul>

      <div className="space-y-1.5">
        <Field label={t("dryFrom.add")}>
          <input
            type="search"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter searches, it does not record a drying
              if (e.key === "Enter") e.preventDefault();
            }}
            placeholder={t("dryFrom.search")}
            autoComplete="off"
          />
        </Field>
        <ul className="max-h-40 overflow-y-auto rounded-lg border border-line-strong bg-bg/70 p-1">
          {found.map((s) => (
            <li key={s.code}>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-raised"
                aria-label={t("dryFrom.addOne", { code: s.code })}
                onClick={() => add(s.code)}
              >
                <Dot hex={s.colorHex} />
                <SpoolText spool={s} />
                <span className="badge shrink-0">{s.material}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-2.5 py-2 text-sm text-muted">{others.length === 0 ? t("dryFrom.allListed") : t("dryFrom.noMatch")}</li>
          )}
        </ul>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <Field label={`${t("dryFrom.temp")} (°C)`} className="min-w-24 flex-1">
          <input name="dryTempC" className="input" inputMode="decimal" value={tempText} onChange={(e) => setTemp(e.target.value)} />
        </Field>
        <Field label={t("dryFrom.hours")} className="min-w-24 flex-1">
          <input name="dryHours" className="input" inputMode="decimal" value={hoursText} onChange={(e) => setHours(e.target.value)} />
        </Field>
        <Field label={t("dryFrom.date")} className="min-w-36 flex-1">
          <input type="date" name="at" className="input" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={temp === null && hours === null}
          onClick={() => {
            setTemp(null);
            setHours(null);
          }}
        >
          {t("dryFrom.reset")}
        </button>
      </div>
      <Field label={t("dryFrom.note")}>
        <input name="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
      </Field>
      {maxC !== null && <p className="text-xs text-muted">{t("dryFrom.max", { max: maxC })}</p>}

      <FormErrors errors={errors} />
      {warnings.map((w) => (
        <p key={w} role="status" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {w}
        </p>
      ))}
      <FormErrors errors={state.errors} />
      {state.done && <SavedNote>{state.done}</SavedNote>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={blocked}>
          {t("dryFrom.save", { count: chosen.length })}
        </button>
        <span className="min-w-0 flex-1 basis-60 text-xs text-faint">{t("dryFrom.footer")}</span>
      </div>
    </form>
  );
}

export function DryFromPlace({ view, today }: { view: DryFromView; today: string }) {
  const t = useT();
  const { selected } = view;
  if (!selected) return null;
  return (
    <section id="dry-from" className="card space-y-4 xl:col-span-2" aria-labelledby="dry-from-title">
      <h2 id="dry-from-title" className="text-lg font-semibold">
        {t("dryFrom.title")}
      </h2>
      <nav aria-label={t("dryFrom.places")} className="flex flex-wrap gap-1.5">
        {view.places.map((p) => (
          <Link
            key={p.id}
            href={`/equipment?place=${p.id}`}
            scroll={false}
            aria-current={p.id === selected.id ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-xs font-medium [overflow-wrap:anywhere] ${
              p.id === selected.id ? "border-accent bg-accent/15 text-accent-soft" : "border-line-strong bg-raised text-muted hover:text-fg"
            }`}
          >
            {p.path} ({p.dryerName ?? t("equipment.dryer.unnamed")})
          </Link>
        ))}
      </nav>
      {/* another place starts afresh: its own spools ticked, nothing typed */}
      <DryForm key={selected.id} view={{ ...view, selected }} today={today} />
    </section>
  );
}
