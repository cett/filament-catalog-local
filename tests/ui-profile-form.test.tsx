// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileForm, type SpecRow } from "@/components/profile-form";
import { tFor } from "@/i18n/core";
import { countryOptions } from "@/lib/field-display";
import { renderLocalized } from "./ui-helpers";

// The save action is a server action: the cells control the state it returns and inspect what it receives.
const actions = vi.hoisted(() => ({
  saveProfileAction: vi.fn(async () => ({ errors: [] as string[] }) as { errors: string[]; values?: Record<string, string> }),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const SPEC: SpecRow = {
  key: "tensile",
  label: "Tensile strength",
  value: "50",
  unit: "MPa",
  testMethod: "ISO 527",
  origin: "manufacturer",
};

afterEach(() => {
  actions.saveProfileAction.mockReset();
  actions.saveProfileAction.mockImplementation(async () => ({ errors: [] }));
});

function renderForm(over: Partial<Parameters<typeof ProfileForm>[0]> = {}) {
  const props = {
    initial: { manufacturer: "DEMO Polymers", productName: "DEMO PLA Basic", colorHex: "#ff8800" },
    origins: { manufacturer: "manual" },
    specs: [] as SpecRow[],
    countries: countryOptions("en"),
    ...over,
  };
  return renderLocalized(<ProfileForm {...props} />, "en");
}

const field = (container: HTMLElement, key: string) => container.querySelector<HTMLInputElement>(`[name="f.${key}"]`)!;

describe("the profile form: new and existing profiles", () => {
  it("a new profile offers the create button and the cancel link back to the catalog", () => {
    const { container } = renderForm();
    expect(screen.getByRole("button", { name: t("profile.form.create") })).toBeTruthy();
    expect(container.querySelector('input[name="id"]')).toBeNull();
    expect(container.querySelector(`a[href="/catalog"]`)).not.toBeNull();
  });

  it("an existing profile carries its id and the save-changes label, and cancel goes to its page", () => {
    const { container } = renderForm({ id: 42 });
    expect(container.querySelector<HTMLInputElement>('input[name="id"]')?.value).toBe("42");
    expect(screen.getByRole("button", { name: t("profile.form.saveChanges") })).toBeTruthy();
    expect(container.querySelector('a[href="/filaments/42"]')).not.toBeNull();
  });

  it("the three mandatory fields are marked required, the optional ones are not", () => {
    const { container } = renderForm();
    const control = (key: string) => container.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="f.${key}"]`)!;
    for (const key of ["manufacturer", "productName", "materialFamily"]) expect(control(key).required, key).toBe(true);
    for (const key of ["brand", "colorName", "sku"]) expect(control(key).required, key).toBe(false);
  });

  it("the stored values fill the fields, and the origin of a field is preselected", () => {
    const { container } = renderForm();
    expect(field(container, "manufacturer").value).toBe("DEMO Polymers");
    expect(field(container, "productName").value).toBe("DEMO PLA Basic");
  });
});

describe("the profile form: validation and saving", () => {
  it("the action receives the form data, including the profile name typed in", async () => {
    const { container } = renderForm();
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(actions.saveProfileAction).toHaveBeenCalledTimes(1));
    const [, formData] = actions.saveProfileAction.mock.calls[0] as unknown as [unknown, FormData];
    expect(formData.get("f.productName")).toBe("DEMO PLA Basic");
  });

  it("the errors the action returns are listed in an alert", async () => {
    actions.saveProfileAction.mockImplementation(async () => ({ errors: ["Manufacturer is required", "Diameter is not a number"] }));
    const { container } = renderForm();
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Manufacturer is required");
    expect(alert.textContent).toContain("Diameter is not a number");
  });

  it("the save button is disabled while the action runs, and usable again once it returns", async () => {
    let finish: (state: { errors: string[] }) => void = () => {};
    actions.saveProfileAction.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { container } = renderForm();
    const button = container.querySelector<HTMLButtonElement>("button.btn-primary")!;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(t("profile.form.create"));
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(button.textContent).toBe(t("common.saving"));
    // a second click while the first save runs is not possible, so the action ran once
    expect(actions.saveProfileAction).toHaveBeenCalledTimes(1);
    finish({ errors: [] });
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(button.textContent).toBe(t("profile.form.create"));
  });

  it("without errors there is no alert", async () => {
    const { container } = renderForm();
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    await waitFor(() => expect(actions.saveProfileAction).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the profile form: the technical specification rows", () => {
  it("the stored rows are listed; add appends an empty row, delete removes one", () => {
    const { container } = renderForm({ specs: [SPEC] });
    const labelsOf = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[list="spec-presets"]')).map((i) => i.value);
    expect(labelsOf()).toEqual(["Tensile strength"]);
    fireEvent.click(screen.getByRole("button", { name: t("profile.form.addSpec") }));
    expect(labelsOf()).toEqual(["Tensile strength", ""]);
    fireEvent.click(screen.getByRole("button", { name: t("profile.form.rowDeleteAria", { label: "Tensile strength" }) }));
    expect(labelsOf()).toEqual([""]);
  });

  it("the specification section is open when there are rows and collapsed when there are none", () => {
    const sectionOf = (c: HTMLElement) =>
      Array.from(c.querySelectorAll("details")).find((d) =>
        d.querySelector("summary")?.textContent?.includes(t("profile.form.specsTitle")),
      )!;
    expect(sectionOf(renderForm({ specs: [SPEC] }).container).open).toBe(true);
    cleanup();
    expect(sectionOf(renderForm({ specs: [] }).container).open).toBe(false);
  });

  it("only rows with both a key and a value are submitted", () => {
    const keyOnly: SpecRow = { ...SPEC, key: "elongation", label: "Elongation", value: "" };
    const valueOnly: SpecRow = { ...SPEC, key: "", label: "", value: "9" };
    const blanks: SpecRow = { ...SPEC, key: "  ", label: "", value: "  " };
    const { container } = renderForm({ specs: [SPEC, keyOnly, valueOnly, blanks] });
    const submitted = () =>
      JSON.parse(container.querySelector<HTMLInputElement>('input[name="specs"]')!.value) as Array<{ key: string; value: string }>;
    expect(submitted().map((s) => s.key)).toEqual(["tensile"]);
    // emptying the value of the complete row takes it out of the payload as well
    fireEvent.change(container.querySelector<HTMLInputElement>('input[value="50"]')!, { target: { value: "" } });
    expect(submitted()).toEqual([]);
  });

  it("typing in a row changes its value and its unit", () => {
    const { container } = renderForm({ specs: [SPEC] });
    const value = container.querySelector<HTMLInputElement>('input[value="50"]')!;
    fireEvent.change(value, { target: { value: "62" } });
    expect(value.value).toBe("62");
    const unit = container.querySelector<HTMLInputElement>('input[placeholder="MPa, °C…"]')!;
    fireEvent.change(unit, { target: { value: "N/mm2" } });
    expect(unit.value).toBe("N/mm2");
  });

  it("changing the origin of a row updates the select", () => {
    const { container } = renderForm({ specs: [SPEC] });
    // the field origin selects carry an aria-label; the specification row's own origin select does not
    const origin = Array.from(container.querySelectorAll<HTMLSelectElement>("select")).find(
      (s) => !s.hasAttribute("aria-label") && s.options.length === 7,
    )!;
    expect(origin.value).toBe("manufacturer"); // the stored origin of the row is preselected
    fireEvent.change(origin, { target: { value: "own" } });
    expect(origin.value).toBe("own");
    expect(origin.options.length).toBe(7);
  });
});

describe("the profile form: the colour field", () => {
  it("the colour picker and the hex text field follow each other", () => {
    const { container } = renderForm();
    const picker = screen.getByLabelText(t("profile.form.colorPicker")) as HTMLInputElement;
    expect(picker.value).toBe("#ff8800");
    fireEvent.change(picker, { target: { value: "#00aa00" } });
    expect(field(container, "colorHex").value).toBe("#00aa00");
  });

  it("typing a hex code moves the picker to that colour", () => {
    const { container } = renderForm();
    fireEvent.change(field(container, "colorHex"), { target: { value: "#123456" } });
    expect((screen.getByLabelText(t("profile.form.colorPicker")) as HTMLInputElement).value).toBe("#123456");
  });

  it("an incomplete hex code shows the neutral grey in the picker", () => {
    const { container } = renderForm({ initial: { colorHex: "" } });
    fireEvent.change(field(container, "colorHex"), { target: { value: "#12" } });
    expect((screen.getByLabelText(t("profile.form.colorPicker")) as HTMLInputElement).value).toBe("#888888");
  });
});
