// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FilterForm } from "@/components/filter-form";

// The query string the server drew the page from (the drawn prop). The test moves it the way a navigation does, then draws the
// page again: the URL and the fields change in the same render, as they do with the server's searchParams.
let search = "";

// next/form submits through the router; here the submit is only an event, and the form stays on the page.
vi.mock("next/form", async () => {
  const ReactModule = await import("react");
  return {
    default: ReactModule.forwardRef<HTMLFormElement, Record<string, unknown>>(function MockForm(props, ref) {
      const { onSubmit, ...rest } = props as { onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void };
      return (
        <form
          ref={ref}
          {...rest}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit?.(e);
          }}
        />
      );
    }),
  };
});

function Filters() {
  return (
    <FilterForm action="/costs" drawn={search}>
      <select name="maker" aria-label="maker" defaultValue={new URLSearchParams(search).get("maker") ?? ""}>
        <option value="">Any</option>
        <option value="Acme">Acme</option>
        <option value="Beta">Beta</option>
      </select>
      <input name="q" aria-label="q" defaultValue="" />
    </FilterForm>
  );
}

/** The debounce of a select is a zero-length timer; the submit it starts is an event, so one macrotask is enough. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  cleanup();
  search = "";
});

describe("FilterForm draws its fields from the URL after a change it did not submit", () => {
  it("a row link (or Clear filters) shows the value of the new URL in the select", () => {
    const { rerender } = render(<Filters />);
    const before = screen.getByLabelText("maker") as HTMLSelectElement;
    search = "maker=Acme";
    rerender(<Filters />);
    const after = screen.getByLabelText("maker") as HTMLSelectElement;
    expect(after.value).toBe("Acme");
    expect(after).not.toBe(before);
  });

  it("every change of the URL draws the form again: A, B, back to A", () => {
    search = "maker=Acme";
    const { rerender } = render(<Filters />);
    const a1 = screen.getByLabelText("maker");
    search = "maker=Beta";
    rerender(<Filters />);
    const b = screen.getByLabelText("maker");
    expect(b).not.toBe(a1);
    expect((b as HTMLSelectElement).value).toBe("Beta");
    search = "maker=Acme";
    rerender(<Filters />);
    const a2 = screen.getByLabelText("maker");
    expect(a2).not.toBe(b);
    expect((a2 as HTMLSelectElement).value).toBe("Acme");
  });
});

describe("the form's own submit keeps the form mounted", () => {
  it("the same select, the focus and the text in the box stay after the submit lands in the URL", async () => {
    const { rerender } = render(<Filters />);
    const select = screen.getByLabelText("maker") as HTMLSelectElement;
    const box = screen.getByLabelText("q") as HTMLInputElement;
    box.focus();
    fireEvent.change(select, { target: { value: "Beta" } });
    await tick();
    // the URL the browser builds from the form: empty fields are in it too
    search = "maker=Beta&q=";
    rerender(<Filters />);
    expect(screen.getByLabelText("maker")).toBe(select);
    expect(select.value).toBe("Beta");
    expect(document.activeElement).toBe(box);
    // a text box submits after its debounce; the URL then carries what was typed, and the box keeps it
    fireEvent.change(box, { target: { value: "typed" } });
    await new Promise((resolve) => setTimeout(resolve, 450));
    search = "maker=Beta&q=typed";
    rerender(<Filters />);
    expect(screen.getByLabelText("q")).toBe(box);
    expect(box.value).toBe("typed");
  });
});
