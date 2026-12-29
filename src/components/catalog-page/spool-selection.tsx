"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useT } from "@/i18n/client";

// The spools ticked in the catalog's spool table. It is client state only: the table's rows and the bar read it, and the bulk
// actions (moves, bags) take the ids from it. The table itself is not a form (its use forms cannot nest in one), so nothing here
// is sent by the table.

interface Selection {
  ids: ReadonlySet<number>;
  toggle: (id: number) => void;
  setMany: (ids: readonly number[], on: boolean) => void;
  clear: () => void;
}

const SelectionContext = createContext<Selection | null>(null);

export function SpoolSelectionProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<ReadonlySet<number>>(() => new Set());
  const toggle = useCallback(
    (id: number) =>
      setIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const setMany = useCallback(
    (list: readonly number[], on: boolean) =>
      setIds((prev) => {
        const next = new Set(prev);
        for (const id of list) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return next;
      }),
    [],
  );
  const clear = useCallback(() => setIds(new Set()), []);
  const value = useMemo(() => ({ ids, toggle, setMany, clear }), [ids, toggle, setMany, clear]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): Selection {
  const value = useContext(SelectionContext);
  if (!value) throw new Error("the spool selection is used outside SpoolSelectionProvider");
  return value;
}

/** The box at the start of a row: ticks the spool with this id. */
export function SpoolCheck({ id, code }: { id: number; code: string }) {
  const t = useT();
  const { ids, toggle } = useSelection();
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-[var(--color-accent)]"
      checked={ids.has(id)}
      onChange={() => toggle(id)}
      aria-label={t("catalog.spools.select", { code })}
    />
  );
}

/** The box in the header: ticks every spool of the page (`visible`), or clears them when they are all ticked. */
export function SelectAllCheck({ visible }: { visible: readonly number[] }) {
  const t = useT();
  const { ids, setMany } = useSelection();
  const all = visible.length > 0 && visible.every((id) => ids.has(id));
  const some = !all && visible.some((id) => ids.has(id));
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-[var(--color-accent)]"
      checked={all}
      ref={(el) => {
        // the browser shows the mixed state only through the property, not an attribute
        if (el) el.indeterminate = some;
      }}
      onChange={() => setMany(visible, !all)}
      aria-label={t("catalog.spools.selectAll")}
    />
  );
}

/**
 * Above the table while anything is ticked: how many, the bulk actions (the children, see SpoolBulkButtons), and the way to clear
 * them.
 */
export function SelectionBar({ children }: { children?: ReactNode }) {
  const t = useT();
  const { ids, clear } = useSelection();
  if (ids.size === 0) return null;
  return (
    <section aria-label={t("catalog.spools.selection")} className="card mb-3 flex flex-wrap items-center gap-3 !p-3 text-sm">
      <span className="font-medium">{t("catalog.spools.selected", { n: ids.size })}</span>
      <span className="text-faint">{t("catalog.spools.pageOnly")}</span>
      {children}
      <button type="button" className="btn btn-sm ml-auto" onClick={clear}>
        {t("catalog.spools.clearSelection")}
      </button>
    </section>
  );
}
