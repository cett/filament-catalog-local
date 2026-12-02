import type { Dispatch, SetStateAction } from "react";
import { Field } from "@/components/field";
import { Select } from "@/components/select";
import { DEFAULTS, SORT_KEYS, type Filters, type SortKey } from "@/components/tuttirial/filtering";
import { TUTTIRIAL } from "@/data/tuttirial";
import type { LocalizedTuttirial } from "@/data/tuttirial-i18n";
import { useT } from "@/i18n/client";
import { FIT_ORDER } from "@/lib/fit";

/** The search box, the sort and view switches, the filters, the tag chips and the count of the tutorial view. */
export function FilterPanel({
  f,
  set,
  setF,
  initialQ,
  L,
  tags,
  subs,
  hasFit,
  active,
  shown,
}: {
  f: Filters;
  set: (patch: Partial<Filters>) => void;
  setF: Dispatch<SetStateAction<Filters>>;
  initialQ: string;
  L: LocalizedTuttirial;
  tags: string[];
  subs: string[];
  hasFit: boolean;
  active: number;
  shown: number;
}) {
  const t = useT();
  return (
    <section className="card !p-4" aria-label={t("tut.filters.aria")}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="min-w-60 flex-1">
          <span className="sr-only">{t("tut.search.label")}</span>
          <input
            type="search"
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            autoFocus={!!initialQ}
            placeholder={t("tut.search.placeholder")}
            className="input"
          />
        </label>
        <Select
          value={f.sort}
          onChange={(e) => set({ sort: e.target.value as SortKey })}
          className="input !w-auto"
          aria-label={t("tut.sort.aria")}
          options={SORT_KEYS.map((k) => ({ value: k, label: t(`tut.sort.${k}`) }))}
        />
        <div className="flex rounded-lg border border-line-strong p-0.5" role="group" aria-label={t("catalog.view.aria")}>
          {(["cards", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => set({ view: v })}
              aria-pressed={f.view === v}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${f.view === v ? "bg-accent text-[#1a0f05]" : "text-muted hover:text-fg"}`}
            >
              {v === "cards" ? t("catalog.view.cards") : t("catalog.view.table")}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("tut.group.aria")}>
        <button
          type="button"
          onClick={() => set({ group: "", sub: "" })}
          aria-pressed={!f.group}
          className={`chip ${!f.group ? "chip-on" : ""}`}
        >
          {t("tut.group.all")}
        </button>
        {L.groups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => set({ group: f.group === g.id ? "" : g.id, sub: "" })}
            aria-pressed={f.group === g.id}
            className={`chip ${f.group === g.id ? "chip-on" : ""}`}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: g.color }} />
            {g.label} <span className="text-faint">({TUTTIRIAL.filter((e) => e.group === g.id).length})</span>
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("tut.sub.aria")}>
        {subs.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => set({ sub: f.sub === s ? "" : s })}
            aria-pressed={f.sub === s}
            className={`chip !py-0.5 !text-[11px] ${f.sub === s ? "chip-on" : ""}`}
          >
            {L.sub(s)}
          </button>
        ))}
      </div>

      <div className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label={t("tut.filter.fit")}>
          <Select
            value={f.fit}
            onChange={(e) => set({ fit: e.target.value as Filters["fit"] })}
            className="input"
            disabled={!hasFit}
            placeholder={t("common.all")}
            options={[
              { value: "printable", label: t("tut.filter.printable") },
              ...FIT_ORDER.map((k) => ({ value: k, label: t(`fit.label.${k}`) })),
            ]}
          />
        </Field>
        <Field label={t("tut.col.nozzle")}>
          <Select
            value={f.hardened}
            onChange={(e) => set({ hardened: e.target.value as Filters["hardened"] })}
            className="input"
            placeholder={t("common.any")}
            options={[
              { value: "no", label: t("tut.filter.nozzlePlain") },
              { value: "yes", label: t("tut.filter.nozzleHardened") },
            ]}
          />
        </Field>
        <Field label={t("tut.col.chamber")}>
          <Select
            value={f.chamber}
            onChange={(e) => set({ chamber: e.target.value as Filters["chamber"] })}
            className="input"
            placeholder={t("common.any")}
            options={[
              { value: "none", label: t("tut.filter.chamberNone") },
              { value: "heated", label: t("tut.filter.chamberHeated") },
            ]}
          />
        </Field>
        <Field
          label={
            <>
              {t("tut.filter.maxNozzle")}{" "}
              <output className="tabular-nums text-fg">{f.maxNozzle >= 420 ? t("tut.filter.anyTemp") : `${f.maxNozzle} °C`}</output>
            </>
          }
        >
          <input
            type="range"
            min={200}
            max={420}
            step={10}
            value={f.maxNozzle}
            onChange={(e) => set({ maxNozzle: Number(e.target.value) })}
            className="w-full accent-[var(--color-accent)]"
          />
        </Field>
        <Field
          label={
            <>
              {t("catalog.filter.dryMax")} <output className="tabular-nums text-fg">{f.maxDry} °C</output>
            </>
          }
        >
          <input
            type="range"
            min={45}
            max={85}
            step={5}
            value={f.maxDry}
            onChange={(e) => set({ maxDry: Number(e.target.value) })}
            className="w-full accent-[var(--color-accent)]"
          />
        </Field>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("tut.tags.aria")}>
        <span className="mr-1 text-xs text-faint">{t("tut.tags.label")}</span>
        {tags.map((tag) => {
          const on = f.tags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => set({ tags: on ? f.tags.filter((x) => x !== tag) : [...f.tags, tag] })}
              className={`chip !py-0.5 !text-[11px] ${on ? "chip-on" : ""}`}
            >
              {L.tag(tag)}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2 text-muted">
          <input
            type="checkbox"
            checked={f.stock}
            onChange={(e) => set({ stock: e.target.checked })}
            className="h-4 w-4 accent-[var(--color-accent)]"
          />{" "}
          {t("tut.filter.onlyStock")}
        </label>
        {active > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setF((x) => ({ ...DEFAULTS, sort: x.sort, view: x.view }))}>
            {t("catalog.filter.clear", { count: active })}
          </button>
        )}
        <span className="ml-auto text-faint" aria-live="polite">
          {t("tut.count", { shown, total: TUTTIRIAL.length })}
        </span>
      </div>
    </section>
  );
}
