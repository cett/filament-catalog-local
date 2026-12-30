"use client";

// The Slots tab: a card per slot and the dialogs that load, swap and unload it. What a card or a dialog offers is a
// convenience; the server action checks again that the slot still holds what the page showed.

import Link from "next/link";
import { startTransition, useActionState, useId, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { addHolderAction, slotMoveAction, slotUndoAction, slotUsedUpAction } from "@/app/location-actions";
import { Dialog } from "@/components/dialog";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { Select } from "@/components/select";
import { useLocale, useT } from "@/i18n/client";
import type { TFn } from "@/i18n/core";
import { spoolStatusKey } from "@/lib/fields";
import { fmtDate, fmtG, safeHex } from "@/lib/format";
import { lastDryingLine } from "@/lib/last-drying";
import { matchesPlaceSearch, type SlotFormState } from "@/lib/location-rules";
import type { SlotCandidate, SlotCard, SlotGroup, SlotSpool, SlotsView } from "@/server/slot-view";

/** Below this share of the full weight the remaining amount is drawn as a warning. */
const LOW_SHARE = 0.2;

type Done = NonNullable<SlotFormState["done"]>;
type Action = (prev: SlotFormState, fd: FormData) => Promise<SlotFormState>;

interface Open {
  mode: "load" | "swap" | "out";
  slot: SlotCard;
  /** the spool that leaves the slot; null when loading */
  leaving: SlotCard["holders"][number] | null;
  trigger: HTMLButtonElement;
}

/** The colour of a spool as a small reel. Decoration only: the name carries the colour in words. */
function Reel({ hex, size }: { hex: string | null; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true" className="shrink-0">
      <circle cx="26" cy="26" r="24" fill={safeHex(hex) ?? "#2a3040"} stroke="rgba(255,255,255,.28)" strokeWidth="1.2" />
      <circle cx="26" cy="26" r="15" fill="none" stroke="rgba(128,128,128,.45)" />
      <circle cx="26" cy="26" r="7.5" className="fill-bg" stroke="rgba(255,255,255,.28)" strokeWidth="1.2" />
    </svg>
  );
}

function Remaining({ spool }: { spool: SlotSpool }) {
  const t = useT();
  const locale = useLocale();
  const { stockG, stockBasis, initialWeightG } = spool;
  const known = stockG !== null && stockBasis !== "unknown";
  const share = known && initialWeightG ? Math.min(1, stockG / initialWeightG) : null;
  let text = t("slots.remaining.unknown");
  if (known) {
    const of = initialWeightG === null ? "" : ` / ${fmtG(initialWeightG, locale)}`;
    text = `${stockBasis === "estimate" ? "≈ " : ""}${fmtG(stockG, locale)}${of}`;
    if (stockBasis === "estimate") text += ` (${t("ui.stock.estimate")})`;
    if (stockBasis === "nominal") text += ` (${t("ui.stock.nominal")})`;
  }
  return (
    <div>
      <div className="flex justify-between gap-2 text-xs text-muted">
        <span>{t("slots.remaining")}</span>
        <span className="mono text-right text-fg">{text}</span>
      </div>
      <span className="mt-1 block h-1.5 rounded-full bg-line">
        {share !== null && (
          <span
            className={`block h-1.5 rounded-full ${share < LOW_SHARE ? "bg-warn" : "bg-accent"}`}
            style={{ width: `${Math.round(share * 100)}%` }}
          />
        )}
      </span>
    </div>
  );
}

function SpoolFacts({ spool, home }: { spool: SlotSpool; home: string | null }) {
  const t = useT();
  const locale = useLocale();
  const dried = lastDryingLine(spool, (v) => fmtDate(v, locale));
  return (
    <>
      <div className="flex items-center gap-3">
        <Reel hex={spool.colorHex} size={52} />
        <div className="min-w-0">
          <p className="font-medium">
            {spool.name}
            {spool.isDemo && <span className="badge ml-2">{t("slots.demo")}</span>}
          </p>
          <p className="text-xs text-muted">
            <Link href={`/filaments/${spool.profileId}#keszlet`} className="mono link">
              {spool.code}
            </Link>{" "}
            · {spool.material} · {t(spoolStatusKey(spool.status))}
          </p>
        </div>
      </div>
      <Remaining spool={spool} />
      <p className="text-xs text-muted">
        {t("slots.lastDried")}: <span className="text-fg">{dried ?? t("slots.neverDried")}</span>
        <br />
        {t("slots.returnsTo")}: <span className="text-fg">{home ?? t("picker.none")}</span>
      </p>
    </>
  );
}

function Card({
  slot,
  places,
  pending,
  onOpen,
  onUsedUp,
}: {
  slot: SlotCard;
  places: SlotsView["places"];
  pending: boolean;
  onOpen: (mode: Open["mode"], leaving: Open["leaving"], trigger: HTMLButtonElement) => void;
  onUsedUp: (code: string) => void;
}) {
  const t = useT();
  const nameId = useId();
  const [holder, second] = slot.holders;
  const badge = second
    ? { text: t("slots.badge.crowded", { n: slot.holders.length }), tone: "border-danger/50 text-danger" }
    : holder
      ? { text: t("slots.badge.full"), tone: "border-ok/40 text-ok" }
      : slot.spent.length > 0
        ? { text: t("slots.badge.spent"), tone: "border-warn/50 text-warn" }
        : { text: t("slots.badge.free"), tone: "text-muted" };
  const pathOf = (id: number | null) => places.find((p) => p.id === id)?.path ?? null;

  return (
    <article className="card flex min-h-[270px] min-w-0 flex-col gap-3 !p-4 [overflow-wrap:anywhere]" aria-labelledby={nameId}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={nameId} className="min-w-0 font-semibold">
          {slot.name}
        </h3>
        <span className={`badge shrink-0 ${badge.tone}`}>{badge.text}</span>
      </div>

      {second ? (
        <div className="flex flex-1 flex-col gap-3">
          <p className="text-sm text-danger">{t("slots.crowded", { codes: slot.holders.map((s) => s.code).join(", ") })}</p>
          <ul className="space-y-1.5 text-sm">
            {slot.holders.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                <Reel hex={s.colorHex} size={18} />
                <span className="min-w-0">
                  <span className="mono">{s.code}</span> {s.name}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex flex-wrap gap-1.5">
            {slot.holders.map((s) => (
              <button key={s.id} type="button" className="btn flex-1" onClick={(e) => onOpen("out", s, e.currentTarget)}>
                {t("slots.action.outOne", { code: s.code })}
              </button>
            ))}
          </div>
        </div>
      ) : holder ? (
        <div className="flex flex-1 flex-col gap-2.5">
          <SpoolFacts spool={holder} home={pathOf(holder.homeId)} />
          <div className="mt-auto flex flex-wrap gap-1.5">
            <button type="button" className="btn flex-1" onClick={(e) => onOpen("swap", holder, e.currentTarget)}>
              {t("slots.action.swap")}
            </button>
            <button type="button" className="btn flex-1" onClick={(e) => onOpen("out", holder, e.currentTarget)}>
              {t("slots.action.out")}
            </button>
            <button type="button" className="btn flex-1" disabled={pending} onClick={() => onUsedUp(holder.code)}>
              {t("slots.action.usedUp")}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-line-strong p-4 text-center text-sm text-muted">
          <p>{slot.spent.length > 0 ? t("slots.spent", { codes: slot.spent.join(", ") }) : t("slots.free")}</p>
          <button type="button" className="btn btn-primary" onClick={(e) => onOpen("load", null, e.currentTarget)}>
            {t("slots.action.load")}
          </button>
        </div>
      )}
    </article>
  );
}

/** The spools that can go into the slot, searched by code, name, material and place. */
function Candidates({ list, picked, onPick }: { list: readonly SlotCandidate[]; picked: string; onPick: (code: string) => void }) {
  const t = useT();
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const shown = list.filter((c) => matchesPlaceSearch([c.code, c.name, c.material, c.where ?? ""].join(" "), query));
  // Enter in the search field would send the dialog with whatever was picked before
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.preventDefault();
  };
  return (
    <div className="space-y-2">
      <Field label={t("slots.dialog.which")}>
        <input
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t("slots.dialog.search")}
          autoComplete="off"
        />
      </Field>
      <fieldset className="max-h-60 min-w-0 overflow-y-auto rounded-lg border border-line-strong bg-bg/70 p-1">
        <legend className="sr-only">{t("slots.dialog.spools")}</legend>
        {shown.map((c) => (
          <label
            key={c.id}
            className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-raised ${picked === c.code ? "bg-accent/15" : ""}`}
          >
            <input type="radio" name="pick" checked={picked === c.code} onChange={() => onPick(c.code)} />
            <Reel hex={c.colorHex} size={18} />
            <span className="min-w-0 flex-1">
              <span className="mono">{c.code}</span> {c.name}
              <span className="block text-xs text-muted">{c.where ?? t("picker.none")}</span>
            </span>
            <span className="badge shrink-0">
              {t(spoolStatusKey(c.status))}
              {c.stockG !== null && ` · ${fmtG(c.stockG, locale)}`}
            </span>
          </label>
        ))}
        {shown.length === 0 && <p className="px-2 py-1.5 text-sm text-muted">{t("slots.dialog.noSpool")}</p>}
      </fieldset>
    </div>
  );
}

function SlotDialog({
  open,
  view,
  today,
  onClose,
  onDone,
}: {
  open: Open;
  view: SlotsView;
  today: string;
  onClose: () => void;
  onDone: (done: Done) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const titleId = useId();
  const { mode, slot, leaving } = open;
  const places = view.places.map((p) => ({ value: String(p.id), label: p.path }));
  const nowhere = { value: "", label: t("picker.none") };

  const [code, setCode] = useState("");
  // empty ("no place") until chosen: a preselected place would be written as the spool's home by clicking through
  const [home, setHome] = useState("");
  const [opened, setOpened] = useState(true);
  // a spool that came out of a bag goes back into that bag (the box is on and the choice is that bag); any other spool starts with
  // the box off, and when it is ticked the empty bag comes first, a new bag if there is none. The "back to" list has no bags: the
  // place a bag's spool goes to is the bag's parent, and a bag that takes the spool shows the place as the bag's own.
  const bagFrom = leaving?.homeInBag ? leaving.homeId : null;
  const [bagOn, setBagOn] = useState(bagFrom !== null);
  const [bagMode, setBagMode] = useState<"same" | "empty" | "new">(bagFrom !== null ? "same" : view.emptyBags.length > 0 ? "empty" : "new");
  const [emptyBag, setEmptyBag] = useState(String(view.emptyBags[0]?.id ?? ""));
  const [outTo, setOutTo] = useState(String((leaving?.homeInBag ? view.bagParents.get(leaving.homeId ?? -1) : leaving?.homeId) ?? ""));
  const outPlaces = view.places.filter((p) => p.kind !== "vacbag").map((p) => ({ value: String(p.id), label: p.path }));
  const newBagName = view.bagNames.get(outTo === "" ? null : Number(outTo)) ?? "";
  const bagPath =
    bagMode === "same" ? view.places.find((p) => p.id === bagFrom)?.path : view.emptyBags.find((b) => String(b.id) === emptyBag)?.path;
  // the foot line names where the spool goes: the chosen bag when a bag takes it, else the place of the "back to" list
  const goesTo = bagOn && bagMode !== "new" && bagPath !== undefined ? bagPath : view.places.find((p) => String(p.id) === outTo)?.path;
  const [grams, setGrams] = useState("");
  const picked = view.candidates.find((c) => c.code === code);

  const [state, submit, pending] = useActionState(
    async (prev: SlotFormState, fd: FormData) => {
      const next = await slotMoveAction(prev, fd);
      if (next.done) onDone(next.done);
      return next;
    },
    { errors: [] },
  );
  // sent by hand: a form `action` would reset the fields after a refusal
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => submit(fd));
  };

  return (
    <Dialog
      onClose={onClose}
      labelledBy={titleId}
      className="card w-full min-w-0 max-w-xl !bg-raised text-left shadow-2xl [overflow-wrap:anywhere]"
    >
      <form onSubmit={onSubmit} className="space-y-3.5">
        <h2 id={titleId} className="text-lg font-semibold">
          {t(`slots.dialog.${mode}`, { slot: slot.name })}
        </h2>
        <FormErrors errors={state.errors} />
        <input type="hidden" name="slotId" value={slot.id} />

        {mode !== "out" && (
          <>
            <Candidates list={view.candidates} picked={code} onPick={setCode} />
            <input type="hidden" name="inCode" value={picked?.code ?? ""} />
            {picked?.status === "sealed" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="opened" checked={opened} onChange={(e) => setOpened(e.target.checked)} />
                {t("slots.dialog.opened", { date: fmtDate(today, locale) })}
              </label>
            )}
            {picked && !picked.placed && (
              <Field label={t("slots.dialog.home")} className="block">
                <Select name="home" value={home} onChange={(e) => setHome(e.target.value)} options={[...places, nowhere]} />
              </Field>
            )}
          </>
        )}

        {leaving && (
          <div className="space-y-2.5 border-t border-line-strong pt-3">
            <p className="text-sm">
              {t("slots.dialog.leaves")}: <span className="mono">{leaving.code}</span> {leaving.name}
            </p>
            <input type="hidden" name="outCode" value={leaving.code} />
            <Field label={t("slots.dialog.backTo")} className="block">
              {/* with a bag as the target the place is the bag's own: the list is not sent then */}
              <Select
                name="outTo"
                value={outTo}
                onChange={(e) => setOutTo(e.target.value)}
                disabled={bagOn && bagMode !== "new"}
                options={[nowhere, ...outPlaces]}
              />
              {bagOn && bagMode !== "new" && <p className="text-xs text-faint">{t("slots.dialog.bagPlaceIsBag")}</p>}
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="outBag"
                checked={bagOn}
                onChange={(e) => {
                  setBagOn(e.target.checked);
                  if (bagFrom === null) setBagMode(view.emptyBags.length > 0 ? "empty" : "new");
                }}
              />
              {t("slots.dialog.toBag")}
            </label>
            {bagOn && (
              <fieldset className="space-y-2 border-l-2 border-line-strong pl-4 text-sm">
                {bagFrom !== null && (
                  <label className="flex items-center gap-2">
                    <input type="radio" name="outBagMode" value="same" checked={bagMode === "same"} onChange={() => setBagMode("same")} />
                    {t("slots.dialog.bagSame", { name: view.places.find((p) => p.id === bagFrom)?.path ?? "" })}
                  </label>
                )}
                <label className="flex flex-wrap items-center gap-2">
                  <input
                    type="radio"
                    name="outBagMode"
                    value="empty"
                    checked={bagMode === "empty"}
                    disabled={view.emptyBags.length === 0}
                    onChange={() => setBagMode("empty")}
                  />
                  {t("slots.dialog.bagEmpty")}
                  {bagMode === "empty" && view.emptyBags.length > 0 && (
                    <Select
                      name="outBagId"
                      value={emptyBag}
                      onChange={(e) => setEmptyBag(e.target.value)}
                      options={view.emptyBags.map((b) => ({ value: String(b.id), label: b.path }))}
                    />
                  )}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="outBagMode" value="new" checked={bagMode === "new"} onChange={() => setBagMode("new")} />
                  {t("slots.dialog.bagNew", { name: newBagName })}
                </label>
                {bagMode === "same" && bagFrom !== null && <input type="hidden" name="outBagId" value={bagFrom} />}
                {bagMode !== "new" && bagPath && <p className="text-muted">{t("slots.dialog.bagGoesTo", { path: bagPath })}</p>}
              </fieldset>
            )}
            <Field label={t("slots.dialog.grams")} className="block max-w-60">
              <input
                name="grams"
                className="input"
                inputMode="decimal"
                value={grams}
                onChange={(e) => setGrams(e.target.value)}
                autoComplete="off"
              />
            </Field>
            <p className="text-sm text-muted">
              {t("slots.dialog.goesTo")}: <span className="text-fg">{goesTo ?? t("picker.none")}</span>
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending || (mode !== "out" && !picked)}>
            {t(`slots.submit.${mode}`)}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A unit is named by itself; two printers' external holders are told apart by the printer. */
function groupLabel(t: TFn, group: SlotGroup): string {
  if (group.type === "unit") return group.name;
  const name = t(`slots.group.${group.type}`);
  return group.printerName === null ? name : `${name}: ${group.printerName}`;
}

function GroupHead({ group }: { group: SlotGroup }) {
  const t = useT();
  const name = group.type === "unit" ? group.name : t(`slots.group.${group.type}`);
  const badge =
    group.type === "external"
      ? group.printerName
      : group.type === "unit"
        ? [group.printerName ?? t(`location.kind.${group.kind!}`), t("slots.group.count", { count: group.slots.length })].join(" · ")
        : null;
  return (
    <div className="flex flex-wrap items-center gap-2.5 [overflow-wrap:anywhere]">
      <h2 className="text-lg font-semibold">{name}</h2>
      {badge && <span className="badge">{badge}</span>}
      {group.path && <span className="text-sm text-muted">{group.path}</span>}
      {group.dryer && (
        <>
          <span className="badge min-w-0 whitespace-normal [overflow-wrap:anywhere]">
            {group.dryer.name ?? t("equipment.dryer.unnamed")}
          </span>
          <Link href={`/equipment?place=${group.dryer.placeId}#dry-from`} className="link ml-auto text-sm">
            {/* an inherited dryer: the drying takes everything below the bound place, so that place is named, not the unit */}
            {t("slots.dry", { unit: group.dryer.inheritedFrom ?? name })}
          </Link>
        </>
      )}
    </div>
  );
}

export function SlotsBoard({ view, today }: { view: SlotsView; today: string }) {
  const t = useT();
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const status = useRef<HTMLDivElement>(null);

  const report = (next: Done) => {
    setDone(next);
    setErrors([]);
  };
  const close = () => {
    open?.trigger.focus();
    setOpen(null);
  };
  // the card changes with the operation, so its button may be gone: the focus goes to what happened
  const finished = (next: Done) => {
    setOpen(null);
    report(next);
    requestAnimationFrame(() => status.current?.focus());
  };
  /** An operation without a dialog. */
  const send = (action: Action, fields: Record<string, string>, then: (next: Done) => void) => {
    const fd = new FormData();
    for (const [key, value] of Object.entries(fields)) fd.set(key, value);
    start(async () => {
      const next = await action({ errors: [] }, fd);
      if (next.done) then(next.done);
      else {
        setDone(null);
        setErrors(next.errors);
      }
    });
  };

  return (
    <div className="space-y-6">
      {done && (
        <div
          ref={status}
          role="status"
          tabIndex={-1}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-ok/35 bg-ok/10 px-4 py-2.5 text-sm text-ok [overflow-wrap:anywhere]"
        >
          <span className="min-w-0 flex-1 basis-72">{done.message}</span>
          {done.token && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending}
              onClick={() => send(slotUndoAction, { token: done.token! }, report)}
            >
              {t("slots.undo")}
            </button>
          )}
        </div>
      )}
      <FormErrors errors={errors} />

      {view.groups.map((group) => (
        <section key={group.key} className="space-y-3" aria-label={groupLabel(t, group)}>
          <GroupHead group={group} />
          <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr))]">
            {group.slots.map((found) => {
              // no printer or unit tells these apart, so two "A1" are named by their path, on the card and in its dialogs
              const slot = group.type === "loose" ? { ...found, name: found.path } : found;
              return (
                <Card
                  key={slot.id}
                  slot={slot}
                  places={view.places}
                  pending={pending}
                  onOpen={(mode, leaving, trigger) => setOpen({ mode, slot, leaving, trigger })}
                  onUsedUp={(code) => send(slotUsedUpAction, { slotId: String(slot.id), code }, finished)}
                />
              );
            })}
            {group.printerId !== null && (
              <button
                type="button"
                className="flex min-h-[270px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line-strong p-4 text-muted hover:bg-raised"
                disabled={pending}
                onClick={() =>
                  send(addHolderAction, { printerId: String(group.printerId) }, () => {
                    setDone(null);
                    setErrors([]);
                  })
                }
              >
                <span aria-hidden="true" className="text-2xl leading-none text-accent-soft">
                  +
                </span>
                <span className="font-medium text-fg">{t("slots.addHolder")}</span>
                <span className="text-center text-xs">{t("slots.addHolder.hint")}</span>
              </button>
            )}
          </div>
        </section>
      ))}

      <p className="text-sm text-muted">{t("slots.footer")}</p>

      {/* in the body: inside a card (which has a backdrop filter) a fixed dialog would be placed against the card */}
      {open && createPortal(<SlotDialog open={open} view={view} today={today} onClose={close} onDone={finished} />, document.body)}
    </div>
  );
}
