import { stripDiacritics } from "@/lib/normalize";

// The rules of a print's project: how the text is cleaned and which prints count as one group. Pure, so the forms can import it.
// This module is the only source of the grouping AND of the list filters. Never group or compare project or print names in SQL:
// SQLite's lower() knows ASCII only.

/** The longest project name a print keeps, counted as the input schemas count it (`String.length`). */
export const PROJECT_MAX = 200;

/** The id of the one datalist of a page that the project inputs name with `list`. */
export const PROJECT_LIST_ID = "print-projects";

/** The stored form of a project: the text without the edge spaces; an empty text is no project. Inner spaces stay. */
export function cleanProject(v: string | null | undefined): string | null {
  return v?.trim() || null;
}

/** The project an imported file gives: a text over the length limit is dropped (the file is never refused for it). */
export function importedProject(v: string | null | undefined): string | null {
  const project = cleanProject(v);
  return project !== null && project.length > PROJECT_MAX ? null : project;
}

/**
 * The comparison key of a text: case, accents and edge spaces do not matter. It keeps every script (norm() in lib/normalize
 * does not: it drops everything outside a-z0-9, so two Cyrillic or Greek names would be the same empty key).
 */
export function foldKey(s: string): string {
  return stripDiacritics(s).toLowerCase().trim();
}

/**
 * The group a print belongs to: its project, or its own name when it has none. The prefix keeps a project and a print name with
 * the same text apart; every unnamed print without a project is the one group `n:`.
 */
export function groupKeyOf(print: { project: string | null; name: string }): string {
  const project = cleanProject(print.project);
  return project === null ? `n:${foldKey(print.name)}` : `p:${foldKey(project)}`;
}
