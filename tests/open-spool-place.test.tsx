// @vitest-environment jsdom
// Reference slice: see docs/reference-slice.md

import fs from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenSpoolPlace, placeKindOf } from "@/components/open-spool-place";
import { tFor } from "@/i18n/core";
import { splitLocationPath } from "@/lib/location-path";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

afterEach(cleanup);

const t = tFor("en");
const SLOT = "Nyomtató 1 / AMS egység / AMS-1";
const BAG = "Hobbiszoba / Fém állvány / 1. polc / Zsák 0007";
const SHELF = "Hobbiszoba / Fém állvány";
const LONG = "Hobbiszoba / Fém állvány / 1. polc / Szárazdoboz A / Belső rekesz tizenkettő / Legbelső elem nagyon hosszú neve itt van";

describe("the place of an open spool on the dashboard: one state each", () => {
  it("a slot: a link to the place, the innermost name, the slot tag", () => {
    render(<OpenSpoolPlace spool={{ location: SLOT, locationId: 7 }} locationKind="slot" t={t} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/locations?id=7");
    expect(link.getAttribute("title")).toBe(SLOT);
    expect(screen.getByText("AMS-1")).toBeTruthy();
    expect(screen.getByText("slot")).toBeTruthy();
  });

  it("a bag (vacuum bag kind): a link, the bag tag", () => {
    render(<OpenSpoolPlace spool={{ location: BAG, locationId: 9 }} locationKind="vacbag" t={t} />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/locations?id=9");
    expect(screen.getByText("Zsák 0007")).toBeTruthy();
    expect(screen.getByText("bag")).toBeTruthy();
  });

  it("another place (a shelf): a link, no tag", () => {
    render(<OpenSpoolPlace spool={{ location: SHELF, locationId: 3 }} locationKind="rack" t={t} />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/locations?id=3");
    expect(screen.getByText("Fém állvány")).toBeTruthy();
    expect(screen.queryByText("slot")).toBeNull();
    expect(screen.queryByText("bag")).toBeNull();
  });

  it("a text with no place id: not a link, shown in its own words, marked not in the tree", () => {
    render(<OpenSpoolPlace spool={{ location: "pince, felső polc", locationId: null }} locationKind={null} t={t} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("pince, felső polc")).toBeTruthy();
    expect(screen.getByText("not in the tree")).toBeTruthy();
  });

  it("no place at all: not a link, marked not set", () => {
    render(<OpenSpoolPlace spool={{ location: null, locationId: null }} locationKind={null} t={t} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("not set")).toBeTruthy();
  });

  it("a long path: the parents shorten, the innermost name is whole, the full path is in the title", () => {
    render(<OpenSpoolPlace spool={{ location: LONG, locationId: 12 }} locationKind="box" t={t} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("title")).toBe(LONG);
    const whole = screen.getByText("Legbelső elem nagyon hosszú neve itt van");
    expect(whole.className).not.toContain("truncate");
    const parents = link.querySelector("span.truncate");
    expect(parents?.textContent).toBe("Hobbiszoba / Fém állvány / 1. polc / Szárazdoboz A / Belső rekesz tizenkettő / ");
  });
});

describe("the kind of the place decides the tile's place kind", () => {
  it("a linked place is slot, bag or place by its kind; an unknown kind is a place", () => {
    expect(placeKindOf({ location: "a / b", locationId: 1 }, "slot")).toBe("slot");
    expect(placeKindOf({ location: "a / b", locationId: 1 }, "vacbag")).toBe("bag");
    expect(placeKindOf({ location: "a / b", locationId: 1 }, "shelf")).toBe("place");
    expect(placeKindOf({ location: "a / b", locationId: 1 }, null)).toBe("place");
  });

  it("without an id: a text is unlinked, nothing is none", () => {
    expect(placeKindOf({ location: "pince", locationId: null }, null)).toBe("unlinked");
    expect(placeKindOf({ location: "", locationId: null }, null)).toBe("none");
    expect(placeKindOf({ location: null, locationId: null }, null)).toBe("none");
  });
});

describe("splitting a path at its last separator", () => {
  it("the parents keep the separator after them, the innermost name is what follows", () => {
    expect(splitLocationPath("A / B / C")).toEqual({ parents: "A / B / ", last: "C" });
  });

  it("a single name has no parents", () => {
    expect(splitLocationPath("Pince")).toEqual({ parents: "", last: "Pince" });
  });
});

// ---- the colours and the widths of the place line -------------------------------------------------------------------------------

describe("the colours are the theme's own: no style reads a variable the theme does not define", () => {
  const KINDS: { spool: { location: string | null; locationId: number | null }; kind: string | null }[] = [
    { spool: { location: SLOT, locationId: 7 }, kind: "slot" },
    { spool: { location: BAG, locationId: 9 }, kind: "vacbag" },
    { spool: { location: SHELF, locationId: 3 }, kind: "rack" },
    { spool: { location: "pince", locationId: null }, kind: null },
    { spool: { location: null, locationId: null }, kind: null },
  ];

  it("every kind of place renders with no inline var(--...) colour at all", () => {
    for (const { spool, kind } of KINDS) {
      const { container, unmount } = render(<OpenSpoolPlace spool={spool} locationKind={kind} t={t} />);
      expect(container.innerHTML).not.toContain("var(--");
      unmount();
    }
  });

  it("the slot, the bag, the unlinked text and the plain place carry a theme colour class", () => {
    const cls = (spool: (typeof KINDS)[number]["spool"], kind: string | null) => {
      const { container, unmount } = render(<OpenSpoolPlace spool={spool} locationKind={kind} t={t} />);
      const out = container.firstElementChild?.className ?? "";
      unmount();
      return out;
    };
    expect(cls({ location: SLOT, locationId: 7 }, "slot")).toContain("text-info");
    expect(cls({ location: BAG, locationId: 9 }, "vacbag")).toContain("text-teal");
    expect(cls({ location: SHELF, locationId: 3 }, "rack")).toContain("text-fg");
    expect(cls({ location: "pince", locationId: null }, null)).toContain("text-warn");
    expect(cls({ location: null, locationId: null }, null)).toContain("text-muted");
  });

  it("each of those classes is a colour the theme defines", () => {
    const css = fs.readFileSync(path.join(__dirname, "..", "src/app/globals.css"), "utf8");
    const theme = css.slice(css.indexOf("@theme"), css.indexOf("}", css.indexOf("@theme")));
    for (const name of ["info", "teal", "warn", "fg", "muted"]) expect(theme).toContain(`--color-${name}:`);
  });
});

describe("a long place does not push the tile wider than the screen", () => {
  it("the parents may shrink and cut, and the innermost name may shrink and break its words", () => {
    const { container } = render(<OpenSpoolPlace spool={{ location: LONG, locationId: 12 }} locationKind="box" t={t} />);
    const link = screen.getByRole("link");
    // flex children only shrink when their minimum width is zero: without min-w-0 a long word keeps its full width
    const parents = link.querySelector("span.truncate") as HTMLElement;
    // the native ellipsis (truncate) cuts the parents, and a minimum width keeps the cut visible
    expect(parents.className).toContain("min-w-[3ch]");
    // the innermost name starts at its full width and the parents take only the room left beside it: flex-1 starts the parents at
    // zero width and grows them, so a short name is never split over two lines when the parents are cut
    expect(parents.className).toContain("flex-1");
    expect(parents.className).not.toContain("[flex-shrink:100]");
    const whole = screen.getByText("Legbelső elem nagyon hosszú neve itt van");
    expect(whole.className).toContain("min-w-0");
    expect(whole.className).toContain("break-words");
    expect(whole.className).not.toContain("shrink-0");
    expect(container.innerHTML).not.toContain("style=");
  });

  it("an unlinked long text wraps inside its own line", () => {
    render(<OpenSpoolPlace spool={{ location: "x".repeat(60), locationId: null }} locationKind={null} t={t} />);
    const text = screen.getByText("x".repeat(60));
    expect(text.className).toContain("min-w-0");
    expect(text.className).toContain("break-words");
  });
});

// ---- the link covers its text, and the cut parents show the native ellipsis ----------------------------------------------

describe("the place link covers its text only, and stays above the tile's overlay link", () => {
  it("the link is as wide as its content (w-max), and it keeps z-10 so a click reaches it, not the overlay", () => {
    render(<OpenSpoolPlace spool={{ location: SLOT, locationId: 7 }} locationKind="slot" t={t} />);
    const link = screen.getByRole("link");
    expect(link.className).toContain("w-max");
    expect(link.className).toContain("relative");
    expect(link.className).toContain("z-10");
  });

  it("a plain single name is a link with no parents and no marker", () => {
    render(<OpenSpoolPlace spool={{ location: "Pince", locationId: 5 }} locationKind="rack" t={t} />);
    const link = screen.getByRole("link");
    expect(link.querySelector("span.truncate")).toBeNull();
    expect(link.textContent).not.toContain("…");
  });
});

describe("the ellipsis is the parents' own: no marker element is added, the innermost name follows the parents", () => {
  it("there is no extra marker element; the parents are the one truncated span, and the innermost name follows it", () => {
    render(<OpenSpoolPlace spool={{ location: LONG, locationId: 12 }} locationKind="box" t={t} />);
    const link = screen.getByRole("link");
    expect(link.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(link.querySelectorAll("span.truncate").length).toBe(1);
    const parents = link.querySelector("span.truncate") as HTMLElement;
    const whole = screen.getByText("Legbelső elem nagyon hosszú neve itt van");
    expect(parents.compareDocumentPosition(whole) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
