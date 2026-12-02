// @vitest-environment jsdom
// Markup pin of src/components/tuttirial-view.tsx, written on the code BEFORE the view is cut into the files of
// src/components/tuttirial/. Written once by UPDATE_GOLDEN=1 and never edited: `tuttirial-*.html` files are added, never changed.
// The view had behaviour cells (tests/ui-tuttirial-view.test.tsx) but no markup pin; the markup is what must stay equal when
// the file is split.
//
// Every golden is `container.innerHTML` (or, for an open card, the `outerHTML` of that card) after fixed interactions, in jsdom.
// localStorage is cleared before each cell, so the remembered view and sort never leak between them. The tutorial data is the
// repository's own (src/data/tuttirial.ts), so a change of the data turns these goldens red on purpose.
//
// Scenarios: hu and en without a printer (the banner, no fit badges); a printer without and with a heated chamber and a hardened
// nozzle; the cards view grouped (the default sort) and not grouped (a non-group sort); the table view; the empty result; one
// open card in each of the four fit states, one for a printer with unsaved temperatures (the unknown mark); the start from a link (`initialQ`, the autoFocus attribute) and a query with
// accents typed without them (the `fold`); each group chip on, a sub chip on, the tag row with two tags on; the in-stock filter;
// the fit filter set to one level; the nozzle and drying sliders moved; a printer with a known and with an unknown chamber maximum.
// Mutants (one per class string and per attribute of the view: a class changed, an attribute added): every one turns a golden
// red except an extra `open` prop on EntryCard, which the component does not forward to the markup (equivalent).
import fs from "node:fs";
import path from "node:path";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TuttirialView } from "@/components/tuttirial-view";
import { TUTTIRIAL, requirementsOf } from "@/data/tuttirial";
import { localizeTuttirial } from "@/data/tuttirial-i18n";
import { tFor, type Locale } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { computeFit } from "@/lib/fit";
import { renderLocalized } from "../ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));

const GOLDEN_DIR = import.meta.dirname;
const UPDATE = process.env.UPDATE_GOLDEN === "1";

/** Byte compare with the stored file; on a difference the message shows where, not a 300 kB diff. */
function pin(name: string, html: string): void {
  const file = path.join(GOLDEN_DIR, `tuttirial-${name}.html`);
  if (UPDATE) {
    fs.writeFileSync(file, html, "utf8");
    return;
  }
  const expected = fs.readFileSync(file, "utf8");
  if (html === expected) return;
  let i = 0;
  while (i < html.length && i < expected.length && html[i] === expected[i]) i++;
  const around = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 80), i + 120));
  expect.fail(
    `${name}: differs from its golden at offset ${i} (lengths ${html.length} vs ${expected.length})\n actual: ${around(html)}\n golden: ${around(expected)}`,
  );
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
const HEATED_UNKNOWN: Equipment = { printer: { ...HEATED.printer!, maxChamberC: null }, dryer: null };
const NONE: Equipment = { printer: null, dryer: null };

type Props = { initialQ?: string; stock?: Record<string, number>; equipment?: Equipment; locale?: Locale };
const view = (p: Props = {}) =>
  renderLocalized(<TuttirialView initialQ={p.initialQ ?? ""} stock={p.stock ?? {}} equipment={p.equipment ?? NONE} />, p.locale ?? "en");

const tEn = tFor("en");
const LEn = localizeTuttirial("en");
const click = (name: string | ((n: string) => boolean), extra: object = {}) =>
  fireEvent.click(screen.getByRole("button", { name, ...extra }));
const card = (id: string) => document.getElementById(id) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
});

describe("tuttirial view markup: the page", () => {
  it("en without a printer (the setup banner, no fit badges)", () => {
    pin("none-en", view().container.innerHTML);
  });
  it("hu without a printer", () => {
    pin("none-hu", view({ locale: "hu" }).container.innerHTML);
  });
  it("a printer with an open frame", () => {
    pin("open-en", view({ equipment: OPEN }).container.innerHTML);
  });
  it("a printer with a heated chamber, a hardened nozzle and a dryer; hu", () => {
    pin("heated-hu", view({ equipment: HEATED, locale: "hu" }).container.innerHTML);
  });
  it("a heated chamber with no known maximum", () => {
    pin("heated-unknown-en", view({ equipment: HEATED_UNKNOWN }).container.innerHTML);
  });
  it("stock of two families shows on the cards", () => {
    pin("stock-en", view({ equipment: OPEN, stock: { PLA: 2, PETG: 0 } }).container.innerHTML);
  });
});

describe("tuttirial view markup: the lists", () => {
  it("the cards view grouped (the default sort) and not grouped (the name sort)", () => {
    const { container } = view({ equipment: OPEN });
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "name" } });
    pin("name-sort-en", container.innerHTML);
  });
  it("the fit sort", () => {
    const { container } = view({ equipment: OPEN });
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "fit" } });
    pin("fit-sort-en", container.innerHTML);
  });
  it("the table view", () => {
    const { container } = view({ equipment: OPEN, stock: { PLA: 2 } });
    click(tEn("catalog.view.table"));
    pin("table-en", container.innerHTML);
  });
  it("the table view in hu without a printer", () => {
    const { container } = view({ locale: "hu" });
    click(tFor("hu")("catalog.view.table"));
    pin("table-none-hu", container.innerHTML);
  });
  it("the empty result", () => {
    pin("empty-en", view({ initialQ: "zzzzqq-no-such-filament", equipment: OPEN }).container.innerHTML);
  });
});

describe("tuttirial view markup: the search", () => {
  it("the start from a link fills the box and takes the focus attribute", () => {
    pin("initial-q-en", view({ initialQ: "pla", equipment: OPEN }).container.innerHTML);
  });
  it("a query typed without accents and in capitals finds the accented text (hu)", () => {
    const { container } = view({ locale: "hu", equipment: OPEN });
    fireEvent.change(screen.getByPlaceholderText(tFor("hu")("tut.search.placeholder")), { target: { value: "SZARITAS" } });
    pin("fold-hu", container.innerHTML);
  });
});

describe("tuttirial view markup: the filters", () => {
  const groups = [...new Set(TUTTIRIAL.map((e) => e.group))];
  for (const g of groups) {
    it(`the group chip ${g}`, () => {
      const { container } = view({ equipment: OPEN });
      const label = LEn.groups.find((x) => x.id === g)!.label;
      click((n) => n.startsWith(label));
      pin(`group-${g}-en`, container.innerHTML);
    });
  }
  it("a group chip and one of its sub chips", () => {
    const { container } = view({ equipment: OPEN });
    const e = TUTTIRIAL.find((x) => x.group === "flexible" && x.id === "tpu-95a")!;
    click((n) => n.startsWith(LEn.groups.find((x) => x.id === "flexible")!.label));
    click(LEn.sub(e.sub));
    pin("sub-en", container.innerHTML);
  });
  it("two tag chips", () => {
    const { container } = view({ equipment: OPEN });
    const [a, b] = TUTTIRIAL.find((x) => x.id === "abs")!.tags;
    click(LEn.tag(a));
    click(LEn.tag(b));
    pin("tags-en", container.innerHTML);
  });
  it("the in-stock checkbox", () => {
    const { container } = view({ equipment: OPEN, stock: { PLA: 1 } });
    fireEvent.click(screen.getByRole("checkbox", { name: tEn("tut.filter.onlyStock") }));
    pin("only-stock-en", container.innerHTML);
  });
  it("the hardened nozzle filter, the chamber filter and the fit filter", () => {
    const { container } = view({ equipment: HEATED });
    const [, fit, hardened, chamber] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(hardened, { target: { value: hardened.options[1].value } });
    fireEvent.change(chamber, { target: { value: chamber.options[1].value } });
    fireEvent.change(fit, { target: { value: "printable" } });
    pin("selects-heated-en", container.innerHTML);
  });
  it("the nozzle and the drying sliders moved", () => {
    const { container } = view({ equipment: OPEN });
    const [nozzle, dry] = screen.getAllByRole("slider") as HTMLInputElement[];
    fireEvent.change(nozzle, { target: { value: nozzle.min } });
    fireEvent.change(dry, { target: { value: dry.min } });
    pin("sliders-en", container.innerHTML);
  });
});

describe("tuttirial view markup: an open card in each fit state", () => {
  const first = (fit: string) => TUTTIRIAL.find((e) => computeFit(requirementsOf(e), OPEN).fit === fit);
  for (const fit of ["ideal", "ok", "limit", "no"]) {
    it(`an open card with the verdict ${fit}`, () => {
      const entry = first(fit);
      expect(entry, `an entry with the fit ${fit} for the open printer`).toBeTruthy();
      view({ equipment: OPEN });
      const inCard = within(card(entry!.id));
      fireEvent.click(inCard.getByRole("button", { name: tEn("tut.card.details") }));
      pin(`open-card-${fit}-en`, card(entry!.id).outerHTML);
    });
  }
  it("an open card for a printer whose temperatures are not saved: the why-box marks them as unknown", () => {
    const unknown: Equipment = { printer: { ...PRINTER, name: "Printer C", maxNozzleC: null, maxBedC: null }, dryer: null };
    const entry = TUTTIRIAL.find((e) => computeFit(requirementsOf(e), unknown).reasons.some((r) => r.unknown));
    expect(entry, "an entry with an unknown reason").toBeTruthy();
    view({ equipment: unknown });
    fireEvent.click(within(card(entry!.id)).getByRole("button", { name: tEn("tut.card.details") }));
    pin("open-card-unknown-en", card(entry!.id).outerHTML);
  });
  it("an open card without a printer (it asks for one) in hu", () => {
    const entry = TUTTIRIAL[0];
    view({ locale: "hu" });
    fireEvent.click(within(card(entry.id)).getByRole("button", { name: tFor("hu")("tut.card.details") }));
    pin("open-card-none-hu", card(entry.id).outerHTML);
  });
  it("an open card for the heated printer with a dryer that cannot reach the drying temperature", () => {
    const entry = TUTTIRIAL.find((e) => e.id === "pa-cf") ?? TUTTIRIAL.find((e) => e.id === "abs")!;
    view({
      equipment: { printer: HEATED.printer, dryer: { name: "Weak dryer", minC: 30, maxC: 45, zones: 1, capacitySpools: 1, powerW: 50 } },
    });
    fireEvent.click(within(card(entry.id)).getByRole("button", { name: tEn("tut.card.details") }));
    pin("open-card-dryer-en", card(entry.id).outerHTML);
  });
});
