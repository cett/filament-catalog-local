// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileForm } from "@/components/profile-form";
import { tFor } from "@/i18n/core";
import { countryOptions } from "@/lib/field-display";
import { ISO_COUNTRY_CODES } from "@/lib/profile-values";
import { renderLocalized } from "./ui-helpers";

vi.mock("@/app/actions", () => ({ saveProfileAction: vi.fn(async () => ({ errors: [] })) }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

afterEach(cleanup);

const form = (initial: Record<string, string> = {}, locale: "en" | "hu" = "en") =>
  renderLocalized(
    <ProfileForm
      initial={{ manufacturer: "TestCo", productName: "Test PLA", ...initial }}
      origins={{}}
      specs={[]}
      countries={countryOptions(locale)}
    />,
    locale,
  );

const control = (c: HTMLElement, key: string) => c.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="f.${key}"]`)!;
const optionLabels = (select: HTMLSelectElement) => [...select.options].map((o) => o.textContent);
const swatches = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[role="img"] span[title]')].map((s) => s.title);

describe("the structured fields in the profile form", () => {
  it("shows the markers as selects with translated option labels in both languages, values stay the English keys", () => {
    const en = form();
    const finish = control(en.container, "finishKind") as HTMLSelectElement;
    expect(optionLabels(finish)).toEqual([tFor("en")("common.choose"), "Matte", "Glossy"]);
    expect([...finish.options].map((o) => o.value)).toEqual(["", "matte", "glossy"]);
    expect(optionLabels(control(en.container, "pattern") as HTMLSelectElement)).toContain("Marble");
    expect(optionLabels(control(en.container, "multiColorDirection") as HTMLSelectElement)).toContain("Coaxial");
    cleanup();
    const hu = form({}, "hu");
    const huFinish = control(hu.container, "finishKind") as HTMLSelectElement;
    expect(optionLabels(huFinish)).toContain("Matt");
    expect(optionLabels(huFinish)).toContain("Fényes");
    expect([...huFinish.options].map((o) => o.value)).toEqual(["", "matte", "glossy"]);
  });

  it("labels the markers as markers and keeps the free-text fields as they were (marker vs description)", () => {
    const { container } = form();
    const labelOf = (key: string) => container.querySelector(`label[for="f.${key}"]`)?.textContent;
    expect(labelOf("finishKind")).toContain("(marker)");
    expect(labelOf("finish")).not.toContain("(marker)");
    expect(labelOf("finish")).toContain(tFor("en")("field.finish"));
    expect(labelOf("translucent")).toContain("(marker)");
    expect(labelOf("transparency")).not.toContain("(marker)");
  });

  it("preselects the stored values, and shows the three-state markers as yes / no / unknown", () => {
    const { container } = form({ finishKind: "glossy", glow: "no", translucent: "yes", pattern: "sparkle" });
    expect(control(container, "finishKind").value).toBe("glossy");
    expect(control(container, "pattern").value).toBe("sparkle");
    expect(control(container, "glow").value).toBe("no");
    expect(control(container, "translucent").value).toBe("yes");
    expect(control(container, "isRefill").value).toBe("");
  });

  it("the country is a select of all ISO countries named in the UI language, sorted by name, with the stored one selected", () => {
    const en = form({ countryOfOrigin: "HU" });
    const select = control(en.container, "countryOfOrigin") as HTMLSelectElement;
    expect(select.options).toHaveLength(ISO_COUNTRY_CODES.length + 1); // + the empty choice
    expect(select.value).toBe("HU");
    expect(select.selectedOptions[0].textContent).toBe("Hungary");
    const names = optionLabels(select).slice(1) as string[];
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en-GB")));
    cleanup();
    const hu = form({ countryOfOrigin: "HU" }, "hu");
    expect((control(hu.container, "countryOfOrigin") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Magyarország");
  });

  it("takes the country labels from the countries prop and never computes them itself (the server's list is what hydrates)", () => {
    // deliberately unlike anything Intl.DisplayNames returns, and in a non-alphabetical order: the select must show exactly this
    const countries = [
      { value: "HU", label: "Prop-supplied Hungary" },
      { value: "HK", label: "Prop-supplied Hong Kong" },
    ];
    const { container } = renderLocalized(
      <ProfileForm initial={{ manufacturer: "A", countryOfOrigin: "HK" }} origins={{}} specs={[]} countries={countries} />,
      "en",
    );
    const select = control(container, "countryOfOrigin") as HTMLSelectElement;
    expect(optionLabels(select).slice(1)).toEqual(["Prop-supplied Hungary", "Prop-supplied Hong Kong"]);
    expect([...select.options].map((o) => o.value)).toEqual(["", "HU", "HK"]);
    expect(select.value).toBe("HK");
    expect(select.selectedOptions[0].textContent).toBe("Prop-supplied Hong Kong");
    // an empty list gives only the empty choice: no hidden fallback to a client-side list
    cleanup();
    const none = renderLocalized(<ProfileForm initial={{ manufacturer: "A" }} origins={{}} specs={[]} countries={[]} />, "hu");
    expect(optionLabels(control(none.container, "countryOfOrigin") as HTMLSelectElement)).toEqual([tFor("hu")("common.choose")]);
  });

  it("previews the typed colours as swatches while typing, and skips a half-typed or invalid item", () => {
    const { container } = form({ colorHexes: "#FF0000,#00FF00" });
    expect(swatches(container)).toContain("#FF0000");
    expect(swatches(container)).toContain("#00FF00");
    fireEvent.change(control(container, "colorHexes"), { target: { value: "#112233, #44556" } });
    const row = [...container.querySelectorAll('[role="img"]')].find(
      (e) => e.getAttribute("aria-label") === tFor("en")("profile.form.hexesAria"),
    )!;
    expect([...row.querySelectorAll<HTMLElement>("span[title]")].map((s) => s.title)).toEqual(["#112233"]);
    fireEvent.change(control(container, "colorHexes"), { target: { value: "" } });
    expect(
      [...container.querySelectorAll('[role="img"]')].some((e) => e.getAttribute("aria-label") === tFor("en")("profile.form.hexesAria")),
    ).toBe(false);
  });

  it("never puts a non-colour text into a style attribute", () => {
    const { container } = form({ colorHexes: "red; background:url(x),#00FF00" });
    const styles = [...container.querySelectorAll<HTMLElement>("span[title]")].map((s) => s.getAttribute("style") ?? "");
    for (const s of styles) expect(s).not.toMatch(/url|red/);
  });

  it("warns about a wrong EAN check digit while typing, names the code, does not warn for a good code or a half-typed one", () => {
    const { container } = form();
    const warn = () => container.querySelector('[role="status"]')?.textContent ?? "";
    fireEvent.change(control(container, "eans"), { target: { value: "4006381333931" } });
    expect(warn()).toBe("");
    fireEvent.change(control(container, "eans"), { target: { value: "4006381333932" } });
    expect(warn()).toBe(tFor("en")("profile.form.eanWarn", { codes: "4006381333932" }));
    fireEvent.change(control(container, "eans"), { target: { value: "4006381333931, 400638133" } });
    expect(warn()).toBe(""); // 9 digits is not a code shape yet: half typed, no warning
    fireEvent.change(control(container, "eans"), { target: { value: "4006381333931, 40063813" } });
    expect(warn()).toBe(tFor("en")("profile.form.eanWarn", { codes: "40063813" })); // a complete EAN-8 with a wrong check digit
  });

  it("the typed lists stay uncontrolled text inputs that submit exactly what was typed", () => {
    const { container } = form();
    fireEvent.change(control(container, "tags"), { target: { value: " B, a " } });
    fireEvent.change(control(container, "eansRefill"), { target: { value: "96385074" } });
    const data = new FormData(container.querySelector("form")!);
    expect(data.get("f.tags")).toBe(" B, a ");
    expect(data.get("f.eansRefill")).toBe("96385074");
    expect(screen.getByRole("button", { name: tFor("en")("profile.form.create") })).toBeTruthy();
  });
});
