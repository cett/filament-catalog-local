// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { TUTTIRIAL } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const L = localizeTuttirial("en");
const TOTAL = TUTTIRIAL.length;

/** A printer with an open frame and no heated chamber: PLA fits ideally, ABS needs a chamber and gets "no". */
const OPEN_PRINTER: Equipment = {
  printer: {
    name: "DEMO Printer",
    maxNozzleC: 260,
    maxBedC: 100,
    enclosed: false,
    heatedChamber: false,
    maxChamberC: null,
    heatedToolheads: 1,
    hardenedNozzle: false,
    buildVolume: null,
  },
  dryer: null,
};
const NO_EQUIPMENT: Equipment = { printer: null, dryer: null };

const nameOf = (id: string) => L.entries.find((e) => e.id === id)!.name;
const headings = () => screen.queryAllByRole("heading", { level: 4 }).map((h) => h.textContent ?? "");
const shownLabel = (shown: number) => t("tut.count", { shown, total: TOTAL });
const renderView = (props: { initialQ?: string; stock?: Record<string, number>; equipment?: Equipment } = {}) =>
  renderLocalized(
    <TuttirialView initialQ={props.initialQ ?? ""} stock={props.stock ?? {}} equipment={props.equipment ?? OPEN_PRINTER} />,
    "en",
  );
/** The filter controls in DOM order: sort, fit, hardened nozzle, chamber. */
const selects = () => screen.getAllByRole("combobox") as HTMLSelectElement[];
const sliders = () => screen.getAllByRole("slider") as HTMLInputElement[];

beforeEach(() => {
  localStorage.clear();
});

describe("the tutorial: the search and the list", () => {
  it("shows all entries with the count of the whole tutorial when nothing is filtered", () => {
    renderView();
    expect(headings()).toHaveLength(TOTAL);
    expect(screen.getByText(shownLabel(TOTAL))).toBeTruthy();
  });

  it("a search keeps only the entries whose text holds every typed word", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "TPU 95a" } });
    const shown = headings();
    expect(shown).toContain(nameOf("tpu-95a"));
    expect(shown).not.toContain(nameOf("abs"));
    expect(shown.length).toBeLessThan(TOTAL);
  });

  it("two words that never occur in the same entry give no result, although each finds entries alone", () => {
    renderView();
    const box = screen.getByPlaceholderText(t("tut.search.placeholder"));
    const hits = (q: string) => {
      fireEvent.change(box, { target: { value: q } });
      return headings().length;
    };
    expect(hits("tpu")).toBeGreaterThan(0);
    expect(hits("polycarbonate")).toBeGreaterThan(0);
    // "every word must match" and not "any word": the combination is empty
    expect(hits("tpu polycarbonate")).toBe(0);
    expect(screen.getByText(t("tut.empty.title"))).toBeTruthy();
  });

  it("a search with no hit shows the empty state and a zero count", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "zz-no-such-material" } });
    expect(headings()).toHaveLength(0);
    expect(screen.getByText(t("tut.empty.title"))).toBeTruthy();
    expect(screen.getByText(shownLabel(0))).toBeTruthy();
  });

  it("the search term from the link fills the box and filters the list on the first render", () => {
    renderView({ initialQ: "PETG" });
    expect((screen.getByPlaceholderText(t("tut.search.placeholder")) as HTMLInputElement).value).toBe("PETG");
    expect(headings()).toContain(nameOf("petg"));
    expect(headings()).not.toContain(nameOf("abs"));
  });

  it("sorting by name lists the entries alphabetically, and sorting by ease puts the easiest first", () => {
    renderView();
    fireEvent.change(selects()[0], { target: { value: "name" } });
    const byName = headings();
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, "en")));

    fireEvent.change(selects()[0], { target: { value: "ease" } });
    const idOf = (name: string) => L.entries.find((e) => e.name === name)!.id;
    const first = TUTTIRIAL.find((e) => e.id === idOf(headings()[0]))!;
    expect(first.r[0]).toBe(Math.max(...TUTTIRIAL.map((e) => e.r[0])));
  });
});

describe("the tutorial: the filters", () => {
  it("a group chip narrows the list to that group and its sub-group chips narrow it again", () => {
    renderView();
    const flexible = L.groups.find((g) => g.id === "flexible")!;
    fireEvent.click(screen.getByRole("button", { name: (n) => n.startsWith(flexible.label) }));
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.group === "flexible").length);

    const sub = TUTTIRIAL.find((e) => e.group === "flexible" && e.id === "tpu-95a")!.sub;
    fireEvent.click(screen.getByRole("button", { name: L.sub(sub) }));
    const expected = TUTTIRIAL.filter((e) => e.sub === sub).map((e) => nameOf(e.id));
    expect(headings().sort()).toEqual(expected.sort());
  });

  it("pressing the active group chip again lifts the group filter", () => {
    renderView();
    const flexible = L.groups.find((g) => g.id === "flexible")!;
    const chip = screen.getByRole("button", { name: (n) => n.startsWith(flexible.label) });
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(headings()).toHaveLength(TOTAL);
  });

  it("the hardened nozzle filter keeps only the entries that need a hardened nozzle, and the plain one the rest", () => {
    renderView();
    fireEvent.change(selects()[2], { target: { value: "yes" } });
    const hardened = TUTTIRIAL.filter((e) => e.hardened);
    expect(hardened.length).toBeGreaterThan(0);
    expect(headings().sort()).toEqual(hardened.map((e) => nameOf(e.id)).sort());

    fireEvent.change(selects()[2], { target: { value: "no" } });
    expect(headings()).toHaveLength(TOTAL - hardened.length);
  });

  it("the chamber filter separates the entries that want a heated chamber from the rest", () => {
    renderView();
    expect(selects()[3].value).toBe(""); // nothing is filtered before the user picks
    fireEvent.change(selects()[3], { target: { value: "heated" } });
    expect(selects()[3].value).toBe("heated");
    const heated = TUTTIRIAL.filter((e) => e.chamberMode === "recommended" || e.chamberMode === "required");
    expect(headings()).toHaveLength(heated.length);
    expect(headings()).toContain(nameOf("abs"));
    expect(headings()).not.toContain(nameOf("pla"));
  });

  it("the printable option hides the entries that do not fit the printer, and a fit level keeps only that level", () => {
    renderView();
    fireEvent.change(selects()[1], { target: { value: "printable" } });
    expect(headings()).toContain(nameOf("pla"));
    expect(headings()).not.toContain(nameOf("abs"));

    fireEvent.change(selects()[1], { target: { value: "no" } });
    expect(headings()).toContain(nameOf("abs"));
    expect(headings()).not.toContain(nameOf("pla"));
  });

  it("the fit filter is disabled until a printer is saved", () => {
    renderView({ equipment: NO_EQUIPMENT });
    expect(selects()[1].disabled).toBe(true);
  });

  it("the nozzle slider hides the entries whose nozzle minimum is above it", () => {
    renderView();
    expect(screen.getByText(t("tut.filter.anyTemp"))).toBeTruthy();
    fireEvent.change(sliders()[0], { target: { value: "200" } });
    expect(screen.getByText("200 °C")).toBeTruthy();
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.nozzle[0] <= 200).length);
  });

  it("the drying slider hides the entries whose drying temperature is above it", () => {
    renderView();
    fireEvent.change(sliders()[1], { target: { value: "45" } });
    expect(screen.getByText("45 °C")).toBeTruthy();
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.dry[0] <= 45).length);
  });

  it("the tag chips keep only the entries that carry every chosen tag", () => {
    renderView();
    const abs = TUTTIRIAL.find((e) => e.id === "abs")!;
    const [first, second] = abs.tags;
    fireEvent.click(screen.getByRole("button", { name: L.tag(first) }));
    expect(headings()).toHaveLength(TUTTIRIAL.filter((e) => e.tags.includes(first)).length);

    fireEvent.click(screen.getByRole("button", { name: L.tag(second) }));
    const both = TUTTIRIAL.filter((e) => e.tags.includes(first) && e.tags.includes(second));
    expect(headings()).toHaveLength(both.length);
    expect(screen.getByRole("button", { name: L.tag(first), pressed: true })).toBeTruthy();
  });

  it("the in-stock checkbox keeps the entries whose family is in stock, and the card links to the stock", () => {
    renderView({ stock: { PLA: 2 } });
    fireEvent.click(screen.getByRole("checkbox", { name: t("tut.filter.onlyStock") }));
    const plaFamily = TUTTIRIAL.filter((e) => e.family === "PLA");
    expect(headings().sort()).toEqual(plaFamily.map((e) => nameOf(e.id)).sort());
    const card = document.getElementById("pla")!;
    const link = within(card).getByRole("link", { name: t("tut.card.inStock", { count: 2, family: "PLA" }) });
    expect(link.getAttribute("href")).toBe("/catalog?family=PLA&status=instock");
  });

  it("the clear button resets the search and the filters but keeps the chosen sort", () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "pla" } });
    fireEvent.change(selects()[0], { target: { value: "name" } });
    fireEvent.change(sliders()[0], { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: t("catalog.filter.clear", { count: 2 }) }));
    expect((screen.getByPlaceholderText(t("tut.search.placeholder")) as HTMLInputElement).value).toBe("");
    expect(headings()).toHaveLength(TOTAL);
    expect(selects()[0].value).toBe("name");
  });

  it("the clear button puts the fit, nozzle and chamber selects back to their empty choice", () => {
    renderView();
    expect(selects().map((s) => s.value)).toEqual(["group", "", "", ""]);
    fireEvent.change(selects()[1], { target: { value: "printable" } });
    fireEvent.change(selects()[2], { target: { value: "yes" } });
    fireEvent.change(selects()[3], { target: { value: "heated" } });
    expect(selects().map((s) => s.value)).toEqual(["group", "printable", "yes", "heated"]);
    fireEvent.click(screen.getByRole("button", { name: t("catalog.filter.clear", { count: 3 }) }));
    expect(selects().map((s) => s.value)).toEqual(["group", "", "", ""]);
  });

  it("the clear button is not shown while no filter is set", () => {
    renderView();
    expect(screen.queryByRole("button", { name: t("catalog.filter.clear", { count: 1 }) })).toBeNull();
  });
});

const card = (id: string) => document.getElementById(id) as HTMLElement;
/** The "set up the printer" banner: a div with role status (the slider outputs also have the implicit status role). */
const banner = () => screen.queryAllByRole("status").find((el) => el.tagName === "DIV") ?? null;
/** Presses the details toggle at the foot of a card: "details" while closed, "close" while open (the header button carries the name and the summary). */
const toggleDetails = (id: string) => {
  const inCard = within(card(id));
  const toggle = inCard.queryByRole("button", { name: t("tut.card.details") }) ?? inCard.getByRole("button", { name: t("tut.card.close") });
  fireEvent.click(toggle);
};
const useCaseOf = (id: string) => L.entries.find((e) => e.id === id)!.uses[0];

describe("the tutorial: the remaining sort orders and the all-groups chip", () => {
  const idOfName = (name: string) => L.entries.find((e) => e.name === name)!.id;
  const entryOfFirst = () => TUTTIRIAL.find((e) => e.id === idOfName(headings()[0]))!;

  it.each([
    ["strength", (e: (typeof TUTTIRIAL)[number]) => e.r[1], "max"],
    ["heat", (e: (typeof TUTTIRIAL)[number]) => e.r[2], "max"],
    ["flex", (e: (typeof TUTTIRIAL)[number]) => e.r[3], "max"],
    ["nozzle", (e: (typeof TUTTIRIAL)[number]) => e.nozzle[0], "min"],
    ["dry", (e: (typeof TUTTIRIAL)[number]) => e.dry[0], "min"],
  ] as const)("sorting by %s puts the entry with the extreme value of that column first", (key, value, end) => {
    renderView();
    fireEvent.change(selects()[0], { target: { value: key } });
    const best = end === "max" ? Math.max(...TUTTIRIAL.map(value)) : Math.min(...TUTTIRIAL.map(value));
    expect(value(entryOfFirst())).toBe(best);
  });

  it("sorting by fit lists the entries that fit the printer first and the ones that do not fit last", () => {
    renderView();
    fireEvent.change(selects()[0], { target: { value: "fit" } });
    expect(within(card(entryOfFirst().id)).getByText(t("fit.label.ideal"))).toBeTruthy();
    const names = headings();
    expect(within(card(idOfName(names[names.length - 1]))).getByText(t("fit.label.no"))).toBeTruthy();
  });

  it("the all-groups chip lifts the group and the sub-group together", () => {
    renderView();
    const flexible = L.groups.find((g) => g.id === "flexible")!;
    fireEvent.click(screen.getByRole("button", { name: (n) => n.startsWith(flexible.label) }));
    const sub = TUTTIRIAL.find((e) => e.group === "flexible")!.sub;
    fireEvent.click(screen.getByRole("button", { name: L.sub(sub) }));
    expect(headings().length).toBeLessThan(TOTAL);

    fireEvent.click(screen.getByRole("button", { name: t("tut.group.all") }));
    expect(headings()).toHaveLength(TOTAL);
    expect(screen.getByRole("button", { name: t("tut.group.all"), pressed: true })).toBeTruthy();
  });
});

describe("the tutorial: the edge cases of the filters and the cards", () => {
  it("the chamber filter set to none keeps the entries that need no chamber", () => {
    renderView();
    fireEvent.change(selects()[3], { target: { value: "none" } });
    const none = TUTTIRIAL.filter((e) => e.chamberMode === "open" || e.chamberMode === "off");
    expect(headings()).toHaveLength(none.length);
    expect(headings()).toContain(nameOf("pla"));
    expect(headings()).not.toContain(nameOf("abs"));
  });

  it("pressing the chosen sub-group chip again lifts the sub-group filter", () => {
    renderView();
    const sub = TUTTIRIAL.find((e) => e.id === "pla")!.sub;
    const chip = screen.getByRole("button", { name: L.sub(sub) });
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(headings()).toHaveLength(TOTAL);
  });

  it("pressing a chosen tag chip again removes that tag from the filter", () => {
    renderView();
    const tag = TUTTIRIAL.find((e) => e.id === "abs")!.tags[0];
    const chip = screen.getByRole("button", { name: L.tag(tag) });
    fireEvent.click(chip);
    expect(headings().length).toBeLessThan(TOTAL);
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(headings()).toHaveLength(TOTAL);
  });

  it("the table shows no fit verdict while no printer is saved", () => {
    renderView({ equipment: NO_EQUIPMENT });
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    // scoped to the table: the fit filter's options carry the same labels
    const table = within(document.querySelector("table") as HTMLElement);
    expect(table.queryByText(t("fit.label.ideal"))).toBeNull();
    expect(table.queryByText(t("fit.label.no"))).toBeNull();
    expect(table.getAllByText(String.fromCharCode(8212)).length).toBeGreaterThan(0);
  });

  it("an entry with no requirements shows no why-box, and an entry with no drying time says so", () => {
    renderView();
    toggleDetails("cleaning");
    expect(within(card("cleaning")).queryByText(t("fit.why"))).toBeNull();
    expect(within(card("cleaning")).getByText(t("tut.param.dryNone"))).toBeTruthy();
  });

  it("a heated chamber with a known maximum shows that maximum on the printer card", () => {
    renderView({
      equipment: {
        printer: {
          name: "DEMO Heated",
          maxNozzleC: 320,
          maxBedC: 120,
          enclosed: true,
          heatedChamber: true,
          maxChamberC: 65,
          heatedToolheads: 1,
          hardenedNozzle: true,
          buildVolume: null,
        },
        dryer: null,
      },
    });
    const panel = screen.getByRole("heading", { level: 2, name: "DEMO Heated" }).closest(".card") as HTMLElement;
    expect(within(panel).getByText("65 °C")).toBeTruthy();
  });

  it("sorting by fit without a printer orders the entries by ease, since none has a verdict", () => {
    renderView({ equipment: NO_EQUIPMENT });
    fireEvent.change(selects()[0], { target: { value: "fit" } });
    const first = TUTTIRIAL.find((e) => e.id === L.entries.find((x) => x.name === headings()[0])!.id)!;
    expect(first.r[0]).toBe(Math.max(...TUTTIRIAL.map((e) => e.r[0])));
  });

  it("a dryer with a known minimum and no maximum shows the open end as a question mark", () => {
    renderView({
      equipment: {
        printer: OPEN_PRINTER.printer,
        dryer: { name: "DEMO Dryer Open", minC: 35, maxC: null, zones: null, capacitySpools: null, powerW: null },
      },
    });
    const panel = screen.getByRole("heading", { level: 2, name: "DEMO Dryer Open" }).closest(".card") as HTMLElement;
    expect(within(panel).getByText("35–? °C")).toBeTruthy();
  });

  it("a heated chamber with no known maximum shows the active label, not a missing number", () => {
    renderView({
      equipment: {
        printer: {
          name: "DEMO Heated Unknown",
          maxNozzleC: 320,
          maxBedC: 120,
          enclosed: true,
          heatedChamber: true,
          maxChamberC: null,
          heatedToolheads: 1,
          hardenedNozzle: true,
          buildVolume: null,
        },
        dryer: null,
      },
    });
    const panel = screen.getByRole("heading", { level: 2, name: "DEMO Heated Unknown" }).closest(".card") as HTMLElement;
    expect(within(panel).getByText(t("tut.equipment.chamber.active"))).toBeTruthy();
    expect(within(panel).queryByText("null °C")).toBeNull();
  });

  it("an unknown printer nozzle maximum is marked as unknown, and an unnamed dryer is labelled as such", () => {
    renderView({
      equipment: {
        printer: {
          name: "DEMO Partial",
          maxNozzleC: null,
          maxBedC: 100,
          enclosed: false,
          heatedChamber: false,
          maxChamberC: null,
          heatedToolheads: null,
          hardenedNozzle: null,
          buildVolume: null,
        },
        dryer: { name: null, minC: null, maxC: 60, zones: null, capacitySpools: null, powerW: null },
      },
    });
    const printerPanel = screen.getByRole("heading", { level: 2, name: "DEMO Partial" }).closest(".card") as HTMLElement;
    expect(within(printerPanel).getAllByText(t("fit.unknownMark")).length).toBeGreaterThan(0);
    const dryerPanel = screen.getByRole("heading", { level: 2, name: t("tut.equipment.unnamed") }).closest(".card") as HTMLElement;
    expect(within(dryerPanel).getByText("?–60 °C")).toBeTruthy();
    expect(within(dryerPanel).getAllByText(t("fit.unknownMark")).length).toBe(3);
  });
});

describe("the tutorial: the cards and their details", () => {
  it("a card shows the summary and the nozzle, bed and drying values of the entry", () => {
    renderView();
    const pla = card("pla");
    const entry = L.entries.find((e) => e.id === "pla")!;
    expect(within(pla).getByText(entry.summary)).toBeTruthy();
    expect(within(pla).getByText("190–230 °C")).toBeTruthy();
    expect(within(pla).getByText("45–65 °C")).toBeTruthy();
    expect(within(pla).getByText("50 °C · 4–6 h")).toBeTruthy();
  });

  it("the details open the use cases and the print tips, and close again", () => {
    renderView();
    expect(within(card("pla")).queryByText(useCaseOf("pla"))).toBeNull();
    toggleDetails("pla");
    expect(within(card("pla")).getByText(useCaseOf("pla"))).toBeTruthy();
    expect(within(card("pla")).getByText(L.entries.find((e) => e.id === "pla")!.printTips)).toBeTruthy();
    toggleDetails("pla");
    expect(within(card("pla")).queryByText(useCaseOf("pla"))).toBeNull();
  });

  it("opening one card closes the card that was open", () => {
    renderView();
    toggleDetails("pla");
    toggleDetails("petg");
    expect(within(card("pla")).queryByText(useCaseOf("pla"))).toBeNull();
    expect(within(card("petg")).getByText(useCaseOf("petg"))).toBeTruthy();
  });

  it("the fit badge gives the verdict for the saved printer", () => {
    renderView();
    expect(within(card("pla")).getByText(t("fit.label.ideal"))).toBeTruthy();
    expect(within(card("abs")).getByText(t("fit.label.no"))).toBeTruthy();
  });

  it("the why-box explains the verdict with the reason that decides it", () => {
    renderView();
    toggleDetails("abs");
    expect(within(card("abs")).getByText(t("fit.why"))).toBeTruthy();
    expect(within(card("abs")).getByText(t("fit.reason.chamber.open.required"))).toBeTruthy();
  });

  it("without a saved printer the card asks for one and shows no verdict", () => {
    renderView({ equipment: NO_EQUIPMENT });
    toggleDetails("pla");
    expect(within(card("pla")).getByText(t("tut.fit.noPrinter"))).toBeTruthy();
    expect(within(card("pla")).queryByText(t("fit.label.ideal"))).toBeNull();
  });

  it("a printer value that is not saved is marked as unknown in the why-box", () => {
    renderView({
      equipment: {
        printer: {
          name: null,
          maxNozzleC: 260,
          maxBedC: 100,
          enclosed: null,
          heatedChamber: null,
          maxChamberC: null,
          heatedToolheads: null,
          hardenedNozzle: null,
          buildVolume: null,
        },
        dryer: null,
      },
    });
    toggleDetails("abs");
    expect(within(card("abs")).getAllByText(t("fit.unknownMark")).length).toBeGreaterThan(0);
  });

  it("the dryer warning names the drying temperature the dryer cannot reach", () => {
    renderView({
      equipment: {
        printer: OPEN_PRINTER.printer,
        dryer: { name: "DEMO Dryer", minC: 30, maxC: 45, zones: 1, capacitySpools: 1, powerW: 100 },
      },
    });
    toggleDetails("pla");
    expect(within(card("pla")).getByText(`⚠ ${t("fit.reason.dryer.tooCool", { need: 50, max: 45 })}`)).toBeTruthy();
  });

  it("the ratings show each of the five points as dots with a label", () => {
    renderView();
    toggleDetails("pla");
    const label = L.ratingLabels[0];
    expect(within(card("pla")).getByRole("img", { name: t("tut.dots.aria", { label, n: 5 }) })).toBeTruthy();
  });

  it("the rules panel lists the general rules of the tutorial", () => {
    renderView();
    expect(screen.getByText(t("tut.rules.title"))).toBeTruthy();
    expect(screen.getByText(L.rules[0].title)).toBeTruthy();
  });

  it("the family and search links in the details point at the catalog, by the family and by the name", () => {
    // PA6 is used because its family ("PA/Nylon") differs from its name, so the two links cannot be confused
    renderView();
    toggleDetails("pa6");
    expect(
      within(card("pa6"))
        .getByRole("link", { name: t("tut.card.ownFamily", { family: "PA/Nylon" }) })
        .getAttribute("href"),
    ).toBe("/catalog?family=PA%2FNylon");
    expect(
      within(card("pa6"))
        .getByRole("link", { name: t("tut.card.searchStock") })
        .getAttribute("href"),
    ).toBe("/catalog?q=PA6");
  });
});

describe("the tutorial: the table view", () => {
  it("the table lists the verdict and the stock of each entry", () => {
    renderView({ stock: { PLA: 2 } });
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    expect(screen.getByRole("columnheader", { name: t("tut.col.filament") })).toBeTruthy();
    const plaRow = screen.getByText(nameOf("pla")).closest("tr") as HTMLElement;
    expect(within(plaRow).getByText(t("fit.label.ideal"))).toBeTruthy();
    expect(within(plaRow).getByText(t("common.spools", { count: 2 }))).toBeTruthy();
    const absRow = screen.getByText(nameOf("abs")).closest("tr") as HTMLElement;
    expect(within(absRow).getByText(t("fit.label.no"))).toBeTruthy();
  });

  it("a row shows at most the first two aliases of its entry", () => {
    const many = L.entries.find((e) => e.aliases.length >= 3);
    expect(many, "the tutorial data has an entry with three or more aliases").toBeTruthy();
    renderView();
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    const row = screen.getByText(many!.name, { selector: "span.font-medium" }).closest("tr") as HTMLElement;
    const aliases = row.querySelector("span.block") as HTMLElement;
    expect(aliases.textContent).toBe(many!.aliases.slice(0, 2).join(", "));
    expect(aliases.textContent).not.toContain(many!.aliases[2]);
  });

  it("a row opens the card of its entry in the cards view, with the search filled by its name", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    fireEvent.click(screen.getByText(nameOf("pla")));
    expect(screen.getByRole("button", { name: t("catalog.view.cards"), pressed: true })).toBeTruthy();
    expect((screen.getByPlaceholderText(t("tut.search.placeholder")) as HTMLInputElement).value).toBe(nameOf("pla"));
    expect(within(card("pla")).getByText(useCaseOf("pla"))).toBeTruthy();
  });

  it("switching the view is not a filter, so no clear button appears for it", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    expect(screen.queryByRole("button", { name: t("catalog.filter.clear", { count: 1 }) })).toBeNull();
  });
});

describe("the tutorial: the remembered view and sort", () => {
  const KEY = "tuttirial-prefs";
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("the view and the sort saved on an earlier visit are restored", () => {
    localStorage.setItem(KEY, JSON.stringify({ view: "table", sort: "name" }));
    renderView();
    expect(screen.getByRole("button", { name: t("catalog.view.table"), pressed: true })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: t("tut.col.filament") })).toBeTruthy();
    expect(selects()[0].value).toBe("name");
  });

  it("changing the view or the sort saves the choice", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    fireEvent.change(selects()[0], { target: { value: "ease" } });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ view: "table", sort: "ease" });
  });

  it("a saved sort the tutorial does not know is ignored and the default sort is used", () => {
    localStorage.setItem(KEY, JSON.stringify({ view: "cards", sort: "no-such-sort" }));
    renderView();
    expect(selects()[0].value).toBe("group");
    // the default sort keeps the group sections; an unknown sort would drop them
    expect(screen.getByRole("heading", { level: 2, name: L.groups[0].label })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("catalog.view.cards"), pressed: true })).toBeTruthy();
  });

  it("a saved value that is not valid JSON is ignored and the page still opens", () => {
    localStorage.setItem(KEY, "{not json");
    renderView();
    expect(headings()).toHaveLength(TOTAL);
    expect(screen.getByRole("button", { name: t("catalog.view.cards"), pressed: true })).toBeTruthy();
  });

  it("a blocked storage does not stop the page from filtering or switching the view", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    renderView();
    fireEvent.click(screen.getByRole("button", { name: t("catalog.view.table") }));
    expect(screen.getByRole("columnheader", { name: t("tut.col.filament") })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(t("tut.search.placeholder")), { target: { value: "PETG" } });
    // the table view has no card headings: the entry is found by its row
    expect(screen.getByText(nameOf("petg"))).toBeTruthy();
    expect(screen.queryByText(nameOf("abs"))).toBeNull();
  });
});

describe("the tutorial: the language of the texts", () => {
  it("the entry texts follow the language of the page", () => {
    const hu = TUTTIRIAL.find((e) => e.id === "pla")!.summary;
    const { unmount } = renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={OPEN_PRINTER} />, "hu");
    expect(screen.getByText(hu)).toBeTruthy();
    unmount();

    renderView();
    expect(screen.getByText(L.entries.find((e) => e.id === "pla")!.summary)).toBeTruthy();
    expect(screen.queryByText(hu)).toBeNull();
  });
});

describe("the tutorial: the saved printer and dryer", () => {
  it("the printer card shows the saved temperatures and the chamber kind", () => {
    renderView();
    const heading = screen.getByRole("heading", { level: 2, name: "DEMO Printer" });
    const panel = heading.closest(".card") as HTMLElement;
    expect(within(panel).getByText("260 °C")).toBeTruthy();
    expect(within(panel).getByText("100 °C")).toBeTruthy();
    expect(within(panel).getByText(t("tut.equipment.chamber.open"))).toBeTruthy();
  });

  it("the dryer card shows the saved power and marks the values that are not saved", () => {
    renderView({
      equipment: {
        printer: OPEN_PRINTER.printer,
        dryer: { name: "DEMO Dryer", minC: null, maxC: null, zones: 2, capacitySpools: null, powerW: 120 },
      },
    });
    const heading = screen.getByRole("heading", { level: 2, name: "DEMO Dryer" });
    const panel = heading.closest(".card") as HTMLElement;
    expect(within(panel).getByText("120 W")).toBeTruthy();
    expect(within(panel).getByText("2")).toBeTruthy();
    expect(within(panel).getAllByText(t("fit.unknownMark")).length).toBe(2);
  });

  it("without a saved printer or dryer both cards ask for the setup, and the banner links to the equipment page", () => {
    renderView({ equipment: NO_EQUIPMENT });
    expect(screen.getByText(t("tut.equipment.setupPrinter"))).toBeTruthy();
    expect(screen.getByText(t("tut.equipment.setupDryer"))).toBeTruthy();
    expect(within(banner()!).getByRole("link").getAttribute("href")).toBe("/equipment");
  });

  it("the banner is gone once a printer is saved", () => {
    renderView();
    expect(banner()).toBeNull();
  });
});
