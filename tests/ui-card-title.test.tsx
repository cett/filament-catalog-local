// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CardTitle } from "@/components/card-title";
import { SavedNote } from "@/components/saved-note";
import { Section } from "@/components/ui";
import { renderLocalized } from "./ui-helpers";

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

describe("card titles: one heading for Section and the settings cards", () => {
  it("Section with a titleId labels the card by its own heading", () => {
    const { container } = renderLocalized(
      <Section title="Alpha" titleId="alpha-title">
        <p>body</p>
      </Section>,
    );
    const section = container.querySelector("section");
    const heading = container.querySelector("h2");
    expect(section?.getAttribute("aria-labelledby")).toBe("alpha-title");
    expect(heading?.id).toBe("alpha-title");
    expect(heading?.textContent).toBe("Alpha");
    expect(screen.getByRole("region", { name: "Alpha" })).toBe(section);
  });

  it("CardTitle defaults to the lg size, and base is text-base", () => {
    const { unmount } = renderLocalized(<CardTitle>Lg title</CardTitle>);
    const lg = screen.getByRole("heading", { name: "Lg title" });
    expect(lg.className).toContain("text-lg");
    expect(lg.className).not.toContain("text-base");
    unmount();
    renderLocalized(<CardTitle size="base">Base title</CardTitle>);
    const base = screen.getByRole("heading", { name: "Base title" });
    expect(base.className).toContain("text-base");
    expect(base.className).not.toContain("text-lg");
  });

  it("CardTitle puts its id on the heading element itself", () => {
    renderLocalized(<CardTitle id="gamma-title">Gamma</CardTitle>);
    const el = document.getElementById("gamma-title");
    expect(el?.tagName).toBe("H2");
    expect(el?.textContent).toBe("Gamma");
  });

  it("a Section without size is base, and with size lg it is lg", () => {
    const { unmount } = renderLocalized(<Section title="Delta">x</Section>);
    expect(screen.getByRole("heading", { name: "Delta" }).className).toContain("text-base");
    unmount();
    renderLocalized(
      <Section title="Epsilon" size="lg">
        x
      </Section>,
    );
    expect(screen.getByRole("heading", { name: "Epsilon" }).className).toContain("text-lg");
  });

  it("SavedNote is a status region with its text", () => {
    renderLocalized(<SavedNote>Neutral saved text</SavedNote>);
    expect(screen.getByRole("status").textContent).toBe("Neutral saved text");
  });
});
