import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { storedT } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { addSpool, addSpoolEvent } from "@/server/stock";
import { createPrint } from "@/server/stock/prints";
import { listPrintFilterChoices, listPrints, printSpools, summarizePrints } from "@/server/prints";
import { profile } from "./helpers";

// The print list reader (issue #40, Q2): one row per print with its events summed, the fallback label of an unnamed print, the
// search, the failed filter, the sort, and the totals over the rows it returns.

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
const noSpool = {
  status: "sealed",
  initialWeightG: 1000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

const db = () => getDb();

beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
});

function spoolWith(sku: string) {
  const pid = createProfile(profile({ sku }));
  return addSpool(pid, { ...noSpool }).id;
}

/** One event of a print on a spool: the grams are negative in the stored delta, as the event writes them. */
function printUseOn(spoolId: number, printId: number, usedG: number, at: string) {
  db().insert(schema.spoolEvents).values({ spoolId, type: "print_use", at, deltaG: -usedG, printId }).run();
}

/** A print with its own name and one event on the given spool (the add path writes the print and the event together). */
function namedPrint(spoolId: number, name: string, usedG: number, extra: { failed?: boolean; at?: string } = {}) {
  addSpoolEvent(spoolId, {
    ...noEv,
    type: "print_use",
    at: extra.at ?? "2026-08-01",
    usedG: String(usedG),
    note: name,
    printFailed: extra.failed ?? false,
  } as never);
}

describe("the print list: one row per print, with its events summed", () => {
  it("sums the grams and counts the events and the spools of a print", () => {
    const a = spoolWith("PL-1");
    const b = spoolWith("PL-2");
    const pid = createPrint(db(), { name: "Tartó", note: null, failed: false });
    printUseOn(a, pid, 30, "2026-08-02");
    printUseOn(b, pid, 25, "2026-08-05");
    const rows = listPrints(db());
    expect(rows).toEqual([
      expect.objectContaining({
        id: pid,
        name: "Tartó",
        label: "Tartó",
        unnamed: false,
        usedG: 55,
        eventCount: 2,
        spoolCount: 2,
        at: "2026-08-05",
      }),
    ]);
  });
});

describe("the print list: the date of a print is its latest event's date, without a time", () => {
  it("an imported event with a time shows its date only, and the latest of the events wins", () => {
    const a = spoolWith("PL-9");
    const b = spoolWith("PL-10");
    const pid = createPrint(db(), { name: "Idős", note: null, failed: false });
    printUseOn(a, pid, 10, "2026-08-02T09:15:00.000Z");
    printUseOn(b, pid, 10, "2026-08-05T18:40:00.000Z");
    expect(listPrints(db())[0]).toMatchObject({ at: "2026-08-05" });
  });
});

describe("the print list: the INNER JOIN keeps a print without events out of the list", () => {
  it("a print with no event is not listed, and it is not counted in the totals", () => {
    const a = spoolWith("PL-3");
    createPrint(db(), { name: "Árva", note: null, failed: false });
    namedPrint(a, "Élő", 10);
    const rows = listPrints(db());
    expect(rows.map((r) => r.name)).toEqual(["Élő"]);
    expect(summarizePrints(rows)).toMatchObject({ count: 1, usedG: 10 });
  });
});

describe("the print list: the grams are the logged amount, not capped by what the spool still holds", () => {
  it("a 150 g print on a spool with 100 g left keeps 150 g logged, and the spool stops at zero", () => {
    const pid = createProfile(profile({ sku: "PL-11" }));
    const sp = addSpool(pid, { ...noSpool, initialWeightG: 100 }).id;
    namedPrint(sp, "Nagy", 150);
    expect(listPrints(db())[0]).toMatchObject({ name: "Nagy", usedG: 150 });
    expect(db().select().from(schema.spools).where(eq(schema.spools.id, sp)).get()?.remainingG).toBe(0);
  });
});

describe("the print list: an unnamed print shows the fallback label and is flagged", () => {
  it("the label is the translated fallback, and an unnamed print is not matched by a search", () => {
    const a = spoolWith("PL-4");
    const pid = createPrint(db(), { name: "", note: null, failed: false });
    printUseOn(a, pid, 12, "2026-08-03");
    const [row] = listPrints(db());
    expect(row).toMatchObject({ id: pid, name: "", unnamed: true });
    expect(row.label).toBe(storedT(db())("prints.unnamed"));
    expect(row.label).not.toBe("");
    expect(listPrints(db(), { q: "nevtelen" })).toEqual([]);
    expect(listPrints(db(), { q: "unnamed" })).toEqual([]);
  });
});

describe("the print list: the search, the failed filter and the sort", () => {
  it("the search ignores case and accents and matches a part of a name", () => {
    const a = spoolWith("PL-5");
    namedPrint(a, "Tartókonzol", 5);
    namedPrint(a, "Próbakocka", 7);
    expect(listPrints(db(), { q: "TARTO" }).map((r) => r.name)).toEqual(["Tartókonzol"]);
    expect(listPrints(db(), { q: "kocka" }).map((r) => r.name)).toEqual(["Próbakocka"]);
    expect(listPrints(db(), { q: "   " })).toHaveLength(2);
  });

  it("the failed filter keeps the failed prints only", () => {
    const a = spoolWith("PL-6");
    namedPrint(a, "Jó", 5);
    namedPrint(a, "Rossz", 6, { failed: true });
    expect(listPrints(db(), { failedOnly: true }).map((r) => r.name)).toEqual(["Rossz"]);
    expect(listPrints(db(), { failedOnly: false })).toHaveLength(2);
  });

  it("recent first by default, then by name, then by grams used (most first)", () => {
    const a = spoolWith("PL-7");
    // added in date order: an event dated before the stored ones is refused by the add
    namedPrint(a, "Bé", 50, { at: "2026-08-01" });
    namedPrint(a, "Cica", 30, { at: "2026-08-05" });
    namedPrint(a, "Ádám", 10, { at: "2026-08-09" });
    expect(listPrints(db()).map((r) => r.name)).toEqual(["Ádám", "Cica", "Bé"]);
    expect(listPrints(db(), { sort: "name" }).map((r) => r.name)).toEqual(["Ádám", "Bé", "Cica"]);
    expect(listPrints(db(), { sort: "used" }).map((r) => r.name)).toEqual(["Bé", "Cica", "Ádám"]);
  });
});

describe("the print list: the totals are over the rows it returns", () => {
  it("the summary counts and sums the filtered rows, not the whole table", () => {
    const a = spoolWith("PL-8");
    namedPrint(a, "Tartó", 40);
    namedPrint(a, "Hibás", 15, { failed: true });
    const failed = listPrints(db(), { failedOnly: true });
    expect(summarizePrints(failed)).toEqual({ count: 1, usedG: 15, failed: 1 });
    expect(summarizePrints(listPrints(db()))).toEqual({ count: 2, usedG: 55, failed: 1 });
  });
});

describe("the print list search: % and _ are literal characters, not wildcards", () => {
  it("a query of only % finds the print whose name holds a %, not every print", () => {
    const s = spoolWith("SEARCH-PCT");
    namedPrint(s, "Zaj 100% kesz", 10);
    namedPrint(s, "Sima nev", 10, { at: "2026-08-02" });
    expect(listPrints(db(), { q: "%" }).map((r) => r.label)).toEqual(["Zaj 100% kesz"]);
  });

  it("a query of only _ finds the print whose name holds an underscore, not every print", () => {
    const s = spoolWith("SEARCH-UND");
    namedPrint(s, "Mas_nev", 10);
    namedPrint(s, "Sima nev", 10, { at: "2026-08-02" });
    expect(listPrints(db(), { q: "_" }).map((r) => r.label)).toEqual(["Mas_nev"]);
  });

  it("the normalised search still finds accent-free and upper-case parts of a name", () => {
    const s = spoolWith("SEARCH-NORM");
    namedPrint(s, "Árvíz", 10);
    expect(listPrints(db(), { q: "arviz" }).map((r) => r.label)).toEqual(["Árvíz"]);
    expect(listPrints(db(), { q: "ÁRV" }).map((r) => r.label)).toEqual(["Árvíz"]);
  });
});

/** A spool of a given maker and material family, for the filter cells. */
function spoolOf(sku: string, manufacturer: string, materialFamily: string) {
  const pid = createProfile(profile({ sku, manufacturer, materialFamily }));
  return addSpool(pid, { ...noSpool }).id;
}

describe("the print list filters: date range, material, maker and spool", () => {
  it("the date range is inclusive at both ends and compares the print's date", () => {
    const s = spoolWith("FILT-DATE");
    namedPrint(s, "Elso", 5, { at: "2026-08-01" });
    namedPrint(s, "Kozep", 5, { at: "2026-08-10" });
    namedPrint(s, "Utolso", 5, { at: "2026-08-20" });
    const names = (q: Parameters<typeof listPrints>[1]) => listPrints(db(), q).map((r) => r.label);
    expect(names({ from: "2026-08-05", to: "2026-08-15" })).toEqual(["Kozep"]);
    expect(names({ from: "2026-08-10" }).sort()).toEqual(["Kozep", "Utolso"]);
    expect(names({ to: "2026-08-10" }).sort()).toEqual(["Elso", "Kozep"]);
    expect(names({ from: "2026-08-01", to: "2026-08-20" })).toHaveLength(3);
  });

  it("a date that is not YYYY-MM-DD is ignored, so the list is not emptied by a bad value", () => {
    const s = spoolWith("FILT-BADDATE");
    namedPrint(s, "Barmi", 5);
    expect(listPrints(db(), { from: "tegnap", to: "2026/08/01" })).toHaveLength(listPrints(db()).length);
  });

  it("the material filter keeps the prints that have an event on a spool of that material", () => {
    const pla = spoolOf("FILT-PLA", "FilterMakerA", "PLA");
    const petg = spoolOf("FILT-PETG", "FilterMakerA", "PETG");
    namedPrint(pla, "PLA-s", 5);
    namedPrint(petg, "PETG-s", 5, { at: "2026-08-02" });
    expect(listPrints(db(), { material: "PETG" }).map((r) => r.label)).toEqual(["PETG-s"]);
    expect(listPrints(db(), { material: "PLA" }).map((r) => r.label)).toEqual(["PLA-s"]);
  });

  it("the maker filter keeps the prints that have an event on a spool of that maker", () => {
    const a = spoolOf("FILT-MAKER-A", "FilterMakerOne", "PLA");
    const b = spoolOf("FILT-MAKER-B", "FilterMakerTwo", "PLA");
    namedPrint(a, "Egyik", 5);
    namedPrint(b, "Masik", 5, { at: "2026-08-02" });
    expect(listPrints(db(), { maker: "FilterMakerTwo" }).map((r) => r.label)).toEqual(["Masik"]);
  });

  it("the spool filter keeps the prints with an event on that spool, including a print spread over two spools", () => {
    const a = spoolOf("FILT-SP-A", "FilterMakerSp", "PLA");
    const b = spoolOf("FILT-SP-B", "FilterMakerSp", "PLA");
    const pid = createPrint(db(), { name: "Ketto", note: null, failed: false });
    printUseOn(a, pid, 4, "2026-08-03");
    printUseOn(b, pid, 6, "2026-08-03");
    namedPrint(a, "Csak-A", 5, { at: "2026-08-04" });
    expect(
      listPrints(db(), { spoolId: a })
        .map((r) => r.label)
        .sort(),
    ).toEqual(["Csak-A", "Ketto"]);
    expect(listPrints(db(), { spoolId: b }).map((r) => r.label)).toEqual(["Ketto"]);
  });

  it("the filters combine, and the totals of the filtered rows follow them", () => {
    const pla = spoolOf("FILT-COMBO-PLA", "FilterMakerC", "PLA");
    const petg = spoolOf("FILT-COMBO-PETG", "FilterMakerC", "PETG");
    namedPrint(pla, "Regi-PLA", 10, { at: "2026-07-01" });
    namedPrint(petg, "Uj-PETG", 20, { at: "2026-08-05" });
    namedPrint(petg, "Uj-PETG-2", 30, { at: "2026-08-06" });
    const rows = listPrints(db(), { material: "PETG", from: "2026-08-01" });
    expect(rows.map((r) => r.label).sort()).toEqual(["Uj-PETG", "Uj-PETG-2"]);
    expect(summarizePrints(rows).usedG).toBe(50);
  });

  it("the choices offer only the materials, makers and spools that some print is on", () => {
    const withPrint = spoolOf("FILT-CH-WITH", "FilterChoiceMaker", "ASA");
    spoolOf("FILT-CH-EMPTY", "FilterChoiceEmptyMaker", "TPU");
    namedPrint(withPrint, "Valasztek", 5);
    // a used-up and a discarded spool that still carry prints: the choices must still offer them
    const emptied = spoolOf("FILT-CH-EMPTIED", "FilterChoiceEmptied", "ASA");
    namedPrint(emptied, "Ures-tekercs", 5, { at: "2026-08-02" });
    db().update(schema.spools).set({ status: "empty" }).where(eq(schema.spools.id, emptied)).run();
    const discarded = spoolOf("FILT-CH-DISCARDED", "FilterChoiceDiscarded", "ASA");
    namedPrint(discarded, "Selejt-tekercs", 5, { at: "2026-08-03" });
    db().update(schema.spools).set({ status: "discarded" }).where(eq(schema.spools.id, discarded)).run();
    const choices = listPrintFilterChoices(db());
    expect(choices.materials).toContain("ASA");
    expect(choices.materials).not.toContain("TPU");
    expect(choices.makers).toContain("FilterChoiceMaker");
    expect(choices.makers).not.toContain("FilterChoiceEmptyMaker");
    expect(choices.spools.map((s) => s.id).sort((a, b) => a - b)).toEqual([withPrint, emptied, discarded].sort((a, b) => a - b));
    expect(choices.spools.find((s) => s.id === emptied)?.label).toContain("FilterChoiceEmptied");
  });
});

describe("the print list: the spools column carries the codes, each with its spool id and profile id", () => {
  it("a print on two spools lists both, sorted by code; the print page lists the same", () => {
    const a = spoolOf("CODES-A", "CodeMaker", "PLA");
    const b = spoolOf("CODES-B", "CodeMaker", "PLA");
    const pid = createPrint(db(), { name: "Ketto-kod", note: null, failed: false });
    printUseOn(a, pid, 4, "2026-08-03");
    printUseOn(b, pid, 6, "2026-08-03");
    const ref = (id: number) => {
      const s = db().select().from(schema.spools).where(eq(schema.spools.id, id)).get();
      return { id, code: s?.code ?? "", profileId: s?.profileId ?? 0 };
    };
    const expected = [ref(a), ref(b)].sort((x, y) => x.code.localeCompare(y.code) || x.id - y.id);
    expect(listPrints(db()).find((r) => r.id === pid)?.spools).toEqual(expected);
    expect(printSpools(pid)).toEqual(expected);
  });

  it("a print on one spool lists that one code", () => {
    const s = spoolOf("CODES-ONE", "CodeMaker", "PLA");
    namedPrint(s, "Egy-kod", 3, { at: "2026-08-04" });
    const row = listPrints(db()).find((r) => r.label === "Egy-kod");
    expect(row?.spools).toHaveLength(1);
  });

  it("a print on four spools keeps all four in its row, a discarded one included (the list shows three and +1)", () => {
    const ids = ["FOUR-1", "FOUR-2", "FOUR-3", "FOUR-4"].map((sku) => spoolOf(sku, "FourMaker", "PLA"));
    const pid = createPrint(db(), { name: "Negy-tekercs", note: null, failed: false });
    for (const s of ids) printUseOn(s, pid, 1, "2026-08-05");
    db()
      .update(schema.spools)
      .set({ status: "discarded" })
      .where(eq(schema.spools.id, ids[3] ?? 0))
      .run();
    const row = listPrints(db()).find((r) => r.id === pid);
    expect(row?.spools).toHaveLength(4);
    expect(row?.spools.map((s) => s.id)).toContain(ids[3]);
    expect(printSpools(pid)).toHaveLength(4);
  });
});
