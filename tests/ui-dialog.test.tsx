// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/components/dialog";

// Dialog on its own. The only call site (the PRO button) is pinned in ui-r4-pins.test.tsx and ui-pro.test.tsx.

beforeEach(() => {
  document.body.style.overflow = "";
});
afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

const PANEL_CLASS = "card w-full max-w-lg";

function open(onClose = vi.fn(), extra: { describedBy?: string } = {}) {
  const view = render(
    <Dialog onClose={onClose} labelledBy="t-id" className={PANEL_CLASS} {...extra}>
      <h2 id="t-id">Title</h2>
      <button type="button">first</button>
      <button type="button">middle</button>
      <button type="button">last</button>
    </Dialog>,
  );
  const panel = () => document.querySelector('[role="dialog"]') as HTMLElement;
  const [first, middle, last] = Array.from(panel().querySelectorAll("button"));
  return { ...view, onClose, panel, first, middle, last, backdrop: () => panel().parentElement as HTMLElement };
}

describe("Dialog: markup", () => {
  it("is a backdrop around a modal panel, with the caller's whole panel class and ids", () => {
    const { container } = open(vi.fn(), { describedBy: "d-id" });
    expect(container.innerHTML).toBe(
      '<div class="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm no-print">' +
        '<div role="dialog" aria-modal="true" aria-labelledby="t-id" aria-describedby="d-id" class="card w-full max-w-lg">' +
        '<h2 id="t-id">Title</h2><button type="button">first</button><button type="button">middle</button><button type="button">last</button>' +
        "</div></div>",
    );
  });

  it("has no aria-describedby when describedBy is missing", () => {
    const { panel } = open();
    expect(panel().hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("Dialog: opening", () => {
  it("moves the focus to the first focusable element of the panel", () => {
    const { first } = open();
    expect(document.activeElement).toBe(first);
  });

  it("locks the page scroll while it is mounted and restores the overflow the page had before, not an empty one", () => {
    document.body.style.overflow = "scroll";
    const { unmount } = open();
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("a panel with nothing focusable opens without error and Tab does nothing", () => {
    const onClose = vi.fn();
    render(
      <Dialog onClose={onClose} labelledBy="t-id" className={PANEL_CLASS}>
        <p id="t-id">Only text</p>
      </Dialog>,
    );
    const ev = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Dialog: closing", () => {
  it("Escape calls onClose once and is a handled key", () => {
    const { onClose } = open();
    const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("other keys do not close it", () => {
    const { onClose } = open();
    fireEvent.keyDown(document, { key: "Enter" });
    fireEvent.keyDown(document, { key: "a" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a mousedown on the backdrop itself closes, one inside the panel does not", () => {
    const { onClose, backdrop, panel, first } = open();
    fireEvent.mouseDown(panel());
    fireEvent.mouseDown(first);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not move the focus back by itself: that is the owner's job in onClose", () => {
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    const { first, unmount } = open();
    expect(document.activeElement).toBe(first);
    unmount();
    expect(document.activeElement).not.toBe(outside);
    outside.remove();
  });

  it("after it unmounted, Escape is not handled any more", () => {
    const { onClose, unmount } = open();
    unmount();
    const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Dialog: the focus trap", () => {
  const tab = (shiftKey = false) => {
    const ev = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    return ev;
  };

  it("Tab on the last element goes to the first", () => {
    const { first, last } = open();
    last.focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
  });

  it("Shift+Tab on the first element goes to the last", () => {
    const { first, last } = open();
    first.focus();
    expect(tab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it("Tab in the middle is left to the browser", () => {
    const { middle } = open();
    middle.focus();
    expect(tab().defaultPrevented).toBe(false);
    expect(tab(true).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(middle);
  });

  it("the opposite direction at an end is left to the browser: Shift+Tab on the last, Tab on the first", () => {
    const { first, last } = open();
    last.focus();
    expect(tab(true).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(last);
    first.focus();
    expect(tab().defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it("Tab from outside the panel pulls the focus back to the first element", () => {
    const { first } = open();
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    outside.remove();
  });
});

describe("Dialog: a new onClose on a re-render", () => {
  it("Escape calls the latest onClose, and the overflow the page had before is still what comes back", () => {
    document.body.style.overflow = "auto";
    const a = vi.fn();
    const b = vi.fn();
    const view = render(
      <Dialog onClose={a} labelledBy="t-id" className={PANEL_CLASS}>
        <button type="button">x</button>
      </Dialog>,
    );
    view.rerender(
      <Dialog onClose={b} labelledBy="t-id" className={PANEL_CLASS}>
        <button type="button">x</button>
      </Dialog>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("a re-render does not take the focus back from where the user moved it", () => {
    const view = render(
      <Dialog onClose={vi.fn()} labelledBy="t-id" className={PANEL_CLASS}>
        <button type="button">one</button>
        <button type="button">two</button>
      </Dialog>,
    );
    const [, two] = Array.from(document.querySelectorAll("button"));
    two.focus();
    view.rerender(
      <Dialog onClose={vi.fn()} labelledBy="t-id" className={PANEL_CLASS}>
        <button type="button">one</button>
        <button type="button">two</button>
      </Dialog>,
    );
    expect(document.activeElement).toBe(two);
  });
});
