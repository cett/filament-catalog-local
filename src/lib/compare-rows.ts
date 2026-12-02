import type { CompareRow } from "@/components/compare-view";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export interface CompareFilter {
  /** the text typed into the row search: every word must be found in the label, key, unit, group or a value of the row */
  rowQ: string;
  /** only the rows whose values differ between the compared materials */
  onlyDiff: boolean;
  /** drop the rows that no compared material has a value for */
  hideEmpty: boolean;
}

/**
 * The rows of the comparison table that stay visible. `colIds` are the compared materials, in column order.
 *
 * "Differences only" is a comparison, so it needs at least two materials: with a single one there is nothing to differ from, and
 * every row would read as "all values equal" and disappear, which empties the table for exactly the one material the user chose.
 */
export function visibleCompareRows(rows: CompareRow[], colIds: number[], f: CompareFilter): CompareRow[] {
  const q = fold(f.rowQ).split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (
      q.length &&
      !q.every((tok) =>
        fold(`${r.label} ${r.key} ${r.unit} ${r.group} ${colIds.map((id) => r.values[id]?.text ?? "").join(" ")}`).includes(tok),
      )
    )
      return false;
    const vals = colIds.map((id) => r.values[id]?.text ?? null);
    if (f.hideEmpty && vals.every((v) => v === null)) return false;
    if (f.onlyDiff && colIds.length >= 2 && new Set(vals).size <= 1) return false;
    return true;
  });
}
