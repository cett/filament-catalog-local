import { groupBy, summarise, type UsageRow } from "@/server/stats/usage";
import { cleanProject, groupKeyOf } from "@/server/stock/print-project";
import { allUnknown } from "./view";

// The cost statistics by project, or by print name where a print has no project. Pure, like view.ts. Not a part of CostsView:
// costs_summary answers with that whole view, and its answer does not change.

/** How many lines the page lists before the rest is summed into one "other" line. */
export const PROJECT_LINES = 20;

export interface ProjectTotals {
  /** distinct prints */
  prints: number;
  grams: number;
  /** the stored cost in the currency; null when no row of the group has one (unknown, not zero) */
  cost: number | null;
  /** prints with at least one row that has no stored cost */
  unknownPrints: number;
  failedPrints: number;
}

export interface ProjectLine extends ProjectTotals {
  /** groupKeyOf: what the print list's `group` filter takes */
  key: string;
  /** whether the line is a project or a print name without a project */
  kind: "project" | "name";
  /** the spelling of the group's newest print; null for the unnamed prints */
  name: string | null;
  /** the first and the last event date of the rows, YYYY-MM-DD */
  firstAt: string;
  lastAt: string;
}

export interface ProjectSection {
  lines: ProjectLine[];
  /** the groups after the first PROJECT_LINES, summed */
  other: (ProjectTotals & { groups: number }) | null;
}

/** The group of a row: the line it is counted in, and what the print list's `group` filter matches. */
export const rowKeyOf = (r: UsageRow): string => groupKeyOf({ project: r.printProject, name: r.printName });

function totalsOf(rows: UsageRow[], currency: string): ProjectTotals {
  const s = summarise(rows, currency);
  return {
    prints: s.printCount,
    grams: s.grams,
    cost: allUnknown(s) ? null : s.costAmount,
    unknownPrints: s.unknownPrintCount,
    failedPrints: s.failed.printCount,
  };
}

/** One line per group of the rows: the largest cost first (unknown last), then the most grams, then the key. */
export function projectLines(rows: UsageRow[], currency: string): ProjectLine[] {
  const lines = [...groupBy(rows, rowKeyOf)].map(([key, list]): ProjectLine => {
    // the newest print: the latest date, then the highest id (a print's date is its latest row)
    const newest = list.reduce((a, r) => (r.at > a.at || (r.at === a.at && r.printId > a.printId) ? r : a), list[0]);
    const project = cleanProject(newest.printProject);
    return {
      key,
      kind: project === null ? "name" : "project",
      name: project ?? (newest.printName.trim() || null),
      ...totalsOf(list, currency),
      firstAt: list.reduce((a, r) => (r.at < a ? r.at : a), list[0].at),
      lastAt: newest.at,
    };
  });
  return lines.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.grams - a.grams || a.key.localeCompare(b.key));
}

/** The page's section: the first PROJECT_LINES lines, and the rest as one. */
export function projectSection(rows: UsageRow[], currency: string): ProjectSection {
  const lines = projectLines(rows, currency);
  const rest = new Set(lines.slice(PROJECT_LINES).map((l) => l.key));
  return {
    lines: lines.slice(0, PROJECT_LINES),
    other:
      rest.size === 0
        ? null
        : {
            groups: rest.size,
            ...totalsOf(
              rows.filter((r) => rest.has(rowKeyOf(r))),
              currency,
            ),
          },
  };
}
