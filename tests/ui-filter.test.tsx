// @vitest-environment jsdom
import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode, Ref } from "react";
import { FilterForm } from "@/components/filter-form";
import { renderLocalized } from "./ui-helpers";

// next/form needs the app router; in these cells it is a plain form that keeps the ref and the change handler.
vi.mock("next/form", async () => {
  const React = await import("react");
  return {
    default: React.forwardRef(function FormStub(props: Record<string, unknown>, ref: Ref<HTMLFormElement>) {
      const { action, children, ...rest } = props as { action: string; children: ReactNode };
      return React.createElement("form", { ...rest, action, ref }, children);
    }),
  };
});

/** Counts the submits of the form; the submit is stopped here, as a real navigation is not part of jsdom. */
function renderFilter(children: ReactNode) {
  const submits: string[] = [];
  const view = renderLocalized(
    <FilterForm action="/catalog" drawn="">
      {children}
    </FilterForm>,
    "en",
  );
  const form = view.container.querySelector("form") as HTMLFormElement;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submits.push(form.getAttribute("action") ?? "");
  });
  return { ...view, form, submits };
}

describe("the filter form: the list refreshes as the filter changes", () => {
  it("a select submits at once", async () => {
    const { container, submits } = renderFilter(
      <select name="status" defaultValue="">
        <option value="">all</option>
        <option value="sealed">sealed</option>
      </select>,
    );
    fireEvent.change(container.querySelector("select") as HTMLSelectElement, { target: { value: "sealed" } });
    await waitFor(() => expect(submits).toEqual(["/catalog"]));
  });

  it("a checkbox and a date submit at once too", async () => {
    const { container, submits } = renderFilter(
      <>
        <input type="checkbox" name="demo" />
        <input type="date" name="from" />
      </>,
    );
    // React reports a checkbox change on the click that toggles it
    fireEvent.click(container.querySelector('input[type="checkbox"]') as HTMLInputElement);
    await waitFor(() => expect(submits).toHaveLength(1));
    fireEvent.change(container.querySelector('input[type="date"]') as HTMLInputElement, { target: { value: "2026-01-01" } });
    await waitFor(() => expect(submits).toHaveLength(2));
  });

  it("typing waits a moment and submits once for the burst", async () => {
    const { container, submits } = renderFilter(<input type="search" name="q" />);
    const box = container.querySelector("input") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "P" } });
    fireEvent.change(box, { target: { value: "PE" } });
    fireEvent.change(box, { target: { value: "PET" } });
    expect(submits).toHaveLength(0);
    await waitFor(() => expect(submits).toHaveLength(1), { timeout: 1500 });
    expect(submits).toHaveLength(1);
  });

  it("a field marked data-noauto never submits by itself", async () => {
    const { container, submits } = renderFilter(<input name="q" data-noauto="" />);
    fireEvent.change(container.querySelector("input") as HTMLInputElement, { target: { value: "x" } });
    await new Promise((r) => setTimeout(r, 450));
    expect(submits).toHaveLength(0);
  });

  it("renders its children inside the form with the class it was given", () => {
    const { container } = renderLocalized(
      <FilterForm action="/catalog" drawn="" className="card mb-5">
        <span>inside</span>
      </FilterForm>,
      "en",
    );
    const form = container.querySelector("form") as HTMLFormElement;
    expect(form.className).toBe("card mb-5");
    expect(form.textContent).toBe("inside");
  });
});

// The timing is the contract here: a choice (select, radio, checkbox, date) goes out at once, typing after 380 ms.
// The other cells wait on the real clock and would pass for a 380 ms select too, so these run on a fake one.
describe("the filter form: when the submit goes out", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const choices: Array<[string, ReactNode, string, (el: HTMLInputElement) => void]> = [
    [
      "select",
      <select key="s" name="status" defaultValue="">
        <option value="">all</option>
        <option value="sealed">sealed</option>
      </select>,
      "select",
      (el) => fireEvent.change(el, { target: { value: "sealed" } }),
    ],
    ["radio", <input key="r" type="radio" name="kind" value="a" />, 'input[type="radio"]', (el) => fireEvent.click(el)],
    ["checkbox", <input key="c" type="checkbox" name="demo" />, 'input[type="checkbox"]', (el) => fireEvent.click(el)],
    [
      "date",
      <input key="d" type="date" name="from" />,
      'input[type="date"]',
      (el) => fireEvent.change(el, { target: { value: "2026-01-01" } }),
    ],
  ];

  it.each(choices)("a %s change is submitted at once, not after the typing delay", (_name, control, selector, change) => {
    const { container, submits } = renderFilter(control);
    change(container.querySelector(selector) as HTMLInputElement);
    expect(submits).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(submits).toEqual(["/catalog"]);
  });

  it("typing in a text field is submitted only after 380 ms, once for a burst", () => {
    const { container, submits } = renderFilter(<input type="search" name="q" />);
    const box = container.querySelector("input") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "P" } });
    vi.advanceTimersByTime(200);
    fireEvent.change(box, { target: { value: "PE" } });
    vi.advanceTimersByTime(379);
    expect(submits).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(submits).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(submits).toHaveLength(1);
  });
});
