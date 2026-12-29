"use client";

// The place picker of the spool form and the purchase form: every place with its full path, a search in the paths, "no place",
// and a new place made on the spot. It sends ONE of two fields with the surrounding form: `locationId` for a place of the tree,
// `location` for a text (the text a spool already has and that names no place, or "" for no place).

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { createLocationAction } from "@/app/location-actions";
import { Field } from "@/components/field";
import { FormErrors } from "@/components/form-errors";
import { KindIcon } from "@/components/locations/kind-icon";
import { Select } from "@/components/select";
import { useT } from "@/i18n/client";
import { cleanLocationName, joinLocationPath, LOCATION_KINDS, type LocationKind } from "@/lib/location-path";
import { LOCATION_LIMITS, matchesPlaceSearch, nameProblem, namesTo, type PickerPlace, type PlaceChoice } from "@/lib/location-rules";

/** A path with the levels above the place faded. */
function PathText({ path }: { path: string }) {
  const names = path.split(" / ");
  const last = names.pop();
  return (
    <>
      {names.length > 0 && <span className="text-muted">{names.join(" / ")} / </span>}
      <span className="font-medium">{last}</span>
    </>
  );
}

const Unlinked = () => {
  const t = useT();
  return <span className="badge ml-2 whitespace-nowrap">{t("picker.unlinked")}</span>;
};

interface Option {
  key: string;
  choice: PlaceChoice;
  /** null: the stored text that names no place */
  place: PickerPlace | null;
  text: string;
}

/** The fields of a new place, made by its own action call: nothing here is sent or cleared with the surrounding form. */
function NewPlace({
  places,
  initialName,
  initialParent,
  onCreated,
  onCancel,
}: {
  places: readonly PickerPlace[];
  initialName: string;
  initialParent: number | null;
  onCreated: (place: PickerPlace) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(initialName);
  const [kind, setKind] = useState<LocationKind>("shelf");
  const [parent, setParent] = useState(String(initialParent ?? ""));
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const parentId = parent === "" ? null : Number(parent);
  const problem = nameProblem(places, parentId, name, null);
  const blocked = pending || cleanLocationName(name) === "" || problem !== null;

  const create = () => {
    if (blocked) return;
    const fd = new FormData();
    fd.set("name", name);
    fd.set("kind", kind);
    fd.set("parentId", parent);
    start(async () => {
      const result = await createLocationAction({ errors: [] }, fd);
      if (result.done?.id == null) {
        setErrors(result.errors);
        return;
      }
      const made = cleanLocationName(name);
      const path = joinLocationPath([...namesTo(places, parentId), made]);
      onCreated({ id: result.done.id, parentId, name: made, kind, path, spoolsDirect: 0, spoolsTotal: 0 });
    });
  };
  // Enter in a field would send the SURROUNDING form: here it makes the place
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    create();
  };
  const problemText =
    problem === null
      ? null
      : problem.kind === "slash"
        ? t("locations.name.slash")
        : problem.kind === "long"
          ? t("locations.name.long", { max: LOCATION_LIMITS.name })
          : problem.kind === "taken"
            ? t("locations.name.taken")
            : problem.kind === "path"
              ? t("locations.name.path", { length: problem.length, max: LOCATION_LIMITS.path })
              : null;

  return (
    <div className="space-y-2.5 rounded-lg border border-dashed border-line-strong p-3" onKeyDown={onKeyDown}>
      <FormErrors errors={errors} />
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Field label={t("picker.new.name")}>
          <input
            className="input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors([]);
            }}
            placeholder={t("locations.form.namePlaceholder")}
            autoComplete="off"
            aria-invalid={problem !== null}
            autoFocus
          />
        </Field>
        <Field label={t("picker.new.kind")}>
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as LocationKind)}
            options={LOCATION_KINDS.map((k) => ({ value: k, label: t(`location.kind.${k}`) }))}
          />
        </Field>
        <Field className="min-w-0 sm:col-span-2" label={t("picker.new.parent")}>
          <Select
            value={parent}
            onChange={(e) => setParent(e.target.value)}
            options={[
              { value: "", label: t("locations.move.root") },
              // nothing goes into a slot
              ...places.filter((p) => p.kind !== "slot").map((p) => ({ value: String(p.id), label: p.path })),
            ]}
          />
        </Field>
      </div>
      {problemText && (
        <p role="alert" className="text-sm text-danger">
          {problemText}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={blocked} onClick={create}>
          {t("picker.new.submit")}
        </button>
      </div>
    </div>
  );
}

export function PlacePicker({
  places,
  value,
  onChange,
  label,
  stored,
  own,
  badge,
  hint,
  className = "",
}: {
  places: readonly PickerPlace[];
  value: PlaceChoice;
  onChange: (value: PlaceChoice) => void;
  label: string;
  /** the text the form started with when it names no place: it stays on offer, so a pick can be taken back */
  stored?: string;
  /** the place the spool is in already: its own slot is not "taken" for it */
  own?: number;
  badge?: ReactNode;
  hint?: string;
  className?: string;
}) {
  const t = useT();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  // places made here that the page has not handed down yet
  const [made, setMade] = useState<PickerPlace[]>([]);
  const all = [...places, ...made.filter((m) => !places.some((p) => p.id === m.id))];

  const selected = "locationId" in value ? (all.find((p) => p.id === value.locationId) ?? null) : null;
  const text = "text" in value ? value.text : "";

  const optionsFor = (q: string): Option[] => [
    ...(stored && matchesPlaceSearch(stored, q) ? [{ key: "stored", choice: { text: stored }, place: null, text: stored }] : []),
    ...all
      .filter((p) => matchesPlaceSearch(p.path, q))
      .map((p) => ({ key: String(p.id), choice: { locationId: p.id }, place: p, text: p.path })),
  ];
  const options = open ? optionsFor(query) : [];
  // a slot holds one spool: a taken one is shown with the code of that spool and cannot be picked
  const takenBy = (o: Option) => (o.place && o.place.id !== own ? o.place.holder : undefined);
  const isChosen = (o: Option) => (o.place ? selected?.id === o.place.id : "text" in value && value.text === o.text);
  const optionId = (o: Option) => `${id}-option-${o.key}`;
  const activeOption = options[Math.min(active, options.length - 1)];

  const close = (focus: boolean) => {
    setOpen(false);
    setAdding(false);
    if (focus) trigger.current?.focus();
  };
  const show = () => {
    setQuery("");
    setActive(Math.max(0, optionsFor("").findIndex(isChosen)));
    setOpen(true);
  };
  const pick = (choice: PlaceChoice) => {
    onChange(choice);
    close(true);
  };

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
      setAdding(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const activeId = activeOption ? optionId(activeOption) : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      // never the surrounding form's submit
      e.preventDefault();
      if (activeOption && !takenBy(activeOption)) pick(activeOption.choice);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(0, Math.min(options.length - 1, Math.min(active, options.length - 1) + (e.key === "ArrowDown" ? 1 : -1))));
    }
  };

  return (
    // `min-w-0` and `anywhere`: a name that is one long word must not widen the form past the screen
    <div
      ref={root}
      className={`min-w-0 [overflow-wrap:anywhere] ${className}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        if (adding) {
          setAdding(false);
          search.current?.focus();
        } else close(true);
      }}
      onBlur={(e) => {
        // the keyboard left the picker; a click that focuses nothing is the pointer listener's
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close(false);
      }}
    >
      {"locationId" in value ? (
        <input key="id" type="hidden" name="locationId" value={value.locationId} />
      ) : (
        <input key="text" type="hidden" name="location" value={value.text} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="label" id={`${id}-label`}>
          {label}
        </span>
        {badge}
      </div>
      <button
        ref={trigger}
        type="button"
        className="input flex min-h-[2.4rem] items-center gap-2 text-left"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || open) return;
          e.preventDefault();
          show();
        }}
      >
        <KindIcon kind={selected?.kind ?? "none"} />
        <span className="min-w-0 flex-1" id={`${id}-value`}>
          {selected ? (
            <PathText path={selected.path} />
          ) : text ? (
            <>
              {text}
              <Unlinked />
            </>
          ) : (
            <span className="text-muted">{t("picker.none")}</span>
          )}
        </span>
        <span aria-hidden="true" className="text-muted">
          ▾
        </span>
      </button>

      {open && (
        <div id={`${id}-panel`} className="mt-1.5 space-y-2 rounded-xl border border-line-strong bg-raised p-2.5 shadow-2xl">
          <Field label={<span className="sr-only">{t("picker.searchLabel")}</span>}>
            <input
              ref={search}
              className="input"
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-activedescendant={activeId}
              placeholder={t("picker.search")}
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKey}
            />
          </Field>
          <ul id={`${id}-list`} role="listbox" aria-label={t("picker.list")} tabIndex={-1} className="max-h-72 overflow-y-auto">
            {options.map((o) => (
              <li
                key={o.key}
                id={optionId(o)}
                role="option"
                aria-selected={isChosen(o)}
                aria-disabled={takenBy(o) ? true : undefined}
                className={`flex min-h-9 items-center gap-2 rounded-md px-2 py-1.5 text-sm ${takenBy(o) ? "cursor-not-allowed text-faint" : "cursor-pointer hover:bg-bg/70"} ${
                  o === activeOption ? "bg-bg/70 ring-1 ring-inset ring-accent" : ""
                } ${isChosen(o) ? "text-accent" : ""}`}
                // the focus stays in the search field
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!takenBy(o)) pick(o.choice);
                }}
              >
                <KindIcon kind={o.place?.kind ?? "none"} />
                <span className="min-w-0 flex-1">
                  {o.place ? (
                    <PathText path={o.text} />
                  ) : (
                    <>
                      {o.text}
                      <Unlinked />
                    </>
                  )}
                </span>
                {o.place && (
                  <span className="whitespace-nowrap text-xs text-muted">
                    {takenBy(o)
                      ? t("picker.taken", { code: takenBy(o)! })
                      : o.place.spoolsTotal === 0
                        ? t("locations.tree.empty")
                        : t("picker.count", { count: o.place.spoolsDirect })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {options.length === 0 && <p className="px-2 py-1 text-sm text-muted">{t("picker.noHit")}</p>}
          <div className="flex flex-wrap items-center gap-2 border-t border-line-strong pt-2">
            <button type="button" className="btn btn-ghost btn-sm" aria-expanded={adding} onClick={() => setAdding(true)}>
              {t("picker.new.open")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => pick({ text: "" })}>
              {t("picker.clear")}
            </button>
          </div>
          {adding && (
            <NewPlace
              places={all}
              initialName={query.trim()}
              initialParent={selected && selected.kind !== "slot" ? selected.id : null}
              onCancel={() => {
                setAdding(false);
                search.current?.focus();
              }}
              onCreated={(place) => {
                setMade((m) => [...m, place]);
                pick({ locationId: place.id });
              }}
            />
          )}
        </div>
      )}
      {hint && <p className="mt-1 text-xs leading-relaxed text-faint">{hint}</p>}
    </div>
  );
}

/**
 * The picker of the spool form: it holds its own choice and starts over when the form is reset, the way the other fields of
 * that form do after it was sent. The server form keys it on the stored place, so a saved change shows at once.
 */
export function SpoolPlaceField({
  places,
  locationId,
  location,
  label,
  hint,
  className,
}: {
  places: readonly PickerPlace[];
  locationId: number | null;
  location: string | null;
  label: string;
  hint?: string;
  className?: string;
}) {
  const initial: PlaceChoice = locationId !== null ? { locationId } : { text: location ?? "" };
  const [value, setValue] = useState<PlaceChoice>(initial);
  const box = useRef<HTMLDivElement>(null);
  const first = useRef(initial);
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const reset = () => setValue(first.current);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, []);
  return (
    <div ref={box} className={className}>
      <PlacePicker
        places={places}
        value={value}
        onChange={setValue}
        label={label}
        stored={locationId === null ? (location ?? undefined) : undefined}
        own={locationId ?? undefined}
        hint={hint}
      />
    </div>
  );
}
