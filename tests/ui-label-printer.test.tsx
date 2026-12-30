// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LABEL_SETTINGS_KEY, LabelPrinter } from "@/components/label-printer";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import type { LabelItem } from "@/server/labels";
import { renderLocalized } from "./ui-helpers";

// The label page in the browser: which labels are printed and how many, the size, the fields, the preview, the test sheet and
// what is kept for the next time.

const t = tFor("en");

const shelf: LabelItem = {
  kind: "place",
  code: "ABCD2345",
  url: "http://filament.home/l/ABCD2345",
  title: "Shelf A",
  sub: "Room / Shelf A",
  data: { type: "place", bag: false, path: "Room", kindName: "Shelf", code: "ABCD2345" },
};
const box: LabelItem = { ...shelf, code: "EFGH2345", url: "http://filament.home/l/EFGH2345", title: "Box B" };
const bag: LabelItem = {
  kind: "bag",
  code: "JKMN2345",
  url: "http://filament.home/l/JKMN2345",
  title: "Bag 0003",
  sub: "JKMN2345",
  data: { type: "place", bag: true, path: "Room", kindName: "Vacuum bag", code: "JKMN2345" },
};
const spool: LabelItem = {
  kind: "spool",
  code: "FC-0001",
  url: "http://filament.home/s/FC-0001",
  title: "FC-0001",
  sub: "Acme · PLA · Red",
  data: {
    type: "spool",
    manufacturer: "Acme",
    material: "PLA",
    color: "Red",
    size: "1.75 mm · 1,000 g",
    temps: "200–220 °C · bed 60 °C",
  },
};

const print = vi.fn();
beforeEach(() => {
  localStorage.clear();
  print.mockReset();
  vi.stubGlobal("print", print);
});
afterEach(() => vi.unstubAllGlobals());

const show = (items: LabelItem[] = [shelf, box, bag, spool]) => renderLocalized(<LabelPrinter items={items} />, "en");
const paper = () => document.querySelector(".label-print")!;
const pages = () => [...paper().querySelectorAll(":scope > .label-out")];
const printed = () => pages().map((p) => p.textContent);
const preview = () => document.querySelector(".label-sheet");
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const css = () => document.querySelector("style")!.textContent!;
const box_ = (label: string) => screen.getByRole<HTMLInputElement>("checkbox", { name: label });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("the address on the label page", () => {
  it("sits with the choices, and a new address of the codes keeps the copies that were set", () => {
    const address = <p>address-slot</p>;
    const { rerender } = renderLocalized(<LabelPrinter items={[shelf]} address={address} />, "en");
    expect(screen.getByText("address-slot").parentElement!.tagName).toBe("SECTION");
    click(t("labels.copies.more", { name: "Shelf A" }));
    expect(pages()).toHaveLength(2);
    rerender(
      <I18nProvider locale="en">
        <LabelPrinter items={[{ ...shelf, url: "http://other.lan/l/ABCD2345" }]} address={address} />
      </I18nProvider>,
    );
    expect(pages()).toHaveLength(2);
  });
});

describe("what is printed", () => {
  it("is the places at first: the bags and the spools are tabs of their own, with their counts", () => {
    show();
    expect(screen.getByRole("button", { name: t("labels.kind.place", { n: 2 }) }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: t("labels.kind.spool", { n: 1 }) })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("labels.kind.bag", { n: 1 }) })).toBeTruthy();
    expect(screen.getByText(t("labels.bagsApart"))).toBeTruthy();
    expect(pages()).toHaveLength(2);
    expect(paper().textContent).toContain("Shelf A");
    expect(paper().textContent).not.toContain("Bag 0003");
    expect(paper().textContent).not.toContain("FC-0001");

    click(t("labels.kind.bag", { n: 1 }));
    expect(printed()).toEqual(["Bag 0003JKMN2345"]);
    expect(screen.queryByText(t("labels.bagsApart"))).toBeNull();
  });

  it("shows a bag alone when nothing else is chosen", () => {
    show([bag]);
    expect(printed()).toEqual(["Bag 0003JKMN2345"]);
  });

  it("takes 1 to 9 copies of each", () => {
    show([shelf]);
    const less = () => screen.getByRole<HTMLButtonElement>("button", { name: t("labels.copies.less", { name: "Shelf A" }) });
    const more = () => screen.getByRole<HTMLButtonElement>("button", { name: t("labels.copies.more", { name: "Shelf A" }) });
    expect(less().disabled).toBe(true);
    for (let i = 0; i < 12; i++) fireEvent.click(more());
    expect(more().disabled).toBe(true);
    expect(pages()).toHaveLength(9);
    expect(screen.getByRole("button", { name: t("labels.printN", { n: 9 }) })).toBeTruthy();
    fireEvent.click(less());
    expect(pages()).toHaveLength(8);
  });

  it("prints through the browser", () => {
    show([shelf]);
    click(t("labels.printN", { n: 1 }));
    expect(print).toHaveBeenCalledTimes(1);
  });
});

describe("the size", () => {
  it("sets the paper of the print: a label to a page, or an A4 sheet", () => {
    show();
    expect(css()).toContain("@page { size: 62mm 29mm; margin: 0; }");
    click("40 × 30 mm");
    expect(css()).toContain("size: 40mm 30mm;");
    click(t("labels.mode.sheet"));
    expect(css()).toContain("size: A4;");
    expect(pages()).toHaveLength(1);
    expect(pages()[0]!.children).toHaveLength(2);
  });

  it("starts the sheet at the clicked place", () => {
    show([shelf]);
    click(t("labels.mode.sheet"));
    const first = () => pages()[0]!.firstElementChild as HTMLElement;
    expect(first().style.left).toBe("calc(var(--mm) * 7.25)");
    click(t("labels.startAt", { n: 5 }));
    expect(first().style.left).toBe("calc(var(--mm) * 73.25)");
    expect(first().style.top).toBe("calc(var(--mm) * 53.25)");
    expect(screen.getByRole("button", { name: t("labels.startAt", { n: 5 }) }).getAttribute("aria-pressed")).toBe("true");
  });

  it("prints nothing with a size that cannot be, and says why", () => {
    show([shelf]);
    click(t("labels.custom"));
    type(t("labels.custom.width"), "10");
    expect(screen.getByRole("alert").textContent).toBe(t("labels.error.size"));
    expect(pages()).toHaveLength(0);
    expect(css()).not.toContain("@page");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("labels.printN", { n: 1 }) }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("labels.test") }).disabled).toBe(true);
    type(t("labels.custom.width"), "55,5");
    expect(css()).toContain("size: 55.5mm 32mm;");
  });

  it("leaves a tiny label the code alone, with the fields off", () => {
    show([shelf]);
    click(t("labels.mode.sheet"));
    click(/38\.1 × 21\.2/);
    expect(screen.getByText(t("labels.tiny"))).toBeTruthy();
    expect(box_(t("labels.field.path")).disabled).toBe(true);
    expect(paper().textContent).toBe("ABCD2345");
  });

  it("warns when a module of the code gets too small for a phone", () => {
    show([{ ...shelf, url: `http://filament.home/l/${"A".repeat(120)}` }]);
    expect(screen.queryByRole("alert")).toBeNull();
    click(t("labels.custom"));
    type(t("labels.custom.width"), "20");
    type(t("labels.custom.height"), "20");
    expect(screen.getByRole("alert").textContent).toContain("module");
  });
});

describe("the fields", () => {
  it("are switched per field, the temperatures off at first", () => {
    show([spool]);
    expect(printed()).toEqual(["FC-0001AcmePLA · Red1.75 mm · 1,000 g"]);
    expect(box_(t("labels.field.temps")).checked).toBe(false);
    fireEvent.click(box_(t("labels.field.temps")));
    fireEvent.click(box_(t("labels.field.color")));
    expect(printed()).toEqual(["FC-0001AcmePLA1.75 mm · 1,000 g200–220 °C · bed 60 °C"]);
    fireEvent.click(box_(t("labels.field.maker")));
    expect(printed()).toEqual(["FC-00011.75 mm · 1,000 g200–220 °C · bed 60 °C"]);
  });

  it("of a place are the path, the kind and the code", () => {
    show([shelf]);
    expect(printed()).toEqual(["Shelf ARoomShelfABCD2345"]);
    fireEvent.click(box_(t("labels.field.path")));
    fireEvent.click(box_(t("labels.field.kind")));
    expect(printed()).toEqual(["Shelf AABCD2345"]);
  });
});

describe("the test sheet", () => {
  it("is the ruler and the frames instead of the labels, until the print is over", () => {
    show([shelf]);
    click(t("labels.mode.sheet"));
    click(t("labels.test"));
    expect(print).toHaveBeenCalledTimes(1);
    expect(paper().textContent).toBe("50 mm");
    // 21 frames and the ruler
    expect(pages()[0]!.children).toHaveLength(22);
    fireEvent(window, new Event("afterprint"));
    expect(paper().textContent).toContain("Shelf A");
  });

  it("shortens the line on a narrow label, and says its length", () => {
    show([shelf]);
    click("40 × 30 mm");
    click(t("labels.test"));
    expect(paper().textContent).toBe("30 mm");
  });
});

describe("what is kept in the browser", () => {
  it("is the mode, the size and the fields, not the copies", () => {
    const first = show();
    click(t("labels.mode.sheet"));
    click(/99\.1 × 38\.1/);
    fireEvent.click(box_(t("labels.field.path")));
    fireEvent.click(screen.getByRole("button", { name: t("labels.copies.more", { name: "Shelf A" }) }));
    first.unmount();

    show();
    expect(css()).toContain("size: A4;");
    expect(screen.getByRole("button", { name: /99\.1 × 38\.1/ }).getAttribute("aria-pressed")).toBe("true");
    expect(box_(t("labels.field.path")).checked).toBe(false);
    expect(screen.getByRole("button", { name: t("labels.printN", { n: 2 }) })).toBeTruthy();
  });

  it("is the default when what is stored cannot be read", () => {
    localStorage.setItem(LABEL_SETTINGS_KEY, "{nonsense");
    show([shelf]);
    expect(css()).toContain("size: 62mm 29mm;");
    expect(preview()?.textContent).toContain("Shelf A");
  });
});
