"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TUTTIRIAL, requirementsOf } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { EquipmentCards } from "@/components/tuttirial/equipment-cards";
import { EntryCard } from "@/components/tuttirial/entry-card";
import { FilterPanel } from "@/components/tuttirial/filter-panel";
import { ResultsTable } from "@/components/tuttirial/results-table";
import { DEFAULTS, SORT_KEYS, buildHay, filterEntries, sortEntries, type Filters } from "@/components/tuttirial/filtering";
import { useLocale, useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import type { Equipment } from "@/lib/equipment";
import { DEFAULT_FIT_TUNING, computeFit, type FitTuning } from "@/lib/fit";

const ALL_TAGS = [...new Set(TUTTIRIAL.flatMap((e) => e.tags))];

// `tuning` comes from the settings page's advanced block (read on the server, passed in); the default is the built-in one.
export function TuttirialView({
  initialQ,
  stock,
  equipment,
  tuning = DEFAULT_FIT_TUNING,
}: {
  initialQ: string;
  stock: Record<string, number>;
  equipment: Equipment;
  tuning?: FitTuning;
}) {
  const t = useT();
  const locale = useLocale();
  // a szöveg a választott nyelven (angol overlay + magyar tartalék); `sub` és `tags` a magyar azonosító marad
  const L = useMemo(() => localizeTuttirial(locale), [locale]);
  const hay = useMemo(() => buildHay(L), [L]);
  // az illeszkedés SZÁMÍTOTT: a bejegyzés követelményei × a felhasználó felszerelése
  const fits = useMemo(() => new Map(TUTTIRIAL.map((e) => [e.id, computeFit(requirementsOf(e), equipment, tuning)])), [equipment, tuning]);
  const hasFit = equipment.printer !== null;
  const tags = useMemo(() => [...ALL_TAGS].sort((a, b) => L.tag(a).localeCompare(L.tag(b), locale)), [L, locale]);
  const [f, setF] = useState<Filters>({ ...DEFAULTS, q: initialQ });
  const [open, setOpen] = useState<string | null>(null);
  const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));

  // a nézet és a rendezés megjegyzése (csak kényelmi beállítás)
  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem("tuttirial-prefs") ?? "{}");
      // Only an object can hold saved prefs: JSON null (and a number, a string, a boolean) carries none. Both values are worked out
      // here, inside the try, so the updater below reads no property of the parsed value (a read on null there threw during render).
      const saved: Partial<Filters> = typeof parsed === "object" && parsed !== null ? (parsed as Partial<Filters>) : {};
      const view: Filters["view"] = saved.view === "table" ? "table" : "cards";
      const sort = saved.sort && SORT_KEYS.includes(saved.sort) ? saved.sort : null;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setF((x) => ({ ...x, view, sort: sort ?? x.sort }));
    } catch {
      /* nincs mentett beállítás */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("tuttirial-prefs", JSON.stringify({ view: f.view, sort: f.sort }));
    } catch {
      /* privát mód */
    }
  }, [f.view, f.sort]);

  const subs = useMemo(() => [...new Set(TUTTIRIAL.filter((e) => !f.group || e.group === f.group).map((e) => e.sub))], [f.group]);

  const list = useMemo(
    () => sortEntries(filterEntries(L.entries, f, fits, hay, stock), f.sort, fits, locale),
    [f, stock, L, hay, fits, locale],
  );

  const active = (Object.keys(DEFAULTS) as (keyof Filters)[]).filter(
    (k) => !["sort", "view"].includes(k) && JSON.stringify(f[k]) !== JSON.stringify(DEFAULTS[k]),
  ).length;
  const grouped = f.sort === "group";

  return (
    <div className="space-y-5">
      {!hasFit && (
        <div role="status" className="rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm leading-relaxed">
          {rich(t("tut.equipment.banner"), [
            (c) => (
              <Link className="link font-semibold" href="/equipment">
                {c}
              </Link>
            ),
          ])}
        </div>
      )}
      <EquipmentCards equipment={equipment} />

      <details className="card !p-0">
        <summary className="flex items-center gap-2 px-5 py-3.5 text-sm font-semibold">
          <span className="chev text-faint">▸</span> {t("tut.rules.title")}
        </summary>
        <div className="grid gap-3 border-t border-line p-5 sm:grid-cols-2">
          {L.rules.map((r) => (
            <div key={r.title} className="rounded-xl border border-line bg-bg/40 p-3.5">
              <h3 className="text-sm font-semibold text-accent-soft">{r.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">{r.text}</p>
            </div>
          ))}
        </div>
      </details>

      <FilterPanel
        f={f}
        set={set}
        setF={setF}
        initialQ={initialQ}
        L={L}
        tags={tags}
        subs={subs}
        hasFit={hasFit}
        active={active}
        shown={list.length}
      />

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="font-medium">{t("tut.empty.title")}</p>
          <p className="mt-1 text-sm text-muted">{t("tut.empty.hint")}</p>
        </div>
      ) : f.view === "table" ? (
        <ResultsTable
          list={list}
          L={L}
          fits={fits}
          stock={stock}
          onPick={(e) => {
            set({ view: "cards", q: e.name });
            setOpen(e.id);
          }}
        />
      ) : (
        <div className="space-y-8">
          {(grouped ? L.groups.filter((g) => list.some((e) => e.group === g.id)) : [null]).map((g) => {
            const items = g ? list.filter((e) => e.group === g.id) : list;
            const subsHere = g ? [...new Set(items.map((e) => e.sub))] : [null];
            return (
              <section key={g?.id ?? "all"} aria-label={g?.label ?? t("tut.results.aria")}>
                {g && (
                  <header className="mb-4 flex items-start gap-3">
                    <span className="mt-1.5 h-8 w-1.5 shrink-0 rounded-full" style={{ background: g.color }} />
                    <div>
                      <h2 className="text-xl font-semibold tracking-tight">{g.label}</h2>
                      <p className="text-sm text-muted">{g.blurb}</p>
                    </div>
                  </header>
                )}
                {subsHere.map((s) => (
                  <div key={s ?? "x"} className="mb-6">
                    {s && <h3 className="h-eyebrow mb-3">{L.sub(s)}</h3>}
                    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                      {(s ? items.filter((e) => e.sub === s) : items).map((e) => (
                        <EntryCard
                          key={e.id}
                          e={e}
                          open={open === e.id}
                          onToggle={() => setOpen(open === e.id ? null : e.id)}
                          stock={stock[e.family] ?? 0}
                          color={L.groups.find((x) => x.id === e.group)!.color}
                          fit={fits.get(e.id)!}
                          L={L}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      <p className="rounded-xl border border-line bg-surface/60 px-4 py-3 text-xs leading-relaxed text-muted">
        <strong className="text-fg">{t("tut.disclaimer.lead")}</strong> {t("tut.disclaimer.body")}
      </p>
    </div>
  );
}
