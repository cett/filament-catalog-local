// @vitest-environment jsdom
// Reference slice: see docs/reference-slice.md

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
