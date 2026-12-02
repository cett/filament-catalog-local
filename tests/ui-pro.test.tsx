// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProButton } from "@/components/pro-button";
import { tFor } from "@/i18n/core";
import { renderLocalized } from "./ui-helpers";

const t = tFor("en");
const FORM = "https://forms.example.com/pro-waitlist";

afterEach(() => {
  document.body.style.overflow = "";
});

function open(formUrl = "") {
  renderLocalized(<ProButton formUrl={formUrl} />, "en");
  const trigger = screen.getByRole("button", { name: t("pro.button.aria") });
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog");
  return { trigger, dialog };
}

describe("the PRO button and its dialog", () => {
  it("the trigger opens a modal dialog with the title, the four features and the privacy note", () => {
    const { trigger, dialog } = open();
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: t("pro.title") })).toBeTruthy();
    const features = Array.from(dialog.querySelectorAll("li")).map((li) => li.textContent);
    expect(features).toEqual(["hosting", "mail", "research", "updates"].map((f) => t(`pro.feature.${f}`)));
    expect(screen.getByText(t("pro.privacy"))).toBeTruthy();
  });

  it("opening the dialog locks the page scroll, and closing releases it", () => {
    const { dialog } = open();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getAllByRole("button", { name: t("pro.close") })[1]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(dialog).toBeTruthy();
  });

  it("the first focusable element of the dialog takes the focus on open", () => {
    const { dialog } = open();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(t("pro.close"));
  });

  it("Escape closes the dialog and gives the focus back to the trigger", () => {
    const { trigger } = open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("the close control in the header closes it", () => {
    open();
    fireEvent.click(screen.getAllByRole("button", { name: t("pro.close") })[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the footer close button closes it too", () => {
    open();
    const footerClose = screen.getAllByRole("button", { name: t("pro.close") })[1];
    fireEvent.click(footerClose);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a click on the dimmed backdrop closes it, a click inside the panel does not", () => {
    const { dialog } = open();
    fireEvent.mouseDown(dialog);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab on the last focusable element wraps to the first, Shift+Tab on the first wraps to the last", () => {
    open();
    const items = Array.from(screen.getByRole("dialog").querySelectorAll<HTMLElement>("button, a[href]"));
    const first = items[0];
    const last = items[items.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("a Tab that starts outside the dialog brings the focus to its FIRST element, Shift+Tab as well", () => {
    open();
    const items = Array.from(screen.getByRole("dialog").querySelectorAll<HTMLElement>("button, a[href]"));
    expect(items.length).toBeGreaterThan(1);
    const outside = document.body.appendChild(document.createElement("button"));
    for (const shiftKey of [false, true]) {
      outside.focus();
      expect(document.activeElement).toBe(outside);
      const ev = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
      document.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(document.activeElement, `shiftKey ${shiftKey}`).toBe(items[0]);
    }
    outside.remove();
  });

  it("a Tab in the middle of the dialog is left to the browser", () => {
    open();
    const items = Array.from(screen.getByRole("dialog").querySelectorAll<HTMLElement>("button, a[href]"));
    items[0].focus();
    const ev = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("without a form address the notify link is not offered", () => {
    open("");
    expect(screen.queryByRole("link")).toBeNull();
    // no anchor at all: React drops an empty href, so an anchor rendered for "" would not be a link and the line above
    // would not see it
    expect(screen.getByRole("dialog").querySelector("a")).toBeNull();
    expect(screen.queryByText(`${t("pro.notify")} ↗`)).toBeNull();
  });

  it("with a form address the notify link opens it in a new tab, hardened", () => {
    open(FORM);
    const link = screen.getByRole("link", { name: `${t("pro.notify")} ↗` });
    expect(link.getAttribute("href")).toBe(FORM);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
