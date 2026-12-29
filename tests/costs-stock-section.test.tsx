import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ForecastSection } from "@/app/costs/forecast-section";
import { StockSection } from "@/app/costs/stock-section";
import { parseParams } from "@/server/costs/params";
import { buildForecastView, buildStockHistory, buildStockView } from "@/server/costs/stock-view";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import type { StockRow } from "@/server/stats/stock-value";

// The stock and forecast sections, rendered to markup in both languages. The rules the markup must keep: an unknown value is a
// dash in every cell, a figure that the model has no number for is never shown as a number, and nothing breaks a word letter by
// letter. Fixtures are neutral (one made-up brand).

const NOW = "2026-12";
const LOW = 200;
let no = 0;

const spool = (over: Partial<StockRow> = {}): StockRow => {
  no += 1;
  return {
    spoolId: no,
    profileId: 1,
    materialFamily: "PLA",
    profileLabel: "Brand PLA Black",
    status: "sealed",
    discardedAt: null,
    isDemo: false,
    initialWeightG: 1000,
    stockG: 1000,
    stockBasis: "nominal",
    remainingG: null,
    remainingOrigin: null,
    usedG: 0,
    purchaseId: 1,
    purchasedAt: "2026-11-01",
    currency: "HUF",
    price: 6000,
    ...over,
  };
};

const g = (materialFamily: string, month: string, grams: number) => ({ materialFamily, month, grams });
const steady = (family: string, grams: number) => [g(family, "2026-09", grams), g(family, "2026-10", grams), g(family, "2026-11", grams)];

type Locale = "hu" | "en";

/** The rows as the history reads them: no receipt date and no event. */
const bare = (rows: StockRow[]) => rows.map((r) => ({ ...r, receivedAt: null, events: [] }));

function stock(rows: StockRow[], use: ReturnType<typeof g>[], locale: Locale, material = ""): string {
  const f = makeFormat(locale, { currency: "HUF", uniform: true });
  const history = { data: buildStockHistory(bare(rows), "HUF", NOW, material), p: parseParams({}), win: {} };
  return renderToStaticMarkup(
    <StockSection view={buildStockView(rows, use, "HUF", NOW, LOW, material)} history={history} f={f} t={makeT(locale)} locale={locale} />,
  );
}

function forecast(rows: StockRow[], use: ReturnType<typeof g>[], locale: Locale, material = ""): string {
  const f = makeFormat(locale, { currency: "HUF", uniform: true });
  return renderToStaticMarkup(
    <ForecastSection view={buildForecastView(rows, use, "HUF", NOW, material)} f={f} t={makeT(locale)} locale={locale} />,
  );
}

/** The text of the cells of the table row that starts with `first`. */
function cellsOf(html: string, first: string): string[] {
  const row = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map((m) => m[1]).find((r) => new RegExp(`<td[^>]*>${first}`).test(r));
  if (!row) throw new Error(`no row starting with ${first}`);
  return [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
}

describe("the stock section", () => {
  it("names the section and says that the stock does not depend on the period, in both languages", () => {
    const hu = stock([spool()], steady("PLA", 300), "hu");
    const en = stock([spool()], steady("PLA", 300), "en");
    expect(hu).toContain('id="costs-stock"');
    expect(hu).toContain("Készlet és ellátottság");
    expect(hu).toContain("A készlet nem függ az időszaktól");
    expect(en).toContain("The stock does not depend on the period");
  });

  it("shows the value, the spools and the months of the whole shelf", () => {
    const html = stock([spool(), spool(), spool()], steady("PLA", 300), "en");
    expect(html).toMatch(/HUF\s18,000/);
    expect(cellsOf(html, "PLA")).toEqual(["PLA", "3", "3 kg", expect.stringMatching(/^HUF\s18,000$/), "about 10 months"]);
  });

  it("the months read in the singular for one, and are Hungarian in Hungarian", () => {
    // 1000 g at 1000 g a month: one month exactly
    const one = stock([spool()], steady("PLA", 1000), "en");
    expect(one).toContain("about 1 month<");
    expect(one).not.toContain("about 1 months");
    expect(stock([spool()], steady("PLA", 300), "hu")).toContain("kb. 3,3 hónap");
  });

  it("a material whose spools have no price shows a dash for the value, not 0", () => {
    const html = stock([spool({ price: null })], steady("PLA", 300), "en");
    const cells = cellsOf(html, "PLA");
    expect(cells[3]).toBe("—");
    expect(cells[2]).toBe("1 kg");
    // and the tile is a dash too
    expect(html).toMatch(/Stock value<\/dt><dd[^>]*>—</);
  });

  it("a material whose spools are all unweighed shows a dash for the grams, not 0 g", () => {
    const html = stock([spool({ stockG: null, stockBasis: "unknown" })], [], "en");
    const cells = cellsOf(html, "PLA");
    expect(cells[2]).toBe("—");
    expect(html).toMatch(/Grams on the shelf<\/dt><dd[^>]*>—</);
    expect(html).toContain("1 active spool has an unknown remainder");
  });

  it("with no pace there is no number of months: the reason stands in its place", () => {
    const html = stock([spool()], [g("PLA", "2026-11", 300)], "hu");
    expect(cellsOf(html, "PLA")[4]).toBe("még nincs elég adat");
    expect(html).not.toMatch(/kb\. [\d,]+ hónap/);
    const idle = stock([spool()], [g("PLA", "2026-03", 500)], "hu");
    expect(cellsOf(idle, "PLA")[4]).toBe("nincs fogyás");
  });

  it("says what each total covers: the shelf total is every active spool, the forecast total only the forecast materials", () => {
    const html = stock([spool()], steady("PLA", 300), "en");
    expect(html).toContain("All active spools");
    expect(html).toContain("counts only the materials that have a forecast");
  });

  it("the notes: unknown price, another currency, demo, estimate, discarded (with an unknown value as a dash)", () => {
    const rows = [
      spool(),
      spool({ price: null }),
      spool({ currency: "EUR" }),
      spool({ isDemo: true }),
      spool({ status: "open", stockG: 400, stockBasis: "estimate", remainingG: 400, remainingOrigin: "estimate" }),
      spool({ status: "discarded", remainingG: null }),
    ];
    const html = stock(rows, steady("PLA", 300), "en");
    expect(html).toContain("1 spool (1,000 g) has no known price");
    expect(html).toContain("1 active spool was bought in another currency");
    expect(html).toContain("1 demo spool is left out");
    expect(html).toContain("an estimate on an estimate");
    expect(html).toContain("1 discarded spool, remaining value —");
    expect(html).toContain("The value of 1 of them is unknown");
    expect(html).toMatch(/of which estimated: HUF\s?[\d\s,.  ]+/);
  });

  it("a discarded spool with a known value shows it, and is not in the stock value", () => {
    const html = stock([spool(), spool({ status: "discarded", remainingG: 500 })], steady("PLA", 300), "en");
    expect(html).toMatch(/1 discarded spool, remaining value HUF\s3,000/);
    expect(html).toContain("not in the stock value");
    expect(html).not.toContain("of them is unknown");
    expect(html).toMatch(/Stock value<\/dt><dd[^>]*>HUF\s6,000</);
  });

  it("the use that no print explains: the exact label, its figures and the warning for a negative one", () => {
    // 1000 g spool, 300 g printed, 600 g weighed: 100 g left without a print. The second shows more printed than fits.
    const rows = [
      spool({ usedG: 300, status: "open", stockG: 600, remainingG: 600, remainingOrigin: "measured", stockBasis: "measured" }),
      spool({
        usedG: 900,
        status: "open",
        stockG: 300,
        remainingG: 300,
        remainingOrigin: "measured",
        stockBasis: "measured",
        profileLabel: "Brand PLA Red",
      }),
    ];
    const hu = stock(rows, steady("PLA", 300), "hu");
    expect(hu).toContain("Nem nyomtatáshoz rendelt fogyás");
    expect(hu).toMatch(/Gramm<\/dt><dd[^>]*>100 g</);
    const en = stock(rows, steady("PLA", 300), "en");
    expect(en).toContain('role="note"');
    expect(en).toContain("1 spool shows more printed than its weight allows");
    expect(en).toContain("Brand PLA Red: -200 g");
  });

  it("with no weighed spool the use is not worked out: a sentence, no 0 g", () => {
    const html = stock([spool()], steady("PLA", 300), "en");
    expect(html).toContain("No spool has a weighed remainder yet");
    expect(html).not.toContain("Spools worked out");
  });

  it("the price table: the coverage beside the figures, a link to the filament page, the per-gram figures", () => {
    const rows = [spool({ profileId: 7, price: 5000 }), spool({ profileId: 7, price: null })];
    const html = stock(rows, [], "en");
    expect(html).toContain('href="/filaments/7"');
    const cells = cellsOf(html, '<a[^>]*href="/filaments/7"');
    expect(cells.slice(1)).toEqual(["5", "5", "5", "1 / 2"]);
  });

  it("no word breaks letter by letter: no cell asks for overflow-wrap, and the first column keeps its width", () => {
    for (const locale of ["hu", "en"] as const) {
      const html = stock(
        [spool(), spool({ status: "open", usedG: 100, remainingG: 800, remainingOrigin: "measured", stockG: 800 })],
        steady("PLA", 300),
        locale,
      );
      expect(html).not.toContain("overflow-wrap");
      expect(html).not.toContain("break-all");
      expect(html).toContain("min-w-[10rem]");
    }
  });
});

describe("the stock section with nothing on the shelf", () => {
  it("an empty and a discarded spool leave the shelf at a known zero: 0 g and a zero value, not dashes", () => {
    const html = stock([spool({ status: "empty", stockG: 0 }), spool({ status: "discarded", remainingG: null })], steady("PLA", 300), "en");
    expect(html).toMatch(/Stock value<\/dt><dd[^>]*>HUF\s0<\/dd>/);
    expect(html).toMatch(/Grams on the shelf<\/dt><dd[^>]*>0 g<\/dd>/);
    expect(html).toMatch(/Active spools<\/dt><dd[^>]*>0<\/dd>/);
    expect(html).not.toContain("have a known value");
  });
});

describe("the stock section says nothing it has no ground for", () => {
  it("a clean shelf has no notes, no hints and no warnings", () => {
    const html = stock([spool(), spool()], steady("PLA", 300), "en");
    for (const text of [
      "list-disc",
      "unknown remainder",
      "no known price",
      "another currency",
      "demo spool",
      "discarded",
      "estimate on an estimate",
      "of which estimated",
      "grams unknown",
      "is left out",
      "known for",
      "are not listed",
      "is not listed",
      'role="note"',
      "not in these prices",
    ]) {
      expect(html, text).not.toContain(text);
    }
  });

  it("with no known pace the supply tile is a dash with the reason, not a number", () => {
    const html = stock([spool()], [], "en");
    expect(html).toMatch(/Supply, all materials<\/dt><dd[^>]*>—<\/dd><p[^>]*>not enough data yet</);
  });

  it("the use without a print: a spool with no price has a dash for its value, with how many spools are priced", () => {
    const weighed = {
      status: "open" as const,
      usedG: 300,
      stockG: 600,
      remainingG: 600,
      remainingOrigin: "measured" as const,
      stockBasis: "measured" as const,
    };
    const html = stock([spool({ ...weighed, price: null })], steady("PLA", 300), "en");
    expect(html).toMatch(/Grams<\/dt><dd[^>]*>100 g</);
    expect(html).toMatch(/>Value<\/dt><dd[^>]*>—<\/dd><p[^>]*>known for 0 of 1 spools</);
    const mixed = stock([spool({ ...weighed }), spool({ ...weighed, price: null })], steady("PLA", 300), "en");
    expect(mixed).toMatch(/>Value<\/dt><dd[^>]*>HUF\s600<\/dd><p[^>]*>known for 1 of 2 spools</);
    // all priced: no coverage hint
    const allPriced = stock([spool({ ...weighed })], steady("PLA", 300), "en");
    expect(allPriced).not.toContain("known for");
    expect(allPriced).not.toContain("left out: no initial weight");
    expect(allPriced).not.toContain("more spool");
  });

  it("spools left out of the use without a print are counted", () => {
    const weighed = {
      status: "open" as const,
      usedG: 300,
      stockG: 600,
      remainingG: 600,
      remainingOrigin: "measured" as const,
      stockBasis: "measured" as const,
    };
    const html = stock([spool({ ...weighed }), spool()], steady("PLA", 300), "en");
    expect(html).toContain("1 spool is left out: no initial weight, or no weighed remainder.");
  });

  it("the list of the use without a print is capped, and says how many more there are", () => {
    const rows = [];
    for (let i = 1; i <= 12; i += 1) {
      rows.push(
        spool({
          status: "open",
          usedG: 0,
          stockG: 900,
          remainingG: 900,
          remainingOrigin: "measured",
          stockBasis: "measured",
          profileLabel: `Brand lost ${String(i).padStart(2, "0")}`,
          profileId: i,
        }),
      );
    }
    const html = stock(rows, steady("PLA", 300), "en");
    const lostPart = html.slice(html.indexOf("Use not tied to a print"), html.indexOf("Purchase price per gram"));
    expect(lostPart.match(/Brand lost \d\d/g)?.length).toBe(10);
    expect(html).toContain("2 more spools are not listed.");
  });

  it("with no price at all there is no price table, only the sentence", () => {
    const html = stock([spool({ price: null })], steady("PLA", 300), "en");
    expect(html).toContain("No spool has a known price per gram yet.");
    expect(html).not.toContain("Priced spools");
  });

  it("a long price list says how many filaments it leaves out, and a spool of another currency is counted under it", () => {
    const rows = [];
    for (let i = 1; i <= 22; i += 1) rows.push(spool({ profileId: i, profileLabel: `Brand ${String(i).padStart(2, "0")}` }));
    rows.push(spool({ profileId: 1, currency: "EUR" }));
    const html = stock(rows, steady("PLA", 300), "en");
    expect(html).toContain("2 more filaments are not listed (20 are shown)");
    expect(html).toContain("1 spool was bought in another currency: it is not in these prices");
  });
});

describe("the discarded spools by month", () => {
  // 500 g left of 1000 g bought for 6000: 3000 lost
  const gone = (discardedAt: string | null, over: Partial<StockRow> = {}) =>
    spool({ status: "discarded", discardedAt, stockG: 0, remainingG: 500, remainingOrigin: "measured", ...over });

  it("has a line per month, the unknown month named, and a wide first column", () => {
    const html = stock([gone(null), gone("2026-07-10")], [], "en");
    expect(cellsOf(html, "July 2026")).toEqual(["July 2026", "1", "500 g", expect.stringMatching(/^HUF\s3,000$/)]);
    expect(cellsOf(html, "no date")[1]).toBe("1");
    expect(html.indexOf("July 2026")).toBeLessThan(html.indexOf("no date"));
    expect(html).toContain("Discarded spools by month");
    expect(html).toMatch(/<td class="min-w-\[10rem\]">July 2026</);
  });

  it("shows a dash for a month of unknown value, and counts the unknown ones under a partly known value", () => {
    const rows = [gone("2026-07-10", { price: null }), gone("2026-08-10"), gone("2026-08-11", { price: null })];
    const html = stock(rows, [], "hu");
    expect(cellsOf(html, "2026. július")[3]).toBe("—");
    expect(cellsOf(html, "2026. augusztus")[3]).toMatch(/^3\s?000\sFt1 tekercs értéke ismeretlen$/);
  });

  it("shows a dash for unknown grams, and renders an imported date with no such month as no date", () => {
    const html = stock([gone("2026-07-10", { remainingG: null }), gone("2026-13-01")], [], "en");
    expect(cellsOf(html, "July 2026")).toEqual(["July 2026", "1", "—", "—"]);
    expect(cellsOf(html, "no date")[2]).toBe("500 g");
  });

  it("is not there without a discarded spool", () => {
    expect(stock([spool()], [], "en")).not.toContain("Discarded spools by month");
  });
});

describe("the forecast section", () => {
  it("with too little history: one sentence and no number but the months needed", () => {
    for (const [locale, text] of [
      ["hu", "Még nincs elég adat az előrejelzéshez (3 hónap kell)."],
      ["en", "Not enough data for a forecast yet (3 months of use are needed)."],
    ] as const) {
      const html = forecast([spool()], [g("PLA", "2026-10", 300), g("PLA", "2026-11", 300)], locale);
      expect(html).toContain(text);
      expect(html).not.toContain("<table");
      expect(html).not.toContain("<td");
      expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\d[\d\s]*\s(g|HUF|Ft)\b/);
    }
  });

  it("the scenarios are rounded and shown as a band, marked as an estimate, with the assumptions beside them", () => {
    const html = forecast([spool({ price: 5000 })], steady("PLA", 1234), "en");
    expect(html).toContain('id="costs-forecast"');
    // expected use is 1234 g a month: rounded to two digits, 1200 g; three months 3700 g; cost at 5 per g, 18 500 -> 19 000
    expect(html).toMatch(/band: about 1\.2 kg\./);
    expect(html).toMatch(/<td[^>]*>about 3\.7 kg</);
    expect(html).toMatch(/about HUF\s19,000/);
    expect(html).not.toContain("1,234");
    expect(html).not.toContain("3,702");
    expect(html).toContain("Assumptions");
    expect(html).toContain("not a purchase advice");
    expect(html).toContain("The running month is in no average");
    expect(html).toContain("does not say when to buy");
  });

  it("a band shows both ends when the long average differs, and one figure when they round alike", () => {
    // six complete months: the last three at 300, the three before at 500: band 300 - 400
    const use = [g("PLA", "2026-06", 500), g("PLA", "2026-07", 500), g("PLA", "2026-08", 500), ...steady("PLA", 300)];
    const html = forecast([spool()], use, "en");
    expect(html).toMatch(/band: about 300\s?g - 400\s?g\./);
    const flat = forecast([spool()], steady("PLA", 300), "en");
    expect(flat).toMatch(/band: about 300\s?g\./);
  });

  it("a material with no replacement price has a dash for its cost, and the total cost is unknown with the reason", () => {
    const rows = [spool({ price: 5000 }), spool({ materialFamily: "PETG", profileId: 2, price: null })];
    const html = forecast(rows, [...steady("PLA", 300), ...steady("PETG", 200)], "hu");
    expect(cellsOf(html, "PETG")[3]).toBe("—");
    expect(cellsOf(html, "PETG")[4]).toBe("—");
    expect(cellsOf(html, "PLA")[3]).toMatch(/^kb\. /);
    expect(html).toContain("1 anyagnak nincs pótlási ára (PETG): az összes költség ismeretlen.");
    // the total cost of every scenario is a dash while one material has no price
    for (const label of ["Alsó", "Várható", "Óvatos"]) expect(cellsOf(html, `<span[^>]*>${label}`)[3]).toBe("—");
  });

  it("a material with too little history is named as left out of the totals", () => {
    const rows = [spool(), spool({ materialFamily: "PETG", profileId: 2 })];
    const html = forecast(rows, [...steady("PLA", 300), g("PETG", "2026-11", 100)], "en");
    expect(html).toContain("1 material has less than 3 complete months of use and is left out of the totals (PETG)");
    expect(html).toContain("the totals can be higher");
  });

  it("while a material has no price, the others' cost is given as a floor, and the cell stays a dash", () => {
    const rows = [spool({ price: 5000 }), spool({ materialFamily: "PETG", profileId: 2, price: null })];
    const use = [...steady("PLA", 300), ...steady("PETG", 200)];
    const hu = forecast(rows, use, "hu");
    expect(hu).toContain("Az ismert árú anyagok költsége önmagában legalább");
    expect(hu).toMatch(/kb\. 4\D?500\D+Ft a következő 3 hónapban/);
    expect(forecast(rows, use, "en")).toMatch(/at least about HUF\s4,500 over the next 3 months/);
    // no floor line when every price is known
    expect(forecast([spool({ price: 5000 })], steady("PLA", 300), "en")).not.toContain("at least");
  });

  it("the price table names the currency in its headers", () => {
    const html = stock([spool()], [], "en");
    expect(html).toContain("Lowest, HUF/g");
    expect(html).toContain("Average, HUF/g");
    expect(stock([spool()], [], "hu")).toContain("Legutóbbi, HUF/g");
  });

  it("a forecast with every price known and every material long enough has no note about prices or short history", () => {
    const html = forecast([spool({ price: 5000 })], steady("PLA", 300), "en");
    expect(html).not.toContain("no replacement price");
    expect(html).not.toContain("complete months of use and");
    expect(html).not.toContain("—");
  });

  it("the grams of the running month stand on their own line, named by the month", () => {
    const use = [...steady("PLA", 300), g("PLA", "2026-12", 120)];
    expect(forecast([spool()], use, "en")).toContain("December 2026 so far: 120 g");
    expect(forecast([spool()], use, "hu")).toContain("2026. december eddig: 120 g");
  });

  it("the replacement price carries its basis, and nothing breaks letter by letter", () => {
    for (const locale of ["hu", "en"] as const) {
      const html = forecast([spool({ price: 5000 })], steady("PLA", 300), locale);
      expect(html).toContain(locale === "hu" ? "az utolsó 1 vásárlásból" : "from 1 purchase");
      expect(html).not.toContain("overflow-wrap");
      expect(html).not.toContain("break-all");
      expect(html).toContain("min-w-[10rem]");
    }
  });
});
