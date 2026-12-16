// @vitest-environment jsdom
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileForm } from "@/components/profile-form";
import { renderLocalized } from "./ui-helpers";

vi.mock("@/app/actions", () => ({
  saveProfileAction: vi.fn(async () => ({ errors: [] as string[] })),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

afterEach(() => cleanup());

const input = (container: HTMLElement, key: string) => container.querySelector<HTMLInputElement>(`[name="f.${key}"]`);

describe("the profile form's suggestion lists", () => {
  it("a flagged field with values gets a list, and its datalist offers the values in the given order", () => {
    const { container } = renderLocalized(
      <ProfileForm
        initial={{}}
        origins={{}}
        specs={[]}
        countries={[]}
        suggestions={{ manufacturer: ["Prusa", "Bambu Lab", "Anycubic"] }}
      />,
      "en",
    );
    expect(input(container, "manufacturer")?.getAttribute("list")).toBe("sug-manufacturer");
    const options = [...container.querySelectorAll<HTMLOptionElement>("datalist#sug-manufacturer option")];
    expect(options.map((o) => o.value)).toEqual(["Prusa", "Bambu Lab", "Anycubic"]);
  });

  it("a flagged field without values has no list attribute and no datalist", () => {
    const { container } = renderLocalized(
      <ProfileForm initial={{}} origins={{}} specs={[]} countries={[]} suggestions={{ manufacturer: ["Prusa"] }} />,
      "en",
    );
    expect(input(container, "brand")?.hasAttribute("list")).toBe(false);
    expect(container.querySelector("datalist#sug-brand")).toBeNull();
  });

  it("a flagged field whose list is empty has no list attribute and no datalist", () => {
    const { container } = renderLocalized(
      <ProfileForm initial={{}} origins={{}} specs={[]} countries={[]} suggestions={{ manufacturer: [] }} />,
      "en",
    );
    expect(input(container, "manufacturer")?.hasAttribute("list")).toBe(false);
    expect(container.querySelector("datalist#sug-manufacturer")).toBeNull();
  });

  it("without the prop no input has a list, and there is no datalist at all", () => {
    const { container } = renderLocalized(<ProfileForm initial={{}} origins={{}} specs={[]} countries={[]} />, "en");
    // the spec-key presets are a list of their own, from before this change: only the field lists are looked for here
    expect(container.querySelectorAll('[list]:not([list="spec-presets"])')).toHaveLength(0);
    expect(container.querySelectorAll("datalist:not(#spec-presets)")).toHaveLength(0);
  });

  it("a key that is not flagged is ignored even when a list for it is given", () => {
    const { container } = renderLocalized(
      <ProfileForm initial={{}} origins={{}} specs={[]} countries={[]} suggestions={{ productName: ["Basic"] }} />,
      "en",
    );
    expect(input(container, "productName")?.hasAttribute("list")).toBe(false);
    expect(container.querySelector("datalist#sug-productName")).toBeNull();
  });

  it("option values come back as the strings given, quotes and angle brackets included", () => {
    const odd = 'Say "hi" <b>&amp;</b>';
    const { container } = renderLocalized(
      <ProfileForm initial={{}} origins={{}} specs={[]} countries={[]} suggestions={{ manufacturer: [odd] }} />,
      "en",
    );
    const option = container.querySelector<HTMLOptionElement>("datalist#sug-manufacturer option");
    expect(option?.value).toBe(odd);
  });

  it("the input keeps its own value when a list is present", () => {
    const { container } = renderLocalized(
      <ProfileForm
        id={7}
        initial={{ manufacturer: "Acme" }}
        origins={{}}
        specs={[]}
        countries={[]}
        suggestions={{ manufacturer: ["Prusa", "Bambu Lab"] }}
      />,
      "en",
    );
    expect(input(container, "manufacturer")?.defaultValue).toBe("Acme");
    expect(input(container, "manufacturer")?.value).toBe("Acme");
  });
});
