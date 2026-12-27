import { describe, expect, it } from "vitest";
import { allUnknown, buildCostsView, COLOR_LINES, makerLine, MAX_MONTHS, profileChoices, TOP_PRINTS } from "@/server/costs/view";
import { hrefOf, lastDayOf, parseParams, windowOf } from "@/server/costs/params";
import type { UsageRow } from "@/server/stats/usage";

// The cost statistics page: its pure view (the sections, the sums and the order) and its address (the filters). Every number
// here is worked out by hand from the rows.

let eventNo = 0;

/** The months of the page for the tests: from the first data month to February 2026. */
const RANGE = { startMonth: null, endMonth: "2026-02" };

function row(over: Partial<UsageRow> & { printId: number; grams: number }): UsageRow {
  eventNo += 1;
  const at = over.at ?? "2026-03-10";
  return {
    eventId: eventNo,
    at,
    month: at.slice(0, 7),
    printFailed: false,
    wasteShare: over.printFailed ? 1 : 0,
    failReason: null,
    printName: "Part",
    printProject: null,
    printerProfileId: null,
    spoolId: 1,
    profileId: 1,
    materialFamily: "PLA",
    manufacturer: "TestCo",
    productName: "Test PLA",
    colorName: "Black",
    colorHex: "#000000",
    costAmount: null,
    costCurrency: null,
    isDemo: false,
    ...over,
  };
}

const huf = (amount: number) => ({ costAmount: amount, costCurrency: "HUF" });

describe("the choices of the filament filter", () => {
  const use = (profileId: number, over: Partial<UsageRow> = {}) => row({ printId: 1, grams: 10, profileId, ...over });
  const skus = (entries: [number, string | null][] = []) => new Map(entries);

  it("names two colours of one product apart, with the label of the filament table, once per profile", () => {
    const rows = [use(2, { colorName: "White" }), use(1), use(1)];
    const choices = profileChoices(
      rows,
      skus([
        [1, "A-BK"],
        [2, "A-WH"],
      ]),
    );
    expect(choices).toEqual([
      [1, "TestCo Test PLA · Black"],
      [2, "TestCo Test PLA · White"],
    ]);
    expect(choices.map(([, label]) => label)).toEqual(
      buildCostsView(rows, "HUF", RANGE)
        .byColor.lines.map((l) => l.label)
        .sort(),
    );
  });

  it("leaves the colour out when there is none", () => {
    expect(profileChoices([use(1, { colorName: null })], skus())).toEqual([[1, "TestCo Test PLA"]]);
  });

  it("adds the SKU to labels that would read the same, and only to those", () => {
    const rows = [use(1), use(2), use(3, { colorName: "Red" })];
    expect(
      profileChoices(
        rows,
        skus([
          [1, "A-1"],
          [2, " A-2 "],
          [3, "A-3"],
        ]),
      ),
    ).toEqual([
      [1, "TestCo Test PLA · Black (A-1)"],
      [2, "TestCo Test PLA · Black (A-2)"],
      [3, "TestCo Test PLA · Red"],
    ]);
  });

  it("falls back to the profile number when there is no SKU", () => {
    expect(profileChoices([use(7), use(4)], skus([[7, "  "]]))).toEqual([
      [4, "TestCo Test PLA · Black (#4)"],
      [7, "TestCo Test PLA · Black (#7)"],
    ]);
  });

  it("adds the number after a SKU that the two share", () => {
    expect(
      profileChoices(
        [use(1), use(2)],
        skus([
          [1, "SAME"],
          [2, "SAME"],
        ]),
      ),
    ).toEqual([
      [1, "TestCo Test PLA · Black (SAME) (#1)"],
      [2, "TestCo Test PLA · Black (SAME) (#2)"],
    ]);
  });

  it("needs no number where only one of the two has a SKU", () => {
    expect(profileChoices([use(1), use(2)], skus([[2, "B-2"]]))).toEqual([
      [1, "TestCo Test PLA · Black"],
      [2, "TestCo Test PLA · Black (B-2)"],
    ]);
  });
});

describe("the view: the sums agree with each other", () => {
  const rows: UsageRow[] = [
    row({ printId: 1, at: "2026-01-31", materialFamily: "PLA", grams: 100, ...huf(100) }),
    row({ printId: 2, at: "2026-02-01", materialFamily: "PETG", grams: 50, ...huf(90) }),
    row({ printId: 2, at: "2026-02-01", materialFamily: "PETG", grams: 30, ...huf(0) }),
    row({ printId: 3, at: "2026-02-20", materialFamily: "PLA", grams: 70 }),
  ];
  const v = buildCostsView(rows, "HUF", RANGE);

  it("the months, the material lines and the colour lines each add up to the total cost", () => {
    const total = v.summary.costAmount;
    expect(total).toBe(100 + 90 + 0);
    expect(v.months.reduce((a, m) => a + m.summary.costAmount, 0)).toBe(total);
    expect(v.byMaterial.reduce((a, l) => a + l.summary.costAmount, 0)).toBe(total);
    expect(v.byColor.lines.reduce((a, l) => a + l.summary.costAmount, 0)).toBe(total);
  });

  it("the months are in order, the families are the largest cost first", () => {
    expect(v.months.map((m) => m.month)).toEqual(["2026-01", "2026-02"]);
    expect(v.families).toEqual(["PLA", "PETG"]);
    expect(v.byMaterial.map((l) => l.label)).toEqual(["PLA", "PETG"]);
  });

  it("a row with a cost of zero is a known cost, not an unknown one", () => {
    const petg = v.byMaterial.find((l) => l.label === "PETG");
    expect(petg?.summary.costAmount).toBe(90);
    expect(petg?.summary.unknownPrintCount).toBe(0);
    expect(v.summary.unknownPrintCount).toBe(1);
  });

  it("the per-family cell of a month holds its own cost and grams", () => {
    const feb = v.months.find((m) => m.month === "2026-02");
    expect(feb?.families.PETG).toEqual({ costAmount: 90, grams: 80 });
    expect(feb?.families.PLA).toEqual({ costAmount: 0, grams: 70 });
  });

  it("the share of each material line is its cost over the total", () => {
    const pla = v.byMaterial.find((l) => l.label === "PLA");
    expect(pla?.share).toBeCloseTo(100 / 190, 10);
  });
});

describe("the view: colour and filament lines", () => {
  it("lists the largest COLOR_LINES filaments and sums the rest into one other line", () => {
    const rows: UsageRow[] = [];
    for (let i = 1; i <= COLOR_LINES + 2; i += 1) {
      rows.push(row({ printId: i, profileId: i, productName: `P${i}`, grams: i, ...huf(i * 10) }));
    }
    const v = buildCostsView(rows, "HUF", RANGE);
    expect(v.byColor.lines).toHaveLength(COLOR_LINES);
    expect(v.byColor.lines[0].profileId).toBe(COLOR_LINES + 2);
    expect(v.byColor.other?.profiles).toBe(2);
    // the two smallest filaments: 10 Ft and 20 Ft
    expect(v.byColor.other?.summary.costAmount).toBe(30);
    expect(v.byColor.other?.summary.grams).toBe(3);
  });

  it("has no other line when there are no more filaments than the list holds", () => {
    const v = buildCostsView([row({ printId: 1, profileId: 1, grams: 5, ...huf(5) })], "HUF", RANGE);
    expect(v.byColor.other).toBeNull();
    expect(v.byColor.lines[0].label).toBe("TestCo Test PLA · Black");
  });
});

describe("the view: the most expensive prints", () => {
  it("lists the costed prints by cost, the unknown ones last", () => {
    const rows: UsageRow[] = [
      row({ printId: 1, grams: 10, ...huf(10) }),
      row({ printId: 2, grams: 10 }),
      row({ printId: 3, grams: 10, ...huf(30), printFailed: true }),
      row({ printId: 4, grams: 10, ...huf(20) }),
    ];
    const v = buildCostsView(rows, "HUF", RANGE);
    expect(v.topPrints.map((p) => p.printId)).toEqual([3, 4, 1, 2]);
    expect(v.topPrints.map((p) => p.cost)).toEqual([30, 20, 10, null]);
    expect(v.topPrints[0].failed).toBe(true);
  });

  it("a print with a row in another currency has no cost in this one", () => {
    const rows: UsageRow[] = [
      row({ printId: 5, grams: 10, ...huf(10) }),
      row({ printId: 5, grams: 10, costAmount: 4, costCurrency: "EUR" }),
    ];
    const v = buildCostsView(rows, "HUF", RANGE);
    expect(v.topPrints[0]).toMatchObject({ printId: 5, cost: null, grams: 20 });
  });

  it("is capped at TOP_PRINTS", () => {
    const rows: UsageRow[] = [];
    for (let i = 1; i <= TOP_PRINTS + 3; i += 1) rows.push(row({ printId: i, grams: 1, ...huf(i) }));
    expect(buildCostsView(rows, "HUF", RANGE).topPrints).toHaveLength(TOP_PRINTS);
  });
});

describe("the view: the months of the range and the unknown groups", () => {
  it("shows every month of the range, an empty one as a zero row, and the data months outside it", () => {
    const v = buildCostsView([row({ printId: 1, at: "2026-03-05", grams: 10, ...huf(10) })], "HUF", {
      startMonth: "2026-01",
      endMonth: "2026-04",
    });
    expect(v.months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
    const empty = v.months[0];
    expect(empty.summary.rowCount).toBe(0);
    expect(empty.summary.grams).toBe(0);
    expect(empty.families).toEqual({});
  });

  it("a start far in the past is cut to MAX_MONTHS months ending at the end, so the page stays bounded", () => {
    const v = buildCostsView([], "HUF", { startMonth: "0001-01", endMonth: "2026-02" });
    expect(v.months).toHaveLength(MAX_MONTHS);
    expect(v.months[v.months.length - 1].month).toBe("2026-02");
  });

  it("with no start, starts at the first data month and not before it", () => {
    const v = buildCostsView([row({ printId: 1, at: "2026-02-05", grams: 10, ...huf(10) })], "HUF", {
      startMonth: null,
      endMonth: "2026-04",
    });
    expect(v.months.map((m) => m.month)).toEqual(["2026-02", "2026-03", "2026-04"]);
  });

  it("a group with rows and no cost in this currency is unknown; a known zero is not", () => {
    const unknown = buildCostsView([row({ printId: 1, grams: 10 })], "HUF", RANGE).summary;
    expect(allUnknown(unknown)).toBe(true);
    const zero = buildCostsView([row({ printId: 1, grams: 10, ...huf(0) })], "HUF", RANGE).summary;
    expect(allUnknown(zero)).toBe(false);
    const none = buildCostsView([], "HUF", RANGE).summary;
    expect(allUnknown(none)).toBe(false);
    const other = buildCostsView([row({ printId: 1, grams: 10, costAmount: 3, costCurrency: "EUR" })], "HUF", RANGE).summary;
    expect(allUnknown(other)).toBe(true);
  });

  it("the failed summary holds only the failed prints", () => {
    const v = buildCostsView([row({ printId: 1, grams: 10, ...huf(10) }), row({ printId: 2, grams: 5, printFailed: true })], "HUF", RANGE);
    expect(v.failed.printCount).toBe(1);
    expect(allUnknown(v.failed)).toBe(true);
  });
});

describe("the view: the lines per maker", () => {
  const rows: UsageRow[] = [
    // print 1 uses spools of two makers
    row({ printId: 1, manufacturer: "Maker A", grams: 100, ...huf(100) }),
    row({ printId: 1, manufacturer: "Maker B", grams: 40, ...huf(300) }),
    row({ printId: 2, manufacturer: "Maker A", grams: 60, ...huf(60) }),
    row({ printId: 3, manufacturer: "Maker A", grams: 20 }),
    row({ printId: 4, manufacturer: "Maker Unknown", grams: 500 }),
    row({ printId: 5, manufacturer: "Maker Euro", grams: 5, costAmount: 3, costCurrency: "EUR" }),
    row({ printId: 6, manufacturer: "Maker Zero", grams: 9, ...huf(0) }),
  ];
  const v = buildCostsView(rows, "HUF", RANGE);
  const line = (maker: string) => {
    const found = v.byMaker.find((l) => l.label === maker);
    if (!found) throw new Error(`no line for ${maker}`);
    return found;
  };

  it("the grams and the known cost add up to the totals", () => {
    expect(v.byMaker.reduce((a, l) => a + l.summary.grams, 0)).toBe(v.summary.grams);
    expect(v.byMaker.reduce((a, l) => a + l.summary.costAmount, 0)).toBe(v.summary.costAmount);
    expect(v.summary.costAmount).toBe(460);
  });

  it("a print with two makers counts under both, and once in the total", () => {
    expect(line("Maker A").summary.printCount).toBe(3);
    expect(line("Maker B").summary.printCount).toBe(1);
    expect(v.byMaker.reduce((a, l) => a + l.summary.printCount, 0)).toBe(v.summary.printCount + 1);
  });

  it("orders by cost, then by grams, then by name", () => {
    expect(v.byMaker.map((l) => l.label)).toEqual(["Maker B", "Maker A", "Maker Unknown", "Maker Zero", "Maker Euro"]);
    const tied = buildCostsView(
      [
        row({ printId: 1, manufacturer: "Beta", grams: 10, ...huf(5) }),
        row({ printId: 2, manufacturer: "Alpha", grams: 10, ...huf(5) }),
        row({ printId: 3, manufacturer: "Gamma", grams: 30, ...huf(5) }),
      ],
      "HUF",
      RANGE,
    );
    expect(tied.byMaker.map((l) => l.label)).toEqual(["Gamma", "Alpha", "Beta"]);
  });

  it("groups by the exact maker text, as the maker filter does", () => {
    const exact = buildCostsView(
      [row({ printId: 1, manufacturer: "Acme", grams: 1 }), row({ printId: 2, manufacturer: "ACME", grams: 2 })],
      "HUF",
      RANGE,
    );
    expect(exact.byMaker.map((l) => l.key)).toEqual(["ACME", "Acme"]);
  });

  it("answers a maker with no cost in the currency as unknown, not zero", () => {
    for (const maker of ["Maker Unknown", "Maker Euro"]) {
      expect(line(maker).share).toBeNull();
      expect(makerLine(line(maker))).toMatchObject({ costAmount: null, usageRate: null, share: null });
    }
    expect(makerLine(line("Maker Unknown")).unknownPrintCount).toBe(1);
  });

  it("a known zero stays zero, and a partly unknown maker has its known sum and the unknown count", () => {
    expect(makerLine(line("Maker Zero"))).toEqual({
      maker: "Maker Zero",
      grams: 9,
      costAmount: 0,
      usageRate: 0,
      printCount: 1,
      unknownPrintCount: 0,
      share: 0,
    });
    expect(makerLine(line("Maker A"))).toEqual({
      maker: "Maker A",
      grams: 180,
      costAmount: 160,
      usageRate: 1,
      printCount: 3,
      unknownPrintCount: 1,
      share: 160 / 460,
    });
  });

  it("has no line without data", () => {
    expect(buildCostsView([], "HUF", RANGE).byMaker).toEqual([]);
  });
});

describe("the address of the page", () => {
  it("reads the filters from the address and ignores the values it does not know", () => {
    const p = parseParams({ period: "9", outcome: "maybe", from: "2026-1-5", printer: "0", profile: "7", metric: "g" });
    expect(p.period).toBe("12");
    expect(p.outcome).toBe("all");
    expect(p.from).toBe("");
    expect(p.printerProfileId).toBeUndefined();
    expect(p.profileId).toBe(7);
    expect(p.metric).toBe("g");
  });

  it("a date that is not a calendar day is ignored", () => {
    expect(parseParams({ from: "2026-02-31" }).from).toBe("");
    expect(parseParams({ to: "2026-13-01" }).to).toBe("");
    expect(parseParams({ to: "2028-02-29" }).to).toBe("2028-02-29");
  });

  it("the window is the running month and the months before it, or the explicit dates, or nothing for all time", () => {
    const today = "2026-12-15";
    expect(windowOf(parseParams({}), today)).toEqual({ from: "2026-01-01" });
    expect(windowOf(parseParams({ period: "3" }), today)).toEqual({ from: "2026-10-01" });
    expect(windowOf(parseParams({ period: "all" }), today)).toEqual({});
    expect(windowOf(parseParams({ period: "3", from: "2026-02-01", to: "2026-02-28" }), today)).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  it("the link keeps only the filters that differ from the default", () => {
    expect(hrefOf(parseParams({}))).toBe("/costs");
    expect(hrefOf(parseParams({ period: "3", material: "PLA" }))).toBe("/costs?period=3&material=PLA");
    expect(hrefOf(parseParams({}), { metric: "g" })).toBe("/costs?metric=g");
  });

  it("the last day of a month, leap years included", () => {
    expect(lastDayOf("2026-02")).toBe("2026-02-28");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(lastDayOf("2026-12")).toBe("2026-12-31");
  });
});
