// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OnceForm } from "@/components/once-form";
import { renderLocalized } from "./ui-helpers";

// The form of a write that must not be repeated by a second tap: the drying on the scan page of a spool.

const send = vi.fn<(fd: FormData) => void>();
beforeEach(() => send.mockReset());

const form = (error?: string) => (
  <OnceForm action={send} error={error} submit="Record">
    <input name="note" defaultValue="" />
  </OnceForm>
);
const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Record" });
const submit = async () => {
  await act(async () => {
    fireEvent.submit(document.querySelector("form")!);
  });
};

describe("a form that is sent once", () => {
  it("sends the first time only, and the button is off after it", async () => {
    renderLocalized(form(), "en");
    await submit();
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    expect(button().disabled).toBe(true);
  });

  it("stops a second send that comes before the button is drawn as off", async () => {
    renderLocalized(form(), "en");
    await act(async () => {
      const el = document.querySelector("form")!;
      fireEvent.submit(el);
      fireEvent.submit(el);
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends again after a field was changed", async () => {
    renderLocalized(form(), "en");
    await submit();
    fireEvent.change(document.querySelector("input")!, { target: { value: "again" } });
    expect(button().disabled).toBe(false);
    await submit();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("starts off on the answer of a recording, until a field is changed", async () => {
    renderLocalized(
      <OnceForm action={send} done error={undefined} submit="Record">
        <input name="note" defaultValue="" />
      </OnceForm>,
      "en",
    );
    expect(button().disabled).toBe(true);
    await submit();
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(document.querySelector("input")!, { target: { value: "again" } });
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends again when the answer was an error", async () => {
    const view = renderLocalized(form(), "en");
    await submit();
    view.rerender(form("not saved"));
    expect(button().disabled).toBe(false);
    await submit();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
