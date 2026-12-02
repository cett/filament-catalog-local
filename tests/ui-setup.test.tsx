// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExtLink, Flash, ProfileLink } from "@/components/ui";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

describe("DOM set-up: the shared helpers render through the i18n provider", () => {
  it("Flash: an error is an alert, a success is a status, and neither renders when both are empty", () => {
    const { unmount } = renderLocalized(<Flash err="Hiba történt" />);
    expect(screen.getByRole("alert").textContent).toBe("Hiba történt");
    unmount();
    renderLocalized(<Flash ok="Mentve" />);
    expect(screen.getByRole("status").textContent).toBe("Mentve");
  });

  it("Flash renders nothing without a message", () => {
    const { container } = renderLocalized(<Flash />);
    expect(container.querySelector("[role]")).toBeNull();
  });

  it("ExtLink: a plain http(s) address is a hardened external anchor, anything else is a dash", () => {
    renderLocalized(<ExtLink href="https://example.com/datasheet">Adatlap</ExtLink>);
    const a = screen.getByRole("link", { name: "Adatlap" });
    expect(a.getAttribute("href")).toBe("https://example.com/datasheet");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(a.getAttribute("target")).toBe("_blank");
  });

  it("ExtLink: an address without http(s) is not turned into a link", () => {
    renderLocalized(<ExtLink href="javascript:alert(1)" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(String.fromCharCode(8212))).toBeTruthy();
  });

  it("ProfileLink goes through next/link (the shared stub here) to the filament page", () => {
    renderLocalized(<ProfileLink id={7}>Test PLA</ProfileLink>, "en");
    expect(screen.getByRole("link", { name: "Test PLA" }).getAttribute("href")).toBe("/filaments/7");
  });
});
