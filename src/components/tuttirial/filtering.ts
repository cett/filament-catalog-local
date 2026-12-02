import type { GroupId, TutEntry } from "@/data/tuttirial";
import type { LocalizedTuttirial } from "@/data/tuttirial-i18n";
import type { Locale } from "@/i18n/core";
import { FIT_ORDER, type Fit, type FitResult } from "@/lib/fit";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** a címke nélküli (nincs felszerelés) bejegyzések a rendezés végére kerülnek */
const fitRank = (x: Fit | null) => (x === null ? FIT_ORDER.length : FIT_ORDER.indexOf(x));
export const range = (r: [number, number], unit: string) =>
  r[1] === 0 ? "—" : r[0] === r[1] ? `${r[0]} ${unit}` : `${r[0]}–${r[1]} ${unit}`;

/** Rendezési módok; a címke: tut.sort.<kulcs> */
export const SORT_KEYS = ["group", "name", "fit", "ease", "strength", "heat", "flex", "nozzle", "dry"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export interface Filters {
  q: string;
  group: "" | GroupId;
  sub: string;
  fit: "" | Fit | "printable";
  hardened: "" | "yes" | "no";
  chamber: "" | "none" | "heated";
  maxNozzle: number;
  maxDry: number;
  tags: string[];
  stock: boolean;
  sort: SortKey;
  view: "cards" | "table";
}
export const DEFAULTS: Filters = {
  q: "",
  group: "",
  sub: "",
  fit: "",
  hardened: "",
  chamber: "",
  maxNozzle: 420,
  maxDry: 85,
  tags: [],
  stock: false,
  sort: "group",
  view: "cards",
};

/** The folded search text of every entry, by entry id. */
export function buildHay(L: LocalizedTuttirial): Map<string, string> {
  return new Map(
    L.entries.map((e) => [
      e.id,
      fold(
        [
          e.name,
          e.aliases.join(" "),
          e.sub,
          L.sub(e.sub),
          e.family,
          e.summary,
          e.uses.join(" "),
          e.props.join(" "),
          e.cons.join(" "),
          e.tags.join(" "),
          e.tags.map(L.tag).join(" "),
          e.printTips,
          e.dryTips,
          e.plate,
          L.groups.find((g) => g.id === e.group)!.label,
        ].join(" "),
      ),
    ]),
  );
}

/** The entries that pass every filter, in the order of `entries`. */
export function filterEntries(
  entries: TutEntry[],
  f: Filters,
  fits: Map<string, FitResult>,
  hay: Map<string, string>,
  stock: Record<string, number>,
): TutEntry[] {
  const tokens = fold(f.q).split(/\s+/).filter(Boolean);
  const out = entries.filter((e) => {
    const fit = fits.get(e.id)!.fit;
    if (tokens.length && !tokens.every((tok) => hay.get(e.id)!.includes(tok))) return false;
    if (f.group && e.group !== f.group) return false;
    if (f.sub && e.sub !== f.sub) return false;
    if (f.fit === "printable" ? fit === "no" : f.fit && fit !== f.fit) return false;
    if (f.hardened === "yes" && !e.hardened) return false;
    if (f.hardened === "no" && e.hardened) return false;
    if (f.chamber === "none" && !(e.chamberMode === "open" || e.chamberMode === "off")) return false;
    if (f.chamber === "heated" && !(e.chamberMode === "recommended" || e.chamberMode === "required")) return false;
    if (e.nozzle[0] > f.maxNozzle) return false;
    if (e.dry[0] > f.maxDry) return false;
    if (f.tags.length && !f.tags.every((x) => e.tags.includes(x))) return false;
    if (f.stock && !(stock[e.family] > 0)) return false;
    return true;
  });
  return out;
}

/** The entries in the order of the chosen sort; the "group" sort keeps the given order. */
export function sortEntries(out: TutEntry[], sort: SortKey, fits: Map<string, FitResult>, locale: Locale): TutEntry[] {
  const by: Record<SortKey, (a: TutEntry, b: TutEntry) => number> = {
    group: () => 0,
    name: (a, b) => a.name.localeCompare(b.name, locale),
    fit: (a, b) => fitRank(fits.get(a.id)!.fit) - fitRank(fits.get(b.id)!.fit) || b.r[0] - a.r[0],
    ease: (a, b) => b.r[0] - a.r[0],
    strength: (a, b) => b.r[1] - a.r[1],
    heat: (a, b) => b.r[2] - a.r[2],
    flex: (a, b) => b.r[3] - a.r[3],
    nozzle: (a, b) => a.nozzle[0] - b.nozzle[0],
    dry: (a, b) => a.dry[0] - b.dry[0] || a.dry[1] - b.dry[1],
  };
  return sort === "group" ? out : [...out].sort(by[sort]);
}
