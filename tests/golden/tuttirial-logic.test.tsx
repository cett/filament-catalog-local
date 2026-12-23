// @vitest-environment jsdom
// Logic pin of src/components/tuttirial-view.tsx (the search, the filters, the nine sorts, the active count and the remembered
// view and sort), written on the code BEFORE the logic moves into src/components/tuttirial/filtering.ts. Written once by
// UPDATE_GOLDEN=1 and never edited: `tuttirial-logic-*.json` files are added, never changed. The markup of the view is pinned
// in tuttirial-markup.test.tsx; the behaviour cells of tests/ui-tuttirial-view.test.tsx are unchanged and keep running.
//
// Everything is driven through the component (a native change event on the controls, a click on the chips) and read back as the
// ORDERED list of entry ids behind the card headings, so membership AND order are held. The tutorial data is the repository's own
// (src/data/tuttirial.ts), so a change of the data turns these goldens red on purpose. Goldens (JSON, byte compared):
//   tuttirial-logic-sorts       the nine sorts x three equipments (open printer, heated printer + dryer, none) in en, and the
//                               name sort in hu (the locale of localeCompare); ties are held by the full order
//   tuttirial-logic-sliders     the nozzle slider at every step (200 to 420, the boundary `>` : an entry equal to the slider
//                               stays) and the drying slider at every step (45 to 85)
//   tuttirial-logic-filters     hardened yes/no, chamber none/heated, the fit filter (printable and each level) for two printers
//                               and again after the printer is removed (fit null), the in-stock filter (0, missing, family
//                               alias), tags (one, a pair of one entry, a pair that never occurs together, three)
//   tuttirial-logic-search      the search: one distinctive word per field of the search text (every field of the 15, both
//                               locales), several words (every), a word that matches nothing, blanks, upper case, accents
//   tuttirial-logic-active      the count on the clear button: each filter alone, sort and view not counted, all together
//   tuttirial-logic-prefs       what is written to localStorage after each change, and what is restored from odd saved values
// NOT pinned (a latent defect of the old code, left as it is for a behavior-preserving split): a saved value that is the JSON
// `null` makes the restore effect throw INSIDE the state updater (`saved.view` of null), which runs during render, outside the
// try/catch, so the page would crash. The cells use valid JSON that is an object, a number, an array or broken text instead.
// Equivalent mutants (named; no data can show them): the `group` comparator of the sort map (`group: () => 0`) is never called,
// the group sort returns the filtered list before the map is read; `fitRank(null)` returns FIT_ORDER.length, but the null
// verdict exists only when NO entry has a verdict, so every comparison is null against null (the value cancels out).
// More equivalent mutants (named; 130 mutants were run on the view, the rest are killed here or by the markup pin): sorting the
// group sort too, or sorting the filtered list in place (the group comparator returns 0 and the list is a fresh array); the
// token guards `tokens.length &&` and `f.tags.length &&` and keeping blank tokens (`every` over nothing, or over the empty text,
// is true anyway); `?? "[]"` instead of `?? "{}"` as the stored default (an array has no `view` or `sort`); the missing
// `stored.sort &&` check (an undefined sort is not in the key list either); the separator of the aliases, the uses and the whole
// search text (a query word would have to span two fields or two aliases); `localeCompare(b.name)` without the locale (no name
// pair of the data sorts differently in hu and in the default locale). The mutant that reads the stored values again on every
// sort change loops forever (the run is stopped by hand: red).
import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { TUTTIRIAL } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { I18nProvider } from "@/i18n/client";
import { tFor, type Locale } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "../ui-helpers";

// Each cell renders the whole tutorial many times (about 2 s alone). With the test files in parallel (one worker per core but
// one) a machine with many cores starves this file past the 20 s default, so it gets its own, longer limit.
vi.setConfig({ testTimeout: 90_000 });

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const GOLDEN_DIR = import.meta.dirname;
const UPDATE = process.env.UPDATE_GOLDEN === "1";

/** Byte compare with the stored JSON; UPDATE_GOLDEN=1 writes it. On a difference the message shows where. */
function pin(name: string, value: unknown): void {
  const text = JSON.stringify(value, null, 1) + "\n";
  const file = path.join(GOLDEN_DIR, `tuttirial-logic-${name}.json`);
  if (UPDATE) {
    fs.writeFileSync(file, text, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (text === expected) return;
  let i = 0;
  while (i < text.length && i < expected.length && text[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 100), i + 140));
  expect.fail(`${name}: differs from its golden at offset ${i}\n actual: ${around(text)}\n golden: ${around(expected)}`);
}

const PRINTER = {
  name: "Printer A",
  maxNozzleC: 260,
  maxBedC: 100,
  enclosed: false,
  heatedChamber: false,
  maxChamberC: null,
  heatedToolheads: 1,
  hardenedNozzle: false,
  buildVolume: null,
};
const OPEN: Equipment = { printer: PRINTER, dryer: null };
const HEATED: Equipment = {
  printer: {
    ...PRINTER,
    name: "Printer B",
    maxNozzleC: 300,
    maxBedC: 120,
    enclosed: true,
    heatedChamber: true,
    maxChamberC: 60,
    hardenedNozzle: true,
  },
  dryer: { name: "Dryer A", minC: 40, maxC: 70, zones: 1, capacitySpools: 2, powerW: 200 },
};
const NONE: Equipment = { printer: null, dryer: null };

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const en = tFor("en");
const idByName = (locale: Locale) => {
  const names = new Map(localizeTuttirial(locale).entries.map((e) => [e.name, e.id]));
  expect(names.size).toBe(TUTTIRIAL.length); // the names are unique, so the headings map back to ids
  return names;
};
let currentLocale: Locale = "en";
const view = (equipment: Equipment, stock: Record<string, number> = {}, initialQ = "") => (
  <TuttirialView initialQ={initialQ} stock={stock} equipment={equipment} />
);
const mount = (equipment: Equipment, opts: { locale?: Locale; stock?: Record<string, number>; initialQ?: string } = {}) => {
  currentLocale = opts.locale ?? "en";
  return renderLocalized(view(equipment, opts.stock, opts.initialQ), currentLocale);
};
/** The ids of the shown cards, in the order shown. */
const ids = (): string[] => {
  const map = idByName(currentLocale);
  return screen.queryAllByRole("heading", { level: 4 }).map((h) => map.get(h.textContent ?? "") ?? `?${h.textContent}`);
};
const compact = (list: string[]) => list.join(" ");
const selects = () => screen.getAllByRole("combobox") as HTMLSelectElement[];
const SORT = 0;
const FIT = 1;
const HARD = 2;
const CHAMBER = 3;
const sliders = () => screen.getAllByRole("slider") as HTMLInputElement[];
const setSelect = (i: number, value: string) => fireEvent.change(selects()[i], { target: { value } });
const setSlider = (i: number, value: number) => fireEvent.change(sliders()[i], { target: { value: String(value) } });
const searchBox = () => screen.getByPlaceholderText(tFor(currentLocale)("tut.search.placeholder")) as HTMLInputElement;
const search = (q: string) => fireEvent.change(searchBox(), { target: { value: q } });
const tagButton = (tag: string) =>
  within(screen.getByRole("group", { name: tFor(currentLocale)("tut.tags.aria") })).getByRole("button", {
    name: localizeTuttirial(currentLocale).tag(tag),
  });
const clearButtonCount = (): number => {
  for (let n = 1; n <= 12; n++) if (screen.queryByRole("button", { name: en("catalog.filter.clear", { count: n }) })) return n;
  return 0;
};

beforeEach(() => {
  localStorage.clear();
});

const SORT_KEYS = ["group", "name", "fit", "ease", "strength", "heat", "flex", "nozzle", "dry"];

describe("the tutorial logic: the nine sorts", () => {
  it("pins the full order of every sort for three equipments, and the name sort in Hungarian", () => {
    const out: Record<string, Record<string, string>> = {};
    for (const [label, equipment] of [
      ["open printer", OPEN],
      ["heated printer and dryer", HEATED],
      ["no equipment", NONE],
    ] as const) {
      mount(equipment);
      out[label] = {};
      for (const key of SORT_KEYS) {
        setSelect(SORT, key);
        out[label][key] = compact(ids());
        expect(ids()).toHaveLength(TUTTIRIAL.length);
      }
      // the sort does not mutate a shared list: going back to group gives the data order again
      setSelect(SORT, "group");
      expect(compact(ids())).toBe(out[label]["group"]);
      cleanup();
    }
    mount(NONE, { locale: "hu" });
    setSelect(SORT, "name");
    out["hungarian"] = { name: compact(ids()) };
    pin("sorts", out);
  });
});

describe("the tutorial logic: the sliders", () => {
  it("pins the list at every step of the nozzle and the drying slider", () => {
    mount(NONE);
    const nozzle: Record<string, string> = {};
    for (let v = 200; v <= 420; v += 10) {
      setSlider(0, v);
      nozzle[String(v)] = compact(ids());
    }
    setSlider(0, 420);
    // an entry equal to the slider stays (the comparison is `>`): the entries of 200 are shown at 200 and hidden at the step below
    expect(nozzle["200"].split(" ").length).toBe(TUTTIRIAL.filter((e) => e.nozzle[0] <= 200).length);
    cleanup();

    mount(NONE);
    const dry: Record<string, string> = {};
    for (let v = 45; v <= 85; v += 5) {
      setSlider(1, v);
      dry[String(v)] = compact(ids());
    }
    expect(dry["45"].split(" ").length).toBe(TUTTIRIAL.filter((e) => e.dry[0] <= 45).length);
    pin("sliders", { nozzle, dry });
  });
});

describe("the tutorial logic: the select, stock and tag filters", () => {
  it("pins hardened, chamber, the fit filter (also after the printer is removed), stock and tags", () => {
    const out: Record<string, unknown> = {};

    mount(NONE);
    const hardened: Record<string, string> = {};
    for (const v of ["yes", "no", ""]) {
      setSelect(HARD, v);
      hardened[v || "any"] = compact(ids());
    }
    setSelect(HARD, "");
    const chamber: Record<string, string> = {};
    for (const v of ["none", "heated", ""]) {
      setSelect(CHAMBER, v);
      chamber[v || "any"] = compact(ids());
    }
    // the four chamber modes of the data: none = open and off, heated = recommended and required, optional is in neither
    const mode = (e: (typeof TUTTIRIAL)[number]) => e.chamberMode;
    expect(chamber["none"].split(" ").sort()).toEqual(
      TUTTIRIAL.filter((e) => ["open", "off"].includes(mode(e)))
        .map((e) => e.id)
        .sort(),
    );
    expect(chamber["heated"].split(" ").sort()).toEqual(
      TUTTIRIAL.filter((e) => ["recommended", "required"].includes(mode(e)))
        .map((e) => e.id)
        .sort(),
    );
    // both together (hardened AND chamber) is the intersection
    setSelect(CHAMBER, "heated");
    setSelect(HARD, "yes");
    const both = compact(ids());
    expect(both.split(" ").filter(Boolean).sort()).toEqual(
      chamber["heated"]
        .split(" ")
        .filter((id) => hardened["yes"].split(" ").includes(id))
        .sort(),
    );
    out["hardened"] = hardened;
    out["chamber"] = chamber;
    out["hardened yes and chamber heated"] = both;
    cleanup();

    const fit: Record<string, Record<string, string>> = {};
    for (const [label, equipment] of [
      ["open printer", OPEN],
      ["heated printer and dryer", HEATED],
    ] as const) {
      const r = mount(equipment);
      fit[label] = {};
      for (const v of ["printable", "ideal", "ok", "limit", "no", ""]) {
        setSelect(FIT, v);
        fit[label][v || "any"] = compact(ids());
      }
      // the printer is removed while a fit filter is set: every verdict is null, "printable" (not "no") keeps all, a level keeps none
      setSelect(FIT, "printable");
      r.rerender(<I18nProvider locale="en">{view(NONE)}</I18nProvider>);
      fit[label]["printable, then the printer removed"] = compact(ids());
      setSelect(FIT, "ideal");
      fit[label]["ideal, then the printer removed"] = compact(ids());
      cleanup();
    }
    out["fit"] = fit;

    const stockCases: Record<string, Record<string, number>> = {
      "empty stock": {},
      "PLA is 0": { PLA: 0 },
      "PLA 3": { PLA: 3 },
      "PLA 3 and PA/Nylon 1": { PLA: 3, "PA/Nylon": 1 },
      "a family that no entry has": { Nope: 5 },
      "negative count": { PLA: -1 },
    };
    const stock: Record<string, string> = {};
    for (const [label, s] of Object.entries(stockCases)) {
      mount(NONE, { stock: s });
      expect(ids()).toHaveLength(TUTTIRIAL.length); // the box is not ticked: stock changes nothing
      fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
      stock[label] = compact(ids());
      fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
      expect(ids()).toHaveLength(TUTTIRIAL.length);
      cleanup();
    }
    out["stock"] = stock;

    const tagsOf = (id: string) => TUTTIRIAL.find((e) => e.id === id)!.tags;
    // two tags that no single entry carries together: `every` gives none, `some` would give many
    const allTags = [...new Set(TUTTIRIAL.flatMap((e) => e.tags))];
    let apart: [string, string] | null = null;
    for (const a of allTags) {
      for (const b of allTags) {
        if (a < b && !TUTTIRIAL.some((e) => e.tags.includes(a) && e.tags.includes(b))) {
          apart = [a, b];
          break;
        }
      }
      if (apart) break;
    }
    expect(apart).not.toBeNull();
    const absTags = tagsOf("abs");
    const tagCases: Record<string, string[]> = {
      "one tag": [absTags[0]],
      "two tags of one entry": [absTags[0], absTags[1]],
      "three tags of one entry": absTags.slice(0, 3),
      "two tags that never occur together": apart!,
    };
    const tags: Record<string, string> = {};
    for (const [label, list] of Object.entries(tagCases)) {
      mount(NONE);
      for (const tag of list) fireEvent.click(tagButton(tag));
      tags[label] = compact(ids());
      // pressing the chips again removes them one by one
      for (const tag of list) fireEvent.click(tagButton(tag));
      expect(ids()).toHaveLength(TUTTIRIAL.length);
      cleanup();
    }
    out["tags"] = { cases: tags, apart };
    pin("filters", out);
  });
});

describe("the tutorial logic: the search", () => {
  it("finds an entry by a distinctive word of each field of the search text, in both locales, and by several words", () => {
    const out: Record<string, unknown> = {};
    for (const locale of ["en", "hu"] as const) {
      const L = localizeTuttirial(locale);
      // the fields of the search text, in the order the component joins them
      const fields: [string, (e: (typeof L.entries)[number]) => string][] = [
        ["name", (e) => e.name],
        ["aliases", (e) => e.aliases.join(" ")],
        ["sub", (e) => e.sub],
        ["localized sub", (e) => L.sub(e.sub)],
        ["family", (e) => e.family],
        ["summary", (e) => e.summary],
        ["uses", (e) => e.uses.join(" ")],
        ["props", (e) => e.props.join(" ")],
        ["cons", (e) => e.cons.join(" ")],
        ["tags", (e) => e.tags.join(" ")],
        ["localized tags", (e) => e.tags.map(L.tag).join(" ")],
        ["print tips", (e) => e.printTips],
        ["dry tips", (e) => e.dryTips],
        ["plate", (e) => e.plate],
        ["group label", (e) => L.groups.find((g) => g.id === e.group)!.label],
      ];
      const found: Record<string, { entry: string; word: string; hits: string } | null> = {};
      mount(NONE, { locale });
      for (const [fi, [fname, get]] of fields.entries()) {
        let pick: { entry: string; word: string } | null = null;
        for (const e of L.entries) {
          const others = fold(
            fields
              .filter((_, j) => j !== fi)
              .map(([, g]) => g(e))
              .join(" "),
          );
          const word = fold(get(e))
            .split(/[^a-z0-9]+/)
            .find((w) => w.length >= 4 && !others.includes(w));
          if (word) {
            pick = { entry: e.id, word };
            break;
          }
        }
        if (!pick) {
          found[fname] = null; // no entry has a word that only this field holds (named by the null in the golden)
          continue;
        }
        search(pick.word);
        const hits = ids();
        expect(hits).toContain(pick.entry);
        found[fname] = { ...pick, hits: compact(hits) };
      }
      out[locale] = found;

      // several words: every one must be found (an entry only needs them anywhere in its text), in any order and case
      const e0 = L.entries[0];
      const w1 = fold(e0.name)
        .split(/[^a-z0-9]+/)
        .find((w) => w.length >= 2)!;
      const w2 = fold(e0.family)
        .split(/[^a-z0-9]+/)
        .find((w) => w.length >= 2)!;
      const multi: Record<string, string> = {};
      for (const [label, q] of [
        ["two words of one entry", `${w1} ${w2}`],
        ["the same, reversed and in capitals", `${w2.toUpperCase()}   ${w1.toUpperCase()}`],
        ["a real word and a word that matches nothing", `${w1} zzzzqq`],
        ["only blanks", "   "],
        ["empty", ""],
        ["a word with surrounding blanks", `  ${w1}  `],
      ] as const) {
        search(q);
        multi[label] = compact(ids());
      }
      expect(multi["a real word and a word that matches nothing"]).toBe("");
      expect(multi["only blanks"].split(" ")).toHaveLength(TUTTIRIAL.length);
      out[`${locale} several words`] = { w1, w2, ...multi };
      cleanup();
    }

    // accents: typed with and without them, the same entries
    mount(NONE, { locale: "hu" });
    const accents: Record<string, string> = {};
    for (const q of ["rugalmas", "RUGALMAS", "rúgálmás", "szívós", "szivos", "hőálló", "hoallo"]) {
      search(q);
      accents[q] = compact(ids());
    }
    expect(accents["szívós"]).toBe(accents["szivos"]);
    expect(accents["hőálló"]).toBe(accents["hoallo"]);
    out["accents"] = accents;
    pin("search", out);
  });
});

describe("the tutorial logic: the group label, the slider boundaries and the tag order", () => {
  it("a word of a group label finds exactly the entries of that group", () => {
    const out: Record<string, unknown> = {};
    for (const locale of ["en", "hu"] as const) {
      const L = localizeTuttirial(locale);
      mount(NONE, { locale });
      const perGroup: Record<string, unknown> = {};
      for (const g of L.groups) {
        // a word of the label that no entry holds in any other field of its search text
        const otherText = (e: (typeof L.entries)[number]) =>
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
            ].join(" "),
          );
        const word = fold(g.label)
          .split(/[^a-z0-9]+/)
          .find((w) => w.length >= 4 && !L.entries.some((e) => otherText(e).includes(w)));
        const members = L.entries.filter((e) => e.group === g.id).map((e) => e.id);
        if (!word) {
          perGroup[g.id] = null; // every word of this label also occurs in some entry's own text (named by the null)
          continue;
        }
        search(word);
        const hits = ids();
        expect(hits.slice().sort()).toEqual(members.slice().sort()); // exactly the group, no entry of another group
        perGroup[g.id] = { word, hits: compact(hits) };
      }
      out[locale] = perGroup;
      cleanup();
    }
    expect(Object.values(out["en"] as Record<string, unknown>).some((v) => v !== null)).toBe(true);
    pin("group-label", out);
  });

  it("an entry whose value EQUALS the slider stays, one step below it goes", () => {
    mount(NONE);
    const nozzleValues = [...new Set(TUTTIRIAL.map((e) => e.nozzle[0]))]
      .filter((v) => v >= 200 && v <= 420 && v % 10 === 0)
      .sort((a, b) => a - b);
    const out: Record<string, unknown> = { nozzle: {}, dry: {} };
    for (const v of nozzleValues) {
      const equal = TUTTIRIAL.filter((e) => e.nozzle[0] === v).map((e) => e.id);
      setSlider(0, v);
      expect(ids()).toEqual(expect.arrayContaining(equal));
      if (v - 10 >= 200) {
        // the slider starts at 200: below the first step there is no step to go down to
        setSlider(0, v - 10);
        expect(ids().some((id) => equal.includes(id))).toBe(false);
      }
      (out["nozzle"] as Record<string, string>)[String(v)] = compact(equal);
    }
    setSlider(0, 420);
    const dryValues = [...new Set(TUTTIRIAL.map((e) => e.dry[0]))].filter((v) => v >= 50 && v <= 85 && v % 5 === 0).sort((a, b) => a - b);
    for (const v of dryValues) {
      const equal = TUTTIRIAL.filter((e) => e.dry[0] === v).map((e) => e.id);
      setSlider(1, v);
      expect(ids()).toEqual(expect.arrayContaining(equal));
      setSlider(1, v - 5);
      expect(ids().some((id) => equal.includes(id))).toBe(false);
      (out["dry"] as Record<string, string>)[String(v)] = compact(equal);
    }
    expect(nozzleValues.length).toBeGreaterThan(5);
    expect(dryValues.length).toBeGreaterThan(3);
    pin("boundaries", out);
  });

  it("lists the tag chips in the order of the language", () => {
    const out: Record<string, string[]> = {};
    for (const locale of ["en", "hu"] as const) {
      mount(NONE, { locale });
      const group = screen.getByRole("group", { name: tFor(locale)("tut.tags.aria") });
      out[locale] = within(group)
        .getAllByRole("button")
        .map((b) => b.textContent ?? "");
      cleanup();
    }
    pin("tag-order", out);
  });
});

describe("the tutorial logic: the active filter count", () => {
  it("counts each filter once, never the sort or the view, and not a filter back at its default", () => {
    const out: Record<string, number> = {};
    mount(OPEN, { stock: { PLA: 1 } });
    out["nothing set"] = clearButtonCount();
    search("pla");
    out["search"] = clearButtonCount();
    search("");
    out["search cleared"] = clearButtonCount();
    const L = localizeTuttirial("en");
    const groupChip = () => screen.getByRole("button", { name: (n) => n.startsWith(L.groups[0].label) });
    fireEvent.click(groupChip());
    out["group"] = clearButtonCount();
    const sub = TUTTIRIAL.find((e) => e.group === L.groups[0].id)!.sub;
    fireEvent.click(screen.getByRole("button", { name: L.sub(sub) }));
    out["group and sub"] = clearButtonCount();
    fireEvent.click(groupChip());
    out["group lifted"] = clearButtonCount();
    setSelect(FIT, "printable");
    out["fit"] = clearButtonCount();
    setSelect(FIT, "");
    setSelect(HARD, "yes");
    out["hardened"] = clearButtonCount();
    setSelect(HARD, "");
    setSelect(CHAMBER, "heated");
    out["chamber"] = clearButtonCount();
    setSelect(CHAMBER, "");
    setSlider(0, 300);
    out["nozzle slider"] = clearButtonCount();
    setSlider(0, 420);
    out["nozzle slider back to the end"] = clearButtonCount();
    setSlider(1, 60);
    out["drying slider"] = clearButtonCount();
    setSlider(1, 85);
    out["drying slider back to the end"] = clearButtonCount();
    const abs = TUTTIRIAL.find((e) => e.id === "abs")!.tags;
    fireEvent.click(tagButton(abs[0]));
    fireEvent.click(tagButton(abs[1]));
    out["two tags count once"] = clearButtonCount();
    fireEvent.click(tagButton(abs[0]));
    fireEvent.click(tagButton(abs[1]));
    fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
    out["in stock"] = clearButtonCount();
    fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
    out["in stock off"] = clearButtonCount();
    setSelect(SORT, "dry");
    out["sort only"] = clearButtonCount();
    fireEvent.click(screen.getByRole("button", { name: en("catalog.view.table") }));
    out["view only"] = clearButtonCount();
    fireEvent.click(screen.getByRole("button", { name: en("catalog.view.cards") }));

    // everything at once: search, group, sub, fit, hardened, chamber, both sliders, tags, stock = 10
    search("a");
    fireEvent.click(groupChip());
    fireEvent.click(screen.getByRole("button", { name: L.sub(sub) }));
    setSelect(FIT, "printable");
    setSelect(HARD, "no");
    setSelect(CHAMBER, "none");
    setSlider(0, 420 - 10);
    setSlider(1, 85 - 5);
    fireEvent.click(tagButton(abs[0]));
    fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
    out["all ten"] = clearButtonCount();
    // the clear button puts every filter back but keeps the sort and the view
    fireEvent.click(screen.getByRole("button", { name: en("catalog.filter.clear", { count: 10 }) }));
    out["after clear"] = clearButtonCount();
    expect(selects()[SORT].value).toBe("dry");
    expect(sliders().map((s) => s.value)).toEqual(["420", "85"]);
    expect(ids()).toHaveLength(TUTTIRIAL.length);
    pin("active", out);
  });
});

describe("the tutorial logic: the remembered view and sort", () => {
  const stored = () => localStorage.getItem("tuttirial-prefs");

  it("pins what is written after each change and what is restored from odd saved values", () => {
    const out: Record<string, unknown> = {};

    mount(NONE);
    out["first visit writes"] = stored();
    setSelect(SORT, "strength");
    out["after a sort"] = stored();
    fireEvent.click(screen.getByRole("button", { name: en("catalog.view.table") }));
    out["after the table view"] = stored();
    setSelect(SORT, "group");
    out["after back to group"] = stored();
    cleanup();

    const restored: Record<string, unknown> = {};
    for (const [label, saved] of [
      ["valid table and sort", '{"view":"table","sort":"heat"}'],
      ["valid cards and sort", '{"view":"cards","sort":"flex"}'],
      ["an unknown view", '{"view":"grid","sort":"dry"}'],
      ["an unknown sort", '{"view":"table","sort":"nope"}'],
      ["a sort that is an inherited property name", '{"sort":"toString"}'],
      ["no sort", '{"view":"table"}'],
      ["an empty sort", '{"view":"table","sort":""}'],
      ["not JSON", "{broken"],
      ["an array", "[1,2]"],
      ["a number", "5"],
    ] as const) {
      localStorage.clear();
      localStorage.setItem("tuttirial-prefs", saved);
      mount(NONE);
      const cardsView = screen.queryAllByRole("heading", { level: 4 }).length > 0;
      restored[label] = { sort: selects()[SORT].value, cards: cardsView, written: stored() };
      cleanup();
    }
    out["restored"] = restored;

    // an unreadable or unwritable store must not stop the page (the catches stay silent)
    const getBroken = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mount(NONE);
    setSelect(SORT, "ease");
    out["read blocked"] = { sort: selects()[SORT].value, shown: ids().length };
    getBroken.mockRestore();
    cleanup();
    const setBroken = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mount(NONE);
    setSelect(SORT, "ease");
    out["write blocked"] = { sort: selects()[SORT].value, shown: ids().length };
    setBroken.mockRestore();
    pin("prefs", out);
  });
});

describe("the tutorial logic: the group and sub chips, a changed stock prop, the start query and the kept view", () => {
  it("each group chip and each of its sub chips keeps exactly that group and sub", () => {
    const L = localizeTuttirial("en");
    const out: Record<string, unknown> = {};
    mount(NONE);
    for (const g of L.groups) {
      const chip = () => screen.getByRole("button", { name: (n) => n.startsWith(g.label) });
      fireEvent.click(chip());
      const inGroup = TUTTIRIAL.filter((e) => e.group === g.id);
      expect(ids().slice().sort()).toEqual(inGroup.map((e) => e.id).sort());
      const subs = [...new Set(inGroup.map((e) => e.sub))];
      const bySub: Record<string, string> = {};
      for (const s of subs) {
        const sc = screen.getByRole("button", { name: L.sub(s) });
        fireEvent.click(sc);
        expect(ids().slice().sort()).toEqual(
          inGroup
            .filter((e) => e.sub === s)
            .map((e) => e.id)
            .sort(),
        );
        bySub[s] = compact(ids());
        fireEvent.click(sc);
      }
      // the sub chips offered while this group is chosen are exactly the subs of this group (in data order)
      const offered = subs.map((s) => L.sub(s));
      for (const other of L.groups.filter((x) => x.id !== g.id)) {
        const foreign = [...new Set(TUTTIRIAL.filter((e) => e.group === other.id).map((e) => e.sub))].filter((s) => !subs.includes(s));
        for (const s of foreign) expect(screen.queryByRole("button", { name: L.sub(s) })).toBeNull();
      }
      out[g.id] = { all: compact(ids()), offered, bySub };
      fireEvent.click(chip());
    }
    pin("chips", out);
  });

  it("a changed stock prop changes the in-stock list without another click", () => {
    const r = mount(NONE, { stock: { PLA: 1 } });
    fireEvent.click(screen.getByRole("checkbox", { name: en("tut.filter.onlyStock") }));
    const withPla = compact(ids());
    r.rerender(<I18nProvider locale="en">{view(NONE, { "PA/Nylon": 1 })}</I18nProvider>);
    const withNylon = compact(ids());
    r.rerender(<I18nProvider locale="en">{view(NONE, {})}</I18nProvider>);
    expect(ids()).toEqual([]);
    expect(withPla).not.toBe(withNylon);
    expect(withNylon.split(" ").every((id) => TUTTIRIAL.find((e) => e.id === id)!.family === "PA/Nylon")).toBe(true);
    pin("stock-prop", { withPla, withNylon });
  });

  it("the start query filters from the first render and counts as one active filter", () => {
    mount(NONE, { initialQ: "TPU" });
    const first = compact(ids());
    expect(searchBox().value).toBe("TPU");
    expect(first.length).toBeGreaterThan(0);
    expect(first.split(" ").length).toBeLessThan(TUTTIRIAL.length);
    expect(clearButtonCount()).toBe(1);
    pin("initial-query", { first });
  });

  it("the clear button keeps the table view, and the sort, while it resets the filters", () => {
    mount(NONE);
    fireEvent.click(screen.getByRole("button", { name: en("catalog.view.table") }));
    setSelect(SORT, "name");
    search("pla");
    fireEvent.click(screen.getByRole("button", { name: en("catalog.filter.clear", { count: 1 }) }));
    expect(screen.getByRole("button", { name: en("catalog.view.table"), pressed: true })).toBeTruthy();
    expect(selects()[SORT].value).toBe("name");
    expect(searchBox().value).toBe("");
    expect(screen.queryAllByRole("row").length).toBeGreaterThan(TUTTIRIAL.length);
  });
});
