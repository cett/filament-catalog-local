// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LabelBaseUrlForm } from "@/components/label-base-url-form";
import { tFor } from "@/i18n/core";
import type { FormState } from "@/lib/form-state";
import { renderLocalized } from "./ui-helpers";

// The field of the label address as the label page shows it: the save of the Settings page, in a smaller frame.

const actions = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/app/settings-actions", () => ({ saveLabelBaseUrlAction: actions.save }));

const t = tFor("en");
const VIEWED = "http://127.0.0.1:3210";

beforeEach(() => {
  actions.save.mockReset().mockImplementation(async (): Promise<FormState> => ({ ok: true, errors: [] }));
});

const submit = async () => {
  await act(async () => {
    fireEvent.submit(document.querySelector("form")!);
  });
};

describe("the address field of the label page", () => {
  it("saves through the action of the Settings page, and keeps the note and the warning off the paper", async () => {
    renderLocalized(<LabelBaseUrlForm embedded stored={null} viewed={VIEWED} warnings={["loopback"]} />, "en");
    const form = document.querySelector("form")!;
    expect(form.className).toContain("no-print");
    expect(form.className).not.toContain("card");
    expect(form.textContent).toContain(t("labels.noLogin"));
    expect(form.textContent).toContain(t("labels.warning.loopback"));
    expect(screen.queryByRole("heading")).toBeNull();

    fireEvent.change(screen.getByLabelText(t("labels.baseUrl")), { target: { value: "http://printer.lan" } });
    await submit();
    expect((actions.save.mock.calls[0][1] as FormData).get("label_base_url")).toBe("http://printer.lan");
    // the warning about a local address is a status too, so the note of the save is looked for among them
    expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain(t("settings.saved"));
  });

  it("shows the refusal of the same check, with the text that was typed", async () => {
    actions.save.mockImplementation(async (): Promise<FormState> => ({
      ok: false,
      errors: ["Refused."],
      values: { label_base_url: "ftp://x" },
    }));
    renderLocalized(<LabelBaseUrlForm embedded stored="http://a.lan" viewed={VIEWED} warnings={[]} />, "en");
    await submit();
    expect(screen.getByRole("alert").textContent).toContain("Refused.");
    expect(screen.getByLabelText<HTMLInputElement>(t("labels.baseUrl")).value).toBe("ftp://x");
  });

  it("is the card of the Settings page as before without the flag", () => {
    renderLocalized(<LabelBaseUrlForm stored={null} viewed={VIEWED} warnings={[]} />, "en");
    const form = document.querySelector("form")!;
    expect(form.className).toContain("card");
    expect(screen.getByRole("heading").textContent).toBe(t("settings.labelBaseUrl.title"));
    expect(screen.getByLabelText(t("settings.labelBaseUrl.label"))).toBeTruthy();
    expect(form.textContent).not.toContain(t("labels.noLogin"));
  });
});
