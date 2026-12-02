// Direct cells of src/components/tuttirial/filtering.ts: the search text, the filter predicate and the nine sorts, on small synthetic
// entries (neutral names). The view-level cells (tests/golden/tuttirial-logic.test.tsx) pin the same behaviour through the real data;
// these cells pin each rule on its own, so a change of one rule cannot hide behind the others.
import { describe, expect, it } from "vitest";
import { DEFAULTS, SORT_KEYS, buildHay, filterEntries, range, sortEntries, type Filters } from "@/components/tuttirial/filtering";
import type { TutEntry } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import type { Fit, FitResult } from "@/lib/fit";

const entry = (id: string, patch: Partial<TutEntry> = {}): TutEntry => ({
  id,
  name: id,
  aliases: [],
  group: "basic",
  sub: "sub-a",
  family: `fam-${id}`,
  summary: "",
  uses: [],
  props: [],
  cons: [],
  nozzle: [200, 220],
  bed: [50, 60],
  chamber: null,
  chamberMode: "open",
  fan: [100, 100],
  speed: "",
  dry: [0, 0, 0],
  hardened: false,
  nozzleDia: "",
  plate: "",
  hdt: "",
  r: [3, 3, 3, 3, 3],
  printTips: "",
  dryTips: "",
  tags: [],
  ...patch,
});

const fitsOf = (m: Record<string, Fit | null>) =>
  new Map<string, FitResult>(Object.entries(m).map(([id, fit]) => [id, { fit, reasons: [], dryerWarnings: [] }]));

const ids = (xs: TutEntry[]) => xs.map((e) => e.id);
const filters = (patch: Partial<Filters>): Filters => ({ ...DEFAULTS, ...patch });

/** Runs the filter on `entries` with an all-ideal fit map and a hay built from the entry names. */
const run = (
  entries: TutEntry[],
  patch: Partial<Filters>,
  extra: { fits?: Map<string, FitResult>; stock?: Record<string, number> } = {},
) => {
  const hay = new Map(entries.map((e) => [e.id, `${e.name} ${e.aliases.join(" ")}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")]));
  const fits = extra.fits ?? fitsOf(Object.fromEntries(entries.map((e) => [e.id, "ideal" as Fit])));
  return ids(filterEntries(entries, filters(patch), fits, hay, extra.stock ?? {}));
};

describe("DEFAULTS and SORT_KEYS", () => {
  it("the defaults filter nothing", () => {
    expect(DEFAULTS).toEqual({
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
    });
  });
  it("the sort keys are the nine modes in their menu order", () => {
    expect([...SORT_KEYS]).toEqual(["group", "name", "fit", "ease", "strength", "heat", "flex", "nozzle", "dry"]);
  });
});

describe("range", () => {
  it("a zero top is a dash, equal ends are one number, otherwise both ends", () => {
    expect(range([0, 0], "°C")).toBe("—");
    expect(range([0, 0], "%")).toBe("—");
    expect(range([60, 60], "°C")).toBe("60 °C");
    expect(range([0, 60], "°C")).toBe("0–60 °C");
    expect(range([40, 60], "%")).toBe("40–60 %");
  });
});

describe("buildHay", () => {
  const L = localizeTuttirial("en");
  const hay = buildHay(L);
  it("has one folded text per entry", () => {
    expect([...hay.keys()]).toEqual(L.entries.map((e) => e.id));
    for (const text of hay.values()) expect(text).toBe(text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  });
  it("holds the name, the family, the tags, the group label and the print tips of an entry", () => {
    const e = L.entries[0];
    const text = hay.get(e.id)!;
    for (const part of [
      e.name,
      e.family,
      e.tags[0],
      e.printTips,
      e.dryTips,
      e.plate,
      L.groups.find((g) => g.id === e.group)!.label,
      L.sub(e.sub),
    ]) {
      expect(text).toContain(part.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
    }
  });
});

describe("buildHay: the list fields are joined with a space", () => {
  // An entry with two values in every list field: a word that spans the end of the first value and the start of the second must not
  // be in the search text, the two values side by side with a space must.
  const L = {
    ...localizeTuttirial("en"),
    entries: [
      entry("h1", {
        aliases: ["alpha", "beta"],
        uses: ["use1", "use2"],
        props: ["prop1", "prop2"],
        cons: ["con1", "con2"],
        tags: ["tagx", "tagy"],
      }),
    ],
  };
  const text = buildHay(L).get("h1")!;
  const count = (needle: string) => text.split(needle).length - 1;
  it("the aliases, the uses, the props and the cons", () => {
    for (const [a, b] of [
      ["alpha", "beta"],
      ["use1", "use2"],
      ["prop1", "prop2"],
      ["con1", "con2"],
    ]) {
      expect(count(`${a} ${b}`), `${a} ${b}`).toBe(1);
      expect(text, `${a}${b}`).not.toContain(`${a}${b}`);
    }
  });
  it("the tags, in both the Hungarian and the localized spelling", () => {
    expect(count("tagx tagy")).toBe(2);
    expect(text).not.toContain("tagxtagy");
  });
});

describe("filterEntries", () => {
  const a = entry("alpha", { group: "basic", sub: "sub-a", aliases: ["Árvíztűrő"], tags: ["t1", "t2"] });
  const b = entry("beta", { group: "engineering", sub: "sub-b", hardened: true, chamberMode: "required", tags: ["t1"] });
  const c = entry("gamma", { group: "basic", sub: "sub-b", chamberMode: "recommended", nozzle: [260, 280], dry: [70, 4, 8] });
  const all = [a, b, c];

  it("no filter keeps every entry in order", () => {
    expect(run(all, {})).toEqual(["alpha", "beta", "gamma"]);
  });
  it("the search is folded, split on blanks, and every word must match", () => {
    expect(run(all, { q: "ARVIZTURO" })).toEqual(["alpha"]);
    expect(run(all, { q: "  alpha   árvíz " })).toEqual(["alpha"]);
    expect(run(all, { q: "alpha beta" })).toEqual([]);
    expect(run(all, { q: "   " })).toEqual(["alpha", "beta", "gamma"]);
  });
  it("the group and the sub filters are exact", () => {
    expect(run(all, { group: "basic" })).toEqual(["alpha", "gamma"]);
    expect(run(all, { sub: "sub-b" })).toEqual(["beta", "gamma"]);
    expect(run(all, { group: "basic", sub: "sub-b" })).toEqual(["gamma"]);
  });
  it("the fit filter is exact, printable excludes only no", () => {
    const fits = fitsOf({ alpha: "ideal", beta: "no", gamma: "limit" });
    expect(run(all, { fit: "ideal" }, { fits })).toEqual(["alpha"]);
    expect(run(all, { fit: "no" }, { fits })).toEqual(["beta"]);
    expect(run(all, { fit: "printable" }, { fits })).toEqual(["alpha", "gamma"]);
  });
  it("an entry without a fit passes printable and fails every exact fit", () => {
    const fits = fitsOf({ alpha: null, beta: null, gamma: null });
    expect(run(all, { fit: "printable" }, { fits })).toEqual(["alpha", "beta", "gamma"]);
    expect(run(all, { fit: "ideal" }, { fits })).toEqual([]);
  });
  it("the hardened filter", () => {
    expect(run(all, { hardened: "yes" })).toEqual(["beta"]);
    expect(run(all, { hardened: "no" })).toEqual(["alpha", "gamma"]);
  });
  it("the chamber filter: none is open or off, heated is recommended or required", () => {
    const d = entry("delta", { chamberMode: "off" });
    expect(run([...all, d], { chamber: "none" })).toEqual(["alpha", "delta"]);
    expect(run([...all, d], { chamber: "heated" })).toEqual(["beta", "gamma"]);
  });
  it("the nozzle and the drying limits include the equal value", () => {
    expect(run(all, { maxNozzle: 260 })).toEqual(["alpha", "beta", "gamma"]);
    expect(run(all, { maxNozzle: 259 })).toEqual(["alpha", "beta"]);
    expect(run(all, { maxDry: 70 })).toEqual(["alpha", "beta", "gamma"]);
    expect(run(all, { maxDry: 69 })).toEqual(["alpha", "beta"]);
  });
  it("every chosen tag must be on the entry", () => {
    expect(run(all, { tags: ["t1"] })).toEqual(["alpha", "beta"]);
    expect(run(all, { tags: ["t1", "t2"] })).toEqual(["alpha"]);
    expect(run(all, { tags: ["t3"] })).toEqual([]);
  });
  it("the stock filter keeps only a family with stock, and only when it is on", () => {
    const stock = { "fam-alpha": 2, "fam-beta": 0 };
    expect(run(all, { stock: true }, { stock })).toEqual(["alpha"]);
    expect(run(all, { stock: false }, { stock })).toEqual(["alpha", "beta", "gamma"]);
  });
  it("all the filters apply together", () => {
    expect(run(all, { group: "basic", tags: ["t1"], q: "alpha", maxNozzle: 250 })).toEqual(["alpha"]);
    expect(run(all, { group: "basic", tags: ["t2"], hardened: "yes" })).toEqual([]);
  });
});

describe("sortEntries", () => {
  const e1 = entry("n1", { name: "Banana", r: [1, 5, 2, 4, 3], nozzle: [250, 260], dry: [60, 4, 8] });
  const e2 = entry("n2", { name: "Cherry", r: [5, 1, 4, 2, 3], nozzle: [190, 210], dry: [60, 2, 6] });
  const e3 = entry("n3", { name: "apple", r: [3, 3, 5, 5, 3], nozzle: [220, 240], dry: [45, 4, 8] });
  const list = [e1, e2, e3];
  const fits = fitsOf({ n1: "ok", n2: "ideal", n3: null });
  const by = (sort: Parameters<typeof sortEntries>[1], xs = list, locale: Parameters<typeof sortEntries>[3] = "en") =>
    ids(sortEntries(xs, sort, fits, locale));

  it("group keeps the given order and does not copy", () => {
    expect(by("group")).toEqual(["n1", "n2", "n3"]);
    expect(sortEntries(list, "group", fits, "en")).toBe(list);
  });
  it("the other sorts do not reorder the given array", () => {
    const copy = [...list];
    sortEntries(list, "name", fits, "en");
    expect(list).toEqual(copy);
  });
  it("name is locale aware", () => {
    expect(by("name")).toEqual(["n3", "n1", "n2"]);
    // "cs" is one letter after "c" in Hungarian, so "csa" follows "cz" there and precedes it in English
    const pair = [entry("p1", { name: "csa" }), entry("p2", { name: "cz" })];
    const pairFits = fitsOf({ p1: null, p2: null });
    expect(ids(sortEntries(pair, "name", pairFits, "en"))).toEqual(["p1", "p2"]);
    expect(ids(sortEntries(pair, "name", pairFits, "hu"))).toEqual(["p2", "p1"]);
  });
  it("fit puts the best first and the entries without a fit last, ties by ease", () => {
    expect(by("fit")).toEqual(["n2", "n1", "n3"]);
    const t1 = entry("t1", { r: [2, 3, 3, 3, 3] });
    const t2 = entry("t2", { r: [4, 3, 3, 3, 3] });
    expect(ids(sortEntries([t1, t2], "fit", fitsOf({ t1: "ok", t2: "ok" }), "en"))).toEqual(["t2", "t1"]);
    expect(ids(sortEntries([t1, t2], "fit", fitsOf({ t1: null, t2: null }), "en"))).toEqual(["t2", "t1"]);
  });
  it("ease, strength, heat and flex sort by the rating, highest first", () => {
    expect(by("ease")).toEqual(["n2", "n3", "n1"]);
    expect(by("strength")).toEqual(["n1", "n3", "n2"]);
    expect(by("heat")).toEqual(["n3", "n2", "n1"]);
    expect(by("flex")).toEqual(["n3", "n1", "n2"]);
  });
  it("nozzle sorts by the lowest nozzle temperature, lowest first", () => {
    expect(by("nozzle")).toEqual(["n2", "n3", "n1"]);
  });
  it("dry sorts by the drying temperature, then by the shortest duration", () => {
    expect(by("dry")).toEqual(["n3", "n2", "n1"]);
  });
});
