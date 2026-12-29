// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Nav } from "@/components/nav";
import { AUTHOR_NAME, AUTHOR_URL } from "@/config/site";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

const nav = vi.hoisted(() => ({ pathname: "/", push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: nav.refresh, back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const t = tFor("en");

afterEach(() => {
  nav.pathname = "/";
  nav.push.mockClear();
  vi.restoreAllMocks();
});

/** The desktop search box is the first search input in the tree (the mobile header has the second). */
const desktopSearch = (container: HTMLElement) => container.querySelector<HTMLInputElement>('aside input[name="q"]')!;

describe("the navigation: the eleven sections in the sidebar and in the mobile strip", () => {
  it("links every section and marks the current one with aria-current", () => {
    nav.pathname = "/catalog";
    renderLocalized(<Nav />, "en");
    const sidebar = screen.getAllByRole("navigation", { name: t("nav.main") })[0];
    const links = Array.from(sidebar.querySelectorAll("a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/",
      "/catalog",
      "/locations",
      "/prints",
      "/purchases",
      "/costs",
      "/compare",
      "/tuttirial",
      "/equipment",
      "/data",
      "/settings",
    ]);
    expect(sidebar.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/catalog");
  });

  it("the catalog stays marked on a filament page", () => {
    nav.pathname = "/filaments/12";
    renderLocalized(<Nav />, "en");
    const current = screen.getAllByRole("navigation", { name: t("nav.main") }).map((n) => n.querySelector('a[aria-current="page"]'));
    expect(current.every((a) => a?.getAttribute("href") === "/catalog")).toBe(true);
  });

  it("the dashboard is marked only on the exact root path", () => {
    nav.pathname = "/purchases/new";
    const { unmount } = renderLocalized(<Nav />, "en");
    expect(document.querySelector('a[href="/"][aria-current="page"]')).toBeNull();
    unmount();
    nav.pathname = "/";
    renderLocalized(<Nav />, "en");
    expect(document.querySelector('a[href="/"][aria-current="page"]')).not.toBeNull();
  });

  it("the purchases section is marked on its new-purchase page", () => {
    nav.pathname = "/purchases/new";
    renderLocalized(<Nav />, "en");
    expect(document.querySelector('a[href="/purchases"][aria-current="page"]')).not.toBeNull();
  });

  it("shows the author link, opening in a new tab, with its accessible name from the site config", () => {
    renderLocalized(<Nav />, "en");
    const author = document.querySelector<HTMLAnchorElement>('a[target="_blank"][rel*="noopener"]');
    expect(author?.getAttribute("href")).toBe(AUTHOR_URL);
    expect(author?.getAttribute("aria-label")).toBe(t("nav.author.aria", { name: AUTHOR_NAME }));
  });
});

describe("the keyboard shortcuts", () => {
  it("/ focuses and selects the search box", () => {
    nav.pathname = "/";
    const { container } = renderLocalized(<Nav />, "en");
    const event = new KeyboardEvent("keydown", { key: "/", cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(desktopSearch(container));
  });

  it("n opens the new-filament page", () => {
    renderLocalized(<Nav />, "en");
    fireEvent.keyDown(window, { key: "n" });
    expect(nav.push).toHaveBeenCalledWith("/filaments/new");
  });

  it("g then k goes to the catalog, g then v to the purchases", () => {
    renderLocalized(<Nav />, "en");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "k" });
    expect(nav.push).toHaveBeenLastCalledWith("/catalog");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "v" });
    expect(nav.push).toHaveBeenLastCalledWith("/purchases");
  });

  it("the other sections have their letters: d, h, o, t, e, a", () => {
    renderLocalized(<Nav />, "en");
    const expected: Array<[string, string]> = [
      ["d", "/"],
      ["h", "/locations"],
      ["o", "/compare"],
      ["t", "/tuttirial"],
      ["e", "/equipment"],
      ["a", "/data"],
    ];
    for (const [key, href] of expected) {
      fireEvent.keyDown(window, { key: "g" });
      fireEvent.keyDown(window, { key });
      expect(nav.push).toHaveBeenLastCalledWith(href);
    }
  });

  it("a letter after g that has no section does nothing and resets the g", () => {
    renderLocalized(<Nav />, "en");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "x" });
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "k" });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a g that is older than 900 ms no longer opens a section", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(10_000);
    renderLocalized(<Nav />, "en");
    fireEvent.keyDown(window, { key: "g" });
    now.mockReturnValue(11_000);
    fireEvent.keyDown(window, { key: "k" });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("the shortcuts are ignored while typing in a field, or with a modifier key", () => {
    const { container } = renderLocalized(<Nav />, "en");
    const field = desktopSearch(container);
    fireEvent.keyDown(field, { key: "n" });
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "n", ctrlKey: true });
    fireEvent.keyDown(window, { key: "n", metaKey: true });
    fireEvent.keyDown(window, { key: "n", altKey: true });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a select or a textarea in focus keeps the keys for itself, while any other element lets them through", () => {
    renderLocalized(<Nav />, "en");
    for (const tag of ["select", "textarea"]) {
      const el = document.body.appendChild(document.createElement(tag));
      const slash = new KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true });
      el.dispatchEvent(slash);
      expect(slash.defaultPrevented, `/ in a ${tag}`).toBe(false);
      fireEvent.keyDown(el, { key: "n" });
      fireEvent.keyDown(el, { key: "g" });
      fireEvent.keyDown(el, { key: "k" });
      expect(nav.push, `n and g k in a ${tag}`).not.toHaveBeenCalled();
      el.remove();
    }
    // control: the same key from a plain element is a shortcut
    const div = document.body.appendChild(document.createElement("div"));
    fireEvent.keyDown(div, { key: "n" });
    expect(nav.push).toHaveBeenCalledWith("/filaments/new");
    div.remove();
  });

  it("the listener is removed on unmount", () => {
    const { unmount } = renderLocalized(<Nav />, "en");
    unmount();
    fireEvent.keyDown(window, { key: "n" });
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("the version line at the foot of the sidebar", () => {
  it("shows the version it is given, as v plus the number, with the full label for screen readers", () => {
    renderLocalized(<Nav version="0.4.0" />, "en");
    const line = document.querySelector("aside p[title='Version 0.4.0']");
    expect(line?.querySelector("span[aria-hidden='true']")?.textContent).toBe("v0.4.0");
    expect(line?.querySelector(".sr-only")?.textContent).toBe("Version 0.4.0");
  });

  it("shows nothing when no version is given", () => {
    renderLocalized(<Nav />, "en");
    expect(document.querySelector("aside p[title^='Version']")).toBeNull();
    expect(screen.queryByText(/^v\d/)).toBeNull();
  });
});
